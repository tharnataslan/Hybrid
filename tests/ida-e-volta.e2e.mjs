/* Dia de corrida completo: envio à tarde, corrida e busca à noite. Usa as funções REAIS do servidor;
   só o Supabase e o Intervals.icu são simulados, com as regras da documentação oficial da API.
   Uso: app em http://localhost:3000 e `node tests/ida-e-volta.e2e.mjs`. PLANO=arquivo.json usa outro plano. */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { handleSend, handleStatus, _resetRateLimit } from '../server/garmin/handler.js';
import { handleRuns } from '../server/garmin/runs.js';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.APP_URL || 'http://localhost:3000/';
const PLANO = process.env.PLANO || fileURLToPath(new URL('./fixtures/dia-de-corrida.json', import.meta.url));
const ENV = { HYBRID_GARMIN_ENABLED: 'true', INTERVALS_API_KEY: 'chave-ficticia', HYBRID_GARMIN_OWNER_ID: 'u1', SUPABASE_URL: 'https://exemplo.supabase.co', SUPABASE_ANON_KEY: 'anon' };

let now = new Date('2026-12-22T13:00:00-03:00').getTime(), activities = [], fail = null, loginOk = true;
const events = new Map(), calls = [];
const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
async function provider(url, init) {
  if (url.endsWith('/auth/v1/user')) return loginOk ? json({ id: 'u1' }) : json({ msg: 'expired' }, 401);
  const u = new URL(url);
  assert.equal(u.origin, 'https://intervals.icu'); calls.push(init.method + ' ' + u.pathname);
  assert.equal(init.headers.Authorization, 'Basic ' + Buffer.from('API_KEY:chave-ficticia').toString('base64'));
  if (fail) return fail();
  if (u.pathname === '/api/v1/athlete/0/events/bulk') {
    assert.equal(init.method, 'POST'); assert.equal(u.searchParams.get('upsert'), 'true');
    return json(JSON.parse(init.body).map(e => {
      assert.equal(e.category, 'WORKOUT'); assert.equal(e.type, 'Run'); assert.match(e.start_date_local, /^\d{4}-\d\d-\d\dT00:00:00$/);
      events.set(e.external_id, { ...e, id: events.get(e.external_id)?.id ?? 9000 + events.size }); return events.get(e.external_id);
    }));
  }
  assert.equal(init.method, 'GET'); assert.equal(u.pathname, '/api/v1/athlete/0/activities');
  return json(activities.filter(a => a.start_date_local >= u.searchParams.get('oldest') && a.start_date_local <= u.searchParams.get('newest')));
}
const handlers = { status: handleStatus, send: handleSend, runs: handleRuns };

const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 15'], locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
await ctx.addInitScript(() => {
  const session = { access_token: 't'.repeat(40), user: { id: 'u1', email: 'dono@exemplo.test' } };
  const q = () => { const o = { select: () => o, gte: () => o, order: () => o, range: async () => ({ data: [], error: null }), upsert: async () => ({ error: null }) }; return o; };
  window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session } }), refreshSession: async () => ({ data: { session } }) }, from: () => q() }) };
});
const p = await ctx.newPage(); p.setDefaultTimeout(5000);
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.route('**/api/garmin/**', async route => {
  const r = route.request(); _resetRateLimit();
  const res = await handlers[r.url().split('/').pop()](new Request(r.url(), { method: 'POST', headers: { 'content-type': 'application/json', authorization: r.headers().authorization, host: new URL(r.url()).host }, body: r.postData() }), { env: ENV, fetch: provider, now: () => now });
  return route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
});
const at = async t => { now = new Date(t).getTime(); await p.clock.setFixedTime(new Date(t)); };
const runs = () => p.evaluate(async () => (await import('/js/store.js')).state.runs);
const done = () => p.evaluate(async () => { const s = (await import('/js/store.js')).state.days['2026-12-22']; return s.items.filter(i => i.kind === 'run' && s.done[i.id]).length; });
const close = async () => { await p.click('#sheet .sheet-h [data-close]'); await p.waitForTimeout(300); };
const wait = (sel, re) => p.waitForFunction(([s, r]) => new RegExp(r).test(document.querySelector(s)?.textContent || ''), [sel, re]);

