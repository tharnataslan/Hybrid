/* Widget do Scriptable com o app Scriptable e a nuvem SIMULADOS. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { build } from '../tools/build-widget.mjs';
import { normalizePlan, defaultPlan, mergeDay, markDone, waterOp, materialize } from '../js/model.js';
import { today } from '../js/util.js';

const T = today(), ALL = [0, 1, 2, 3, 4, 5, 6];
const code = await build();
const plan = () => { const p = defaultPlan(); p.runs = [{ id: 'r1', type: 'rodagem_leve', km: 4, days: ALL }]; return normalizePlan(p); };

test('arquivo gerado está em dia', async () => {
  assert.equal(await readFile(new URL('../widget/hybrid-widget.js', import.meta.url), 'utf8'), code, 'rode: node tools/build-widget.mjs');
});

function world() {
  const rows = new Map(), keychain = new Map(), files = new Map();
  const put = (store, id, data) => rows.set(store + '|' + id, { user_id: 'u1', store, id, data, deleted: false, client_updated_at: 1 });
  const versions = [{ from: '2026-01-01', plan: plan() }];
  put('kv', 'versions', { key: 'versions', value: versions });
  const w = { rows, keychain, files, put, versions, offline: false, before: null, lost: false };
  const get = id => rows.get(id);
  w.day = () => get('days|' + T)?.data;
  const server = (method, url, headers, body) => {
    const u = new URL(url), p = u.searchParams;
    if (u.pathname.startsWith('/auth')) {
      if (p.get('grant_type') === 'password' && body.password !== 'certa') return [400, { error: 'invalid' }];
      return [200, { access_token: 'tok', refresh_token: 'ref', expires_in: 3600, user: { id: 'u1' } }];
    }
    if (headers.Authorization !== 'Bearer tok') return [401, {}];
    if (method === 'GET') {
      if (p.get('data->>link')) { const l = p.get('data->>link').slice(3), s = p.get('store').slice(3); return [200, [...rows.values()].filter(r => r.store === s && !r.deleted && r.data.link === l)]; }
      assert.equal(p.get('or'), `(and(store.eq.kv,id.in.(versions,settings)),store.eq.layers,and(store.eq.days,id.eq.${T}))`);
      return [200, JSON.parse(JSON.stringify([...rows.values()].filter(r => r.store === 'kv' || r.store === 'layers' || (r.store === 'days' && r.id === T))))];
    }
    if (method === 'PATCH') {
      if (w.before) { const f = w.before; w.before = null; f(); }
      const r = get('days|' + T);
      if (!r || 'eq.' + r.client_updated_at !== p.get('client_updated_at')) return [200, []];
      Object.assign(r, body); return [200, [r]];
    }
    const [x] = body, key = x.store + '|' + x.id;
    if (rows.has(key) && !/merge-duplicates/.test(headers.Prefer)) return [409, {}];
    rows.set(key, x); return [201, [x]];
  };
  w.run = async (action, family = 'medium') => {
    const drawn = [];
    const box = () => new Proxy({}, { get: (o, k) => k in o ? o[k] : k === 'addStack' ? () => box() : k === 'addText' ? t => { drawn.push(t); return {}; } : k === 'addToggle' ? (t, on, opt) => drawn.push({ t, on, id: opt.id }) : k === 'addButton' ? (t, opt) => drawn.push({ t, id: opt.id }) : () => ({}) });
    const Color = class {}; Color.dynamic = () => ({});
    const ctx = {
      console, ListWidget: function () { return box(); }, Color, Font: { boldSystemFont() {}, systemFont() {} },
      Keychain: { contains: k => keychain.has(k), get: k => keychain.get(k), set: (k, v) => keychain.set(k, v), remove: k => keychain.delete(k) },
      FileManager: { local: () => ({ documentsDirectory: () => '/d', joinPath: (a, b) => a + '/' + b, fileExists: p => files.has(p), createDirectory: p => files.set(p, null), listContents: d => [...files.keys()].filter(f => f.startsWith(d + '/')).map(f => f.slice(d.length + 1)), readString: p => { if (!files.has(p)) throw new Error('sem arquivo'); return files.get(p); }, writeString: (p, s) => files.set(p, s), remove: p => files.delete(p) }) },
      Request: class { constructor(u) { this.u = u; } async loadString() { if (w.offline) throw new Error('offline'); const [c, d] = server(this.method, this.u, this.headers, this.body && JSON.parse(this.body)); this.response = { statusCode: c }; if (w.lost && this.method === 'PATCH') { w.lost = false; throw new Error('resposta perdida'); } return JSON.stringify(d); } },
      config: { runsInWidget: true, widgetFamily: family }, args: { widgetAction: action || null }, Script: { setWidget() {}, complete: () => ctx.end() },
    };
    const done = new Promise(r => { ctx.end = r; });
    vm.runInNewContext(code, ctx); await done;
    return drawn;
  };
  w.login = () => keychain.set('hybrid-widget-session', JSON.stringify({ access: 'tok', refresh: 'ref', exp: Date.now() + 36e5, user: 'u1' }));
  w.queue = () => [...files.keys()].filter(f => f.startsWith('/d/hybrid-widget/fila/')).length;
  return w;
}
const tick = (drawn, t) => drawn.find(x => x.t === t && 'on' in x);

test('sem sessão pede para entrar; sessão vencida é renovada', async () => {
  const w = world();
  assert.ok((await w.run()).includes('Abra o Scriptable e entre na conta'));
  w.keychain.set('hybrid-widget-session', JSON.stringify({ access: 'velho', refresh: 'ref', exp: 0, user: 'u1' }));
  assert.ok((await w.run()).includes('Faltam 7'));
});

test('marcar e desmarcar refeição grava no registro do dia do Hybrid', async () => {
  const w = world(); w.login();
  const a = tick(await w.run(), 'Almoço');
  assert.equal(a.on, false); assert.equal(w.day(), undefined, 'só olhar não grava');
  const after = await w.run({ id: a.id, isOn: true });
  assert.equal(tick(after, 'Almoço').on, true); assert.ok(after.includes('Faltam 6'));
  const id = a.id.split('|')[2];
  assert.ok(w.day().done[id]); assert.equal(w.day().date, T); assert.equal(w.day().items.length, 6);
  await w.run({ id: a.id, isOn: false });
  assert.equal(w.day().done[id], undefined); assert.equal(w.queue(), 0);
});

test('corrida marcada entra no histórico e sai se ainda estiver vazia', async () => {
  const w = world(); w.login();
  const c = tick(await w.run(), 'Rodagem leve');
  await w.run({ id: c.id, isOn: true });
  const runs = () => [...w.rows.values()].filter(r => r.store === 'runs' && !r.deleted);
  assert.equal(runs().length, 1); assert.equal(runs()[0].data.link, T + '|r1');
  await w.run({ id: c.id, isOn: false }); assert.equal(runs().length, 0);
  await w.run({ id: c.id, isOn: true }); runs()[0].data.km = 4;
  await w.run({ id: c.id, isOn: false }); assert.equal(runs().length, 1, 'com dados preenchidos, fica');
});

test('app grava entre a leitura e a gravação do widget: nada se perde', async () => {
  const w = world(); w.login();
  const d = await w.run(), a = tick(d, 'Almoço').id, j = tick(d, 'Jantar').id.split('|')[2];
  await w.run({ id: a, isOn: true });
  w.before = () => { const r = w.rows.get('days|' + T); r.data = JSON.parse(JSON.stringify(r.data)); markDone(r.data, j, true, Date.now()); waterOp(r.data, 'app', 250); r.client_updated_at++; };
  await w.run({ id: `w|${T}|500` });
  assert.ok(w.day().done[j]); assert.ok(w.day().done[a.split('|')[2]]); assert.equal(w.day().water, 750);
});

test('sem conexão mostra o toque, guarda e envia depois; resposta perdida não soma água duas vezes', async () => {
  const w = world(); w.login();
  const a = tick(await w.run(), 'Almoço').id;
  w.offline = true;
  const off = await w.run({ id: a, isOn: true });
  assert.equal(tick(off, 'Almoço').on, true); assert.ok(off.includes('sem conexão')); assert.equal(w.queue(), 1); assert.equal(w.day(), undefined);
  w.offline = false; await w.run();
  assert.ok(w.day().done[a.split('|')[2]]); assert.equal(w.queue(), 0);
  w.lost = true; await w.run({ id: `w|${T}|500` });
  assert.equal(w.queue(), 1); await w.run(); assert.equal(w.day().water, 500); assert.equal(w.queue(), 0);
});

test('todos os tamanhos desenham', async () => {
  const w = world(); w.login();
  for (const f of ['small', 'medium', 'large', 'extraLarge', 'accessoryInline', 'accessoryCircular', 'accessoryRectangular']) assert.ok((await w.run(null, f)).length, f);
});

test('mergeDay soma marcações, respeita a desmarcação mais nova e não duplica água', () => {
  const base = materialize({ versions: [{ from: T, plan: plan() }], days: {}, layers: [] }, T), [x, y] = base.items.map(i => i.id);
  markDone(base, x, true, 10); waterOp(base, 'o1', 500);
  const copy = o => JSON.parse(JSON.stringify(o)), a = copy(base), b = copy(base);
  markDone(a, x, false, 20); waterOp(a, 'o2', 250);
  markDone(b, y, true, 15); waterOp(b, 'o3', 500);
  for (const m of [mergeDay(a, b), mergeDay(b, a)]) { assert.deepEqual(Object.keys(m.done), [y]); assert.equal(m.water, 1250); }
});
