/* Sincronização entre dois aparelhos usando um Supabase SIMULADO em memória
   (valida a lógica de envio/recebimento; não substitui um teste com projeto real). */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const BASE = process.env.APP_URL || 'http://localhost:3000/';
const rows = new Map(); let clock = 0;
let offline = false;
let allowed = ['kv', 'days', 'runs', 'strength']; // banco criado com o schema.sql antigo
const srv = (op, a) => {
  if (op === 'upsert' && a.some(r => !allowed.includes(r.store))) return { error: { code: '23514', message: 'new row for relation "pp_records" violates check constraint "pp_records_store_check"' } };
  if (op === 'upsert') { for (const r of a) rows.set(r.user_id + r.store + r.id, { ...r, updated_at: new Date(Date.UTC(2026, 0, 1) + ++clock * 1000).toISOString() }); return { error: null }; }
  if (op === 'update') { if (offline) return { error: { message: 'Failed to fetch' } }; for (const [k, r] of rows) if (r.user_id === a.user) rows.set(k, { ...r, ...a.patch, updated_at: new Date(Date.UTC(2026, 0, 1) + ++clock * 1000).toISOString() }); return { error: null }; }
  if (op === 'select') return { data: [...rows.values()].filter(r => r.updated_at >= a.since).sort((x, y) => x.updated_at < y.updated_at ? -1 : 1).slice(a.from, a.to + 1), error: null };
};
const fake = () => {
  const ses = () => JSON.parse(localStorage.getItem('fake-ses') || 'null');
  const q = () => { const st = { since: '' }; const o = { select: () => o, gte: (_, v) => (st.since = v, o), order: () => o, range: (f, t) => window.__srv('select', { ...st, from: f, to: t }), upsert: p => window.__srv('upsert', p), update: patch => ({ eq: (_, user) => window.__srv('update', { patch, user }) }) }; return o; };
  window.supabase = { createClient: () => ({
    auth: { getSession: async () => ({ data: { session: ses() } }), signInWithPassword: async ({ email }) => { const s = { user: { id: 'u1', email } }; localStorage.setItem('fake-ses', JSON.stringify(s)); return { data: { session: s } }; }, signOut: async () => localStorage.removeItem('fake-ses'), refreshSession: async () => ({}) },
    from: () => q(),
  }) };
};
const b = await chromium.launch();
/* Cada aparelho tem seu relógio: B começa depois de A, porque vence a alteração mais recente. */
async function device(time) {
  const ctx = await b.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1 });
  await ctx.exposeFunction('__srv', srv);
  await ctx.addInitScript(fake);
  const p = await ctx.newPage();
  p.on('pageerror', e => { throw e; });
  await p.clock.install({ time: new Date(time) });
  await p.goto(BASE);
  return p;
}
const A = await device('2026-12-14T09:00:00-03:00');
await A.click('[data-act=obmanual]'); await A.click('#ob button[type=submit]'); await A.waitForSelector('.today-h');
await A.goto(BASE + '#dash'); await A.waitForSelector('.today-h');
await A.locator('.task', { hasText: 'Almoço' }).locator('.check').click();
await A.goto(BASE + '#ajustes'); await A.waitForTimeout(200);
await A.fill('#cloud-form input[name=email]', 'a@b.co'); await A.fill('#cloud-form input[name=password]', '12345678');
await A.click('[data-act=signin]'); await A.waitForTimeout(800);
assert.equal(rows.size, 3, 'plano, meta e dia de hoje');
console.log('✓ aparelho A enviou', rows.size, 'registros');

const B = await device('2026-12-14T09:05:00-03:00');
await B.waitForSelector('[data-act=obimport]');
// B entra pela tela de ajustes mesmo sem rotina: simula usuário que já tem dados na nuvem
await B.evaluate(() => { localStorage.setItem('pd_sync_on', '1'); localStorage.setItem('fake-ses', JSON.stringify({ user: { id: 'u1', email: 'a@b.co' } })); });
await B.reload(); await B.waitForTimeout(1200);
await B.goto(BASE + '#dash'); await B.waitForSelector('.today-h');
assert.ok((await B.locator('.task', { hasText: 'Almoço' }).getAttribute('class')).includes('done'), 'B recebeu a marcação');
console.log('✓ aparelho B recebeu o planejamento e a marcação');
await B.locator('.task', { hasText: 'Jantar' }).locator('.check').click();
await B.waitForTimeout(3500); // debounce de envio
await A.reload(); await A.waitForTimeout(1200); await A.goto(BASE + '#dash'); await A.waitForSelector('.today-h');
assert.ok((await A.locator('.task', { hasText: 'Jantar' }).getAttribute('class')).includes('done'), 'A recebeu a marcação de B');
console.log('✓ alteração de B chegou em A');