await p.clock.install({ time: new Date('2026-12-21T09:00:00-03:00') });
await p.goto(BASE); await p.click('[data-act=obimport]'); await p.setInputFiles('#imp-file', PLANO); await p.waitForSelector('#imp-ok'); await p.click('#imp-ok'); await p.waitForTimeout(300);
await p.evaluate(() => localStorage.setItem('pd_sync_on', '1'));
await at('2026-12-22T13:00:00-03:00'); await p.reload(); await p.waitForSelector('.today-h');
await p.evaluate(async () => (await import('/js/store.js')).addWater('2026-12-22', 250)); // o dia já começou

async function send() {
  await p.evaluate(() => { location.hash = 'corridas'; }); await p.click('[data-k=plano]'); await p.click('[data-act=garmin]');
  assert.equal(await p.inputValue('#gm-from'), '2026-12-22', 'o período sugerido começa hoje');
  await p.fill('#gm-to', '2026-12-22'); await p.dispatchEvent('#gm-to', 'change');
  await wait('#gm-status', 'Pronto'); await p.waitForTimeout(150);
  assert.equal(await p.locator('#gm-out .imp-r').count(), 1, 'só a corrida de hoje');
  if (await p.locator('#gm-ack').count()) await p.check('#gm-ack');
  await p.click('#gm-send'); await wait('#gm-out', '1 corrida enviada'); await p.click('#gm-close'); await p.waitForTimeout(300);
}
await send(); await at('2026-12-22T23:55:00-03:00'); await send();
assert.equal(events.size, 1, 'reenviar atualiza o mesmo evento'); assert.equal([...events.values()][0].start_date_local, '2026-12-22T00:00:00');
console.log('✓ ida: corrida de hoje enviada com o dia já iniciado, às 13h e às 23h55, sem duplicar');
if (process.env.PLANO) console.log([...events.values()][0].description);

await at('2026-12-22T18:10:00-03:00');
await p.click('[data-k=historico]');
const search = async re => { await p.click('[data-act=watchruns]'); await wait('#wt-out', re); };
await search('Nenhuma corrida encontrada[^]*Sincronize o relógio');
activities = [{ id: 'i555', type: 'Run', name: 'São Paulo Corrida', source: 'GARMIN_CONNECT', start_date_local: '2026-12-22T17:04:10', start_date: '2026-12-22T20:04:10Z', distance: 5043.2, moving_time: 1930, elapsed_time: 2050, average_heartrate: 141 }];
await p.click('#wt-again'); await p.click('[data-run=i555]');
assert.match(await p.innerText('#wt-target option:checked'), /^Planejada/);
await p.click('#sheet button[type=submit]'); await p.waitForTimeout(400);
assert.equal((await runs()).length, 1); assert.deepEqual([(await runs())[0].km, (await runs())[0].sec, (await runs())[0].hr, await done()], [5.04, 1930, 141, 1]);
await search('já estão no Hybrid'); await close(); assert.equal((await runs()).length, 1);
console.log('✓ volta: lista vazia orienta, corrida chega, conclui a planejada e não repete');

for (const [f, re] of [[() => json({ status: 401, error: 'Unauthorized' }, 401), 'recusou a chave'], [() => json({}, 503), 'não respondeu'], [() => { throw new Error('rede'); }, 'não respondeu'], [() => json({}, 429), 'pediu para aguardar'], [() => new Response('<html>'), 'não respondeu']]) { fail = f; await search(re); await close(); }
fail = null; loginOk = false; const n = calls.length; await search('Sessão não validada'); assert.equal(calls.length, n); await close();
assert.equal((await runs()).length, 1); assert.deepEqual(errs, []);
console.log('✓ chave recusada, serviço fora do ar, resposta estranha e login vencido: mensagem clara, nada muda');
await b.close();
