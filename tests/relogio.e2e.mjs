/* Corridas do relógio: buscar, conferir e salvar sem duplicar. Servidor e Supabase SIMULADOS.
   Uso: app em http://localhost:3000 e `node tests/relogio.e2e.mjs [pasta-de-screenshots]`. */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.APP_URL || 'http://localhost:3000/', SHOTS = process.argv[2];
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 15'], locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
await ctx.addInitScript(() => {
  const ses = () => JSON.parse(localStorage.getItem('fake-ses') || 'null');
  const q = () => { const o = { select: () => o, gte: () => o, order: () => o, range: async () => ({ data: [], error: null }), upsert: async () => ({ error: null }) }; return o; };
  window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: ses() } }), refreshSession: async () => ({ data: { session: ses() } }) }, from: () => q() }) };
});
const p = await ctx.newPage(); p.setDefaultTimeout(5000);
const errs = []; p.on('pageerror', e => errs.push(e.message));
const shot = async n => { await p.waitForTimeout(400); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
const runs = () => p.evaluate(async () => (await import('/js/store.js')).state.runs);
let reply = { state: 'ok', hidden: 1, runs: [
  { id: 'i3', date: '2026-12-22', time: '06:10', name: 'Corrida matinal', km: 5.02, sec: 1712, hr: 148 },
  { id: 'i2', date: '2026-12-20', time: '07:00', name: 'Parque', km: 8.1, sec: 2900, hr: 151 },
  { id: 'i1', date: '2026-12-18', time: '06:30', name: '<b>Pista</b>', km: 6, sec: 2100, hr: null }] };
const calls = [];
await p.route('**/api/garmin/**', r => { calls.push(r.request().url()); return r.fulfill({ status: reply.state === 'ok' ? 200 : 503, contentType: 'application/json', body: JSON.stringify(reply) }); });

await p.clock.install({ time: new Date('2026-12-22T09:00:00-03:00') });
await p.goto(BASE); await p.click('[data-act=obmanual]'); await p.click('#ob button[type=submit]'); await p.waitForSelector('.today-h');
await p.evaluate(async () => {
  const s = await import('/js/store.js');
  await s.saveTemplates('run', [{ id: 'r', title: 'Rodagem 5 km', type: 'rodagem_leve', km: 5, days: [2], blocks: [] }]); // terça
  await s.saveRecord('runs', { id: 'manual', date: '2026-12-20', title: 'Longão de domingo', type: 'longao', km: 8, sec: null, hr: null, rpe: 6, notes: '', link: null });
  location.hash = 'corridas';
});
await p.waitForSelector('[data-k=historico]'); await p.click('[data-k=historico]');
const open = async () => { await p.click('[data-act=watchruns]'); await p.waitForFunction(() => document.querySelector('#wt-out') && !/Buscando/.test(document.querySelector('#wt-out').textContent)); };
const close = async () => { await p.click('#sheet .sheet-h [data-close]'); await p.waitForTimeout(350); };

await open(); assert.match(await p.innerText('#wt-out'), /entre na sua conta/); assert.equal(calls.length, 0); await close();
console.log('✓ sem conta: explica e não chama o servidor');

await p.evaluate(() => { localStorage.setItem('pd_sync_on', '1'); localStorage.setItem('fake-ses', JSON.stringify({ access_token: 't'.repeat(40), user: { id: 'u1', email: 'dono@exemplo.test' } })); });
await p.reload(); await p.waitForSelector('[data-k=historico]'); await p.click('[data-k=historico]'); await shot('1-registros');
await open(); await shot('2-lista');
assert.equal(await p.locator('[data-run]').count(), 3); assert.match(await p.innerText('#wt-out'), /Strava/);
assert.equal((await runs()).length, 1, 'buscar não salva nada');

await p.click('[data-run=i3]'); await shot('3-conferir');
assert.deepEqual([await p.inputValue('[name=km]'), await p.inputValue('[name=time]'), await p.inputValue('[name=hr]')], ['5.02', '28:32', '148']);
await close(); assert.equal((await runs()).length, 1, 'fechar não salva');
await open(); await p.click('[data-run=i3]'); await p.selectOption('[name=rpe]', '5'); await p.click('#sheet button[type=submit]'); await p.waitForTimeout(500);
let r = (await runs()).find(x => x.watchId === 'i3');
assert.deepEqual([r.km, r.sec, r.hr, r.rpe, r.link], [5.02, 1712, 148, 5, '2026-12-22|r']);
assert.ok(await p.evaluate(async () => (await import('/js/store.js')).state.days['2026-12-22'].done.r), 'planejada concluída');
console.log('✓ planejada: preenchida, conferida e concluída; fechar não salva');

assert.equal(await p.locator('[data-run]').count(), 2, 'volta à lista sem a corrida salva');
await p.click('[data-run=i2]'); await shot('4-ja-registrada'); assert.match(await p.innerText('#sheet'), /foi mantido/);
await p.click('#sheet button[type=submit]'); await p.waitForTimeout(500);
const day = (await runs()).filter(x => x.date === '2026-12-20');
assert.equal(day.length, 1, 'não duplica'); assert.deepEqual([day[0].id, day[0].km, day[0].sec, day[0].hr, day[0].rpe], ['manual', 8, 2900, 151, 6]);
console.log('✓ registrada à mão: completa os vazios, mantém o digitado e não duplica');

await p.click('[data-run=i1]'); assert.equal(await p.locator('#sheet b b').count(), 0); assert.equal(await p.inputValue('[name=title]'), '<b>Pista</b>');
await p.click('#sheet button[type=submit]'); await p.waitForTimeout(500);
assert.equal((await runs()).length, 3); assert.equal(await p.locator('#sheet.on').count(), 0, 'sem mais corridas, fecha');
await p.reload(); await p.waitForSelector('[data-k=historico]'); await p.click('[data-k=historico]'); await open();
assert.match(await p.innerText('#wt-out'), /já estão no Hybrid/); await close();
console.log('✓ extra salva; buscar de novo não repete nada');

reply = { state: 'provider_unavailable' }; await open(); assert.match(await p.innerText('#wt-out'), /não respondeu/);
reply = { state: 'ok', runs: [], hidden: 0 }; await p.click('#wt-again'); await p.waitForFunction(() => /Nenhuma corrida/.test(document.querySelector('#wt-out').textContent)); await close();
assert.ok(calls.every(u => u.endsWith('/api/garmin/runs')), 'nunca chama o envio');
assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
assert.deepEqual(errs, []);
console.log('✓ falha avisada, nova tentativa funciona, sem erros');
await b.close();
