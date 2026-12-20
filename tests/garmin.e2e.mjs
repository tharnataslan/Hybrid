/* Integração Garmin V1 — interface ponta a ponta (Playwright, viewport de iPhone 15).
   Servidor do Hybrid e Supabase SIMULADOS: nenhuma chamada sai para o Intervals.icu real.
   Uso: servir a pasta em http://localhost:3000 e rodar `node tests/garmin.e2e.mjs [pasta-de-screenshots]`. */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const BASE = process.env.APP_URL || 'http://localhost:3000/';
const SHOTS = process.argv[2] || '';
const FIXTURE = fileURLToPath(new URL('./fixtures/garmin-plano-sintetico.json', import.meta.url));
const log = (...a) => console.log('✓', ...a);

const fake = () => {
  const ses = () => JSON.parse(localStorage.getItem('fake-ses') || 'null');
  const q = () => { const o = { select: () => o, gte: () => o, order: () => o, range: async () => ({ data: [], error: null }), upsert: async () => ({ error: null }) }; return o; };
  window.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: ses() } }), signOut: async () => localStorage.removeItem('fake-ses'), refreshSession: async () => {
    const session = ses();
    if (!session) return { data: { session: null }, error: { code: 'session_not_found' } };
    session.access_token = 'token-renovado-' + 'x'.repeat(30);
    localStorage.setItem('fake-ses', JSON.stringify(session));
    return { data: { session }, error: null };
  } }, from: () => q() }) };
};
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 15'], deviceScaleFactor: SHOTS ? 2 : 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
await ctx.addInitScript(fake);
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(e.message));
p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
const shot = async n => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: false }); };
const settle = () => p.waitForTimeout(400);

// Servidor simulado das rotas da integração
let statusState = 'ready', sendReply = null, sendDelay = 300, rejectStatusOnce = false;
const apiCalls = [];
await p.route('**/api/garmin/**', async route => {
  const r = route.request();
  apiCalls.push({ url: r.url(), auth: r.headers().authorization, body: r.postData() });
  if (r.url().endsWith('/status')) {
    if (rejectStatusOnce) { rejectStatusOnce = false; return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ state: 'unauthorized' }) }); }
    return route.fulfill({ status: statusState === 'ready' ? 200 : statusState === 'unauthorized' ? 401 : 503, contentType: 'application/json', body: JSON.stringify({ state: statusState }) });
  }
  await new Promise(res => setTimeout(res, sendDelay));
  const n = JSON.parse(r.postData()).sessions.length;
  return route.fulfill(sendReply || { status: 200, contentType: 'application/json', body: JSON.stringify({ state: 'confirmed', sent: n, count: n }) });
});
const sends = () => apiCalls.filter(c => c.url.endsWith('/send'));
const snapshot = () => p.evaluate(async () => { const m = await import('/js/store.js'); const { exportedAt, ...d } = m.exportData(); return JSON.stringify(d); });

await p.clock.install({ time: new Date('2026-12-20T09:00:00-03:00') });
await p.goto(BASE);
await p.waitForSelector('[data-act=obimport]');
await p.click('[data-act=obimport]');
await p.setInputFiles('#imp-file', FIXTURE);
await p.waitForSelector('#imp-ok');
await p.click('#imp-ok'); await settle();
log('planejamento sintético importado pelo fluxo normal (protocolo 1.0), sem nenhuma chamada à integração');
assert.equal(apiCalls.length, 0, 'importar não dispara envio');

async function openGarmin(from = '2027-01-01', to = '2027-01-10') {
  await p.evaluate(() => { location.hash = 'corridas'; }); await settle();
  await p.click('[data-act=garmin]');
  await p.waitForSelector('#gm-out');
  await p.fill('#gm-from', from); await p.dispatchEvent('#gm-from', 'change');
  await p.fill('#gm-to', to); await p.dispatchEvent('#gm-to', 'change');
  await settle();
}
const closeSheet = async () => { await p.click('#sheet .sheet-h [data-close]'); await settle(); };