// A marca sem ter recebido o que B marcou: as duas marcações ficam, e a água soma
{
  const act = (p, name, ml, wait) => p.evaluate(async ([name, ml, wait]) => {
    const s = await import('/js/store.js'), y = await import('/js/sync.js'), m = await import('/js/model.js');
    if (wait) await y.syncNow();
    const it = m.dayView(s.state, '2026-12-14').items.find(i => i.title === name);
    await s.setDone('2026-12-14', it.id, true); await s.addWater('2026-12-14', ml); await y.syncNow();
    const v = m.dayView(s.state, '2026-12-14');
    return { done: v.items.filter(i => v.done[i.id]).map(i => i.title).sort(), water: v.water };
  }, [name, ml, wait]);
  await act(B, 'Pós-treino', 500, true);
  const got = await act(A, 'Café da manhã', 250, false);
  assert.deepEqual(got, { done: ['Almoço', 'Café da manhã', 'Jantar', 'Pós-treino'], water: 750 });
  console.log('✓ mesmo dia marcado em dois lugares: as marcações se somam');
}
// Banco antigo: planejamento e medida ficam pendentes, mas o treino não fica preso junto
const save = () => A.evaluate(async () => {
  const s = await import('/js/store.js'), y = await import('/js/sync.js');
  await s.saveMeasure({ date: '2026-12-14', weight: 80 });
  await s.saveRecord('strength', { date: '2026-12-14', name: 'Treino X', log: [] });
  await y.syncNow();
  return { error: y.sync.error, pending: y.sync.pending };
});
let r = await save();
assert.match(r.error, /aguardam a atualização do banco/);
assert.equal(r.pending, 1);
assert.ok([...rows.values()].some(x => x.store === 'strength'), 'treino enviado');
assert.ok(![...rows.values()].some(x => x.store === 'measures'));
console.log('✓ banco antigo: treinos sincronizam e o aviso diz o que falta');
allowed = [...allowed, 'measures', 'layers'];
r = await save();
assert.deepEqual(r, { error: '', pending: 0 });
assert.equal([...rows.values()].filter(x => x.store === 'measures').length, 2);
console.log('✓ banco atualizado: pendências enviadas');
// Apagar tudo com a sincronização ligada. B tem o relógio mais novo, como na vida real: apagou por último.
const has = (p, sel) => p.waitForSelector(sel, { timeout: 4000 });
const wipeOpen = async p => { await p.goto(BASE + '#ajustes'); await p.waitForTimeout(200); await p.click('[data-act=wipe]'); await has(p, '#wipe-local'); };
const count = p => p.evaluate(async () => { const { state: s } = await import('/js/store.js'); return [Object.keys(s.days).length, s.strength.length, s.measures.length, s.versions.length]; });
const sync = p => p.evaluate(async () => (await import('/js/sync.js')).syncNow());
clock += 86400; await sync(A); clock += 86400; await save(); await sync(A); await sync(A); // a nuvem tem dados bem anteriores à última leitura
const before = await count(A), live = () => [...rows.values()].filter(x => !x.deleted).length, cloud = live();
await wipeOpen(A); await A.click('#wipe-local'); await has(A, '[data-act=obimport]');
await A.waitForTimeout(3000);
assert.deepEqual(await count(A), [0, 0, 0, 0]); assert.equal(live(), cloud, 'nuvem intacta');
await A.click('a[href="#ajustes"]'); await has(A, '#cloud-form');
await A.fill('#cloud-form input[name=email]', 'a@b.co'); await A.fill('#cloud-form input[name=password]', '12345678');
await A.click('[data-act=signin]'); await has(A, '.today-h');
assert.deepEqual(await count(A), before, 'tudo voltou, inclusive o antigo');
console.log('✓ apagar só do aparelho: nuvem intacta e tudo volta ao entrar de novo');

offline = true;
await sync(B);
const bBefore = await count(B);
await wipeOpen(B); await B.click('#wipe-cloud'); await B.click('#sheet button[type=submit]'); await B.waitForTimeout(400);
assert.match(await B.innerText('#toast'), /Não foi possível apagar: Sem conexão/);
assert.deepEqual(await count(B), bBefore); assert.equal(live(), cloud);
offline = false;
await wipeOpen(B); await B.click('#wipe-cloud'); await B.click('#sheet button[type=submit]'); await has(B, '[data-act=obimport]');
assert.equal(live(), 0); assert.ok([...rows.values()].every(x => x.data === null));
await sync(B); await B.waitForTimeout(3000); assert.deepEqual(await count(B), [0, 0, 0, 0]);
await sync(A); await A.waitForTimeout(300); assert.deepEqual(await count(A), [0, 0, 0, 0], 'o outro aparelho recebeu a exclusão');
console.log('✓ apagar também da nuvem: sem conexão nada muda; com conexão some de tudo e não volta');
await b.close();