// 1) Sem sessão da autenticação existente: prévia funciona, envio indisponível, nenhuma chamada
const before = await snapshot();
await openGarmin();
assert.match(await p.textContent('#gm-status'), /Sincronização na nuvem/);
assert.equal(await p.locator('#gm-out .imp-r').count(), 5, '5 corridas entre 01 e 10/01');
assert.ok(await p.isDisabled('#gm-send'));
assert.equal(apiCalls.length, 0);
await shot('garmin-01-sem-sessao');
await closeSheet();
assert.equal(await snapshot(), before, 'prévia e cancelar não alteram dados');
log('sem login: prévia somente leitura, botão desativado, nada enviado');

// 2) Proprietário autenticado: avisos exigem confirmação; cancelar não envia
await p.evaluate(() => { localStorage.setItem('pd_sync_on', '1'); localStorage.setItem('fake-ses', JSON.stringify({ access_token: 'token-simulado-' + 'x'.repeat(30), user: { id: 'u1', email: 'dono@exemplo.test' } })); });
await p.reload(); await p.waitForTimeout(800);
await openGarmin();
await p.waitForFunction(() => /Pronto para enviar/.test(document.querySelector('#gm-status').textContent));
assert.match(await p.textContent('#gm-out'), /Avisos a confirmar/);
assert.match(await p.textContent('#gm-out'), /2x\s*- 0\.4km 5:30\/km Pace intensity=interval/);
assert.ok(await p.isDisabled('#gm-send'), 'avisos materiais pedem confirmação');
await p.check('#gm-ack'); await settle();
assert.ok(!(await p.isDisabled('#gm-send')));
const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
assert.ok(w <= 1, 'sem rolagem horizontal no celular');
await shot('garmin-02-previa');
await closeSheet();
assert.equal(sends().length, 0, 'cancelar não envia');
log('prévia com etapas e avisos; confirmação explícita necessária; cancelar não envia');

// 2b) Falha de autenticação no status: uma renovação, nenhuma escrita automática.
const startCalls = apiCalls.length;
rejectStatusOnce = true;
await openGarmin();
await p.waitForFunction(() => /Pronto para enviar/.test(document.querySelector('#gm-status').textContent));
const retried = apiCalls.slice(startCalls);
assert.equal(retried.length, 2);
assert.match(retried[0].auth, /^Bearer token-simulado-/);
assert.match(retried[1].auth, /^Bearer token-renovado-/);
assert.equal(sends().length, 0);
await closeSheet();
statusState = 'config_mismatch';
const beforeMismatch = apiCalls.length;
await openGarmin();
await p.waitForFunction(() => /não correspondem/.test(document.querySelector('#gm-status').textContent));
assert.equal(apiCalls.length - beforeMismatch, 1, 'configuração não dispara renovação');
assert.ok(await p.isDisabled('#gm-send'));
await closeSheet();
statusState = 'ready';

// 3) Mudança no plano entre prévia e confirmação invalida a confirmação
await openGarmin();
await p.waitForFunction(() => /Pronto/.test(document.querySelector('#gm-status').textContent));
await p.check('#gm-ack'); await settle();
await p.evaluate(async () => { const m = await import('/js/store.js'); const mm = await import('/js/model.js'); const d = '2027-01-05'; const v = mm.dayView(m.state, d); const items = v.items.map(i => i.kind === 'run' ? { ...i, blocks: i.blocks.map(b => ({ ...b, paceSec: 400 })) } : i); await m.saveDayOverride(d, items, v.waterGoal); });
await settle();
assert.match(await p.textContent('#gm-out'), /O planejamento mudou/);
assert.ok(await p.isDisabled('#gm-send'), 'nova prévia exige nova confirmação');
log('alteração do plano gera nova prévia e exige nova confirmação');

// 4) Envio: clique duplo gera um único pedido; mensagem honesta
await p.check('#gm-ack'); await settle();
const beforeSend = await snapshot();
await p.click('#gm-send'); await p.click('#gm-send', { force: true }).catch(() => {});
await p.waitForSelector('#gm-close');
assert.equal(sends().length, 1, 'um único pedido');
const req = JSON.parse(sends()[0].body);
assert.match(sends()[0].auth, /^Bearer token-renovado-/);
assert.equal(req.sessions.length, 5); assert.equal(req.acknowledged, true);
assert.ok(!('athlete' in req) && !('description' in req.sessions[0]), 'navegador não envia texto livre nem atleta');
const txt = await p.textContent('#gm-out');
assert.match(txt, /5 corridas enviadas ao Intervals\.icu/);
assert.match(txt, /próximos 7 dias/);
assert.ok(!/sincronizado com o relógio/i.test(txt));
await shot('garmin-03-enviado');
assert.equal(await snapshot(), beforeSend, 'enviar não altera o plano nem registros');
await p.click('#gm-close'); await settle();
log('envio confirmado: 1 pedido, mensagem "enviadas ao Intervals.icu", dados do Hybrid intactos');

// 4b) Fechar e reabrir a janela durante um envio em andamento: sem erro de estado e sem envio concorrente
sendDelay = 2500;
const n0 = sends().length;
await openGarmin();
await p.waitForFunction(() => /Pronto/.test(document.querySelector('#gm-status').textContent));
await p.check('#gm-ack'); await settle();
await p.click('#gm-send');
await p.waitForTimeout(150);
await closeSheet();                                   // fecha no meio do envio
await openGarmin();                                   // reabre: envio anterior ainda em andamento
assert.match(await p.textContent('#gm-out'), /envio anterior ainda está em andamento/);
assert.ok(await p.isDisabled('#gm-send'), 'não permite um segundo envio concorrente');
await p.click('#gm-send', { force: true }).catch(() => {});
await p.waitForSelector('#gm-close', { timeout: 8000 });  // o resultado aparece na janela reaberta
assert.match(await p.textContent('#gm-out'), /5 corridas enviadas ao Intervals\.icu/);
assert.equal(sends().length, n0 + 1, 'um único pedido apesar de fechar/reabrir');
await p.click('#gm-close'); await settle();
// fechar e só reabrir depois que o envio terminou: aviso e resultado guardado para a próxima abertura
await openGarmin();
await p.waitForFunction(() => /Pronto/.test(document.querySelector('#gm-status').textContent));
await p.check('#gm-ack'); await settle();
await p.click('#gm-send'); await p.waitForTimeout(150);
await closeSheet();
await p.waitForFunction(() => /enviadas ao Intervals\.icu/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
await p.evaluate(() => { location.hash = 'corridas'; }); await settle();
await p.click('[data-act=garmin]'); await p.waitForSelector('#gm-close');
assert.match(await p.textContent('#gm-out'), /5 corridas enviadas/);
assert.equal(sends().length, n0 + 2);
await p.click('#gm-close'); await settle();
sendDelay = 300;
log('fechar/reabrir durante o envio: sem erro, sem envio concorrente, resultado mostrado uma vez');

// 5) Resultado incerto e erro externo não quebram o app
sendReply = { status: 502, contentType: 'application/json', body: JSON.stringify({ state: 'uncertain', reason: 'timeout' }) };
await openGarmin();
await p.waitForFunction(() => /Pronto/.test(document.querySelector('#gm-status').textContent));
await p.check('#gm-ack'); await settle();
await p.click('#gm-send');
await p.waitForSelector('#gm-back');
assert.match(await p.textContent('#gm-out'), /Resultado incerto/);
await shot('garmin-04-incerto');
await closeSheet();
await p.evaluate(() => { location.hash = 'dash'; }); await settle();
assert.ok(await p.locator('.today-h').count(), 'Hoje continua funcionando');
log('resultado incerto informado sem repetir envio; restante do app intacto');

// 6) Integração desativada no servidor e offline
statusState = 'disabled';
await openGarmin();
await p.waitForFunction(() => /desativada/.test(document.querySelector('#gm-status').textContent));
assert.ok(await p.isDisabled('#gm-send'));
await closeSheet();
await ctx.setOffline(true);
await openGarmin();
assert.match(await p.textContent('#gm-status'), /Sem conexão/);
assert.ok(await p.isDisabled('#gm-send'));
await closeSheet();
await ctx.setOffline(false);
log('estados desativada e offline: envio indisponível, app segue funcionando');

// 7) Sem corridas no período
statusState = 'ready';
await openGarmin('2026-12-21', '2026-12-31');
assert.match(await p.textContent('#gm-out'), /Nenhuma corrida futura/);
assert.ok(await p.isDisabled('#gm-send'));
await closeSheet();
log('período sem corridas: nada a enviar');

assert.equal(sends().length, 4);
assert.deepEqual(errs, [], 'sem erros no console');
log('sem erros no console');
await b.close();
