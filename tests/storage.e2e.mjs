/* Falhas do armazenamento local, provocadas no navegador (Playwright + Chromium).
   Uso: app servido em http://localhost:3000 e `node tests/storage.e2e.mjs`. */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = createRequire(process.execPath.replace(/bin\/node$/, 'lib/node_modules/'))('playwright'); }
const BASE = process.env.APP_URL || 'http://localhost:3000/';
const DAY = '2026-12-14';
const b = await pw.chromium.launch();
/* __fault: { kind, times } é consumido a cada transação de escrita ou abertura do banco. */
const inject = () => {
  const take = kind => { const f = window.__fault; if (!f || f.kind !== kind || f.times < 1) return false; f.times--; return true; };
  const tr = IDBDatabase.prototype.transaction, put = IDBObjectStore.prototype.put, open = IDBFactory.prototype.open;
  let doomed = null;
  IDBDatabase.prototype.transaction = function (n, m) {
    window.__conn = this;
    if (m === 'readwrite' && take('quota')) throw new DOMException('cheio', 'QuotaExceededError');
    const t = tr.apply(this, arguments);
    if (m === 'readwrite' && take('abort')) doomed = t;
    return t;
  };
  IDBObjectStore.prototype.put = function () { const r = put.apply(this, arguments); if (this.transaction === doomed) r.addEventListener('success', () => { try { r.transaction.abort(); } catch { /* já interrompida */ } }); return r; };
  IDBFactory.prototype.open = function () {
    if (sessionStorage.failOpen > 0) { sessionStorage.failOpen--; const r = {}; setTimeout(() => { r.error = new DOMException('Connection to Indexed Database server lost', 'UnknownError'); r.onerror(); }, 0); return r; }
    return open.apply(this, arguments);
  };
};
const ctx = await b.newContext({ ...pw.devices['iPhone 15'], deviceScaleFactor: 1, serviceWorkers: 'block' });
await ctx.addInitScript(inject);
const p = await ctx.newPage();
await p.goto(BASE);
await p.evaluate(async d => { const s = await import('/js/store.js'); await s.initPlan(); await s.setWater(d, 100); }, DAY);
const water = () => p.evaluate(async d => (await (await import('/js/db.js')).getAll('days')).find(x => x.date === d).water, DAY);
const save = (ml, fault) => p.evaluate(async ([d, ml, fault]) => {
  const s = await import('/js/store.js'); let msg = '';
  s.setErrorHandler(m => { msg = m; });
  window.__fault = fault;
  try { await s.setWater(d, ml); return 'ok'; } catch { return msg; } finally { window.__fault = null; }
}, [DAY, ml, fault]);

await p.evaluate(() => window.__conn.close());
assert.equal(await save(200), 'ok'); assert.equal(await water(), 200);
console.log('✓ conexão fechada: reabre e grava');

assert.equal(await save(300, { kind: 'abort', times: 1 }), 'ok'); assert.equal(await water(), 300);
console.log('✓ gravação interrompida uma vez: tenta de novo e grava');

let m = await save(400, { kind: 'abort', times: 99 });
assert.match(m, /interrompeu a gravação/); assert.doesNotMatch(m, /cheio/); assert.equal(await water(), 300);
console.log('✓ interrupção persistente: aviso correto e valor anterior preservado');

m = await save(400, { kind: 'quota', times: 1 });
assert.match(m, /Falta espaço livre/); assert.equal(await water(), 300);
console.log('✓ falta de espaço informada pelo navegador: aviso específico');

await p.evaluate(async d => { const s = await import('/js/store.js'); window.__fault = { kind: 'abort', times: 1 }; await Promise.all([s.setWater(d, 500), s.setWater(d, 600)]); }, DAY);
assert.equal(await water(), 600);
console.log('✓ toques seguidos: a repetição não sobrescreve o mais novo');

await p.evaluate(() => { sessionStorage.failOpen = 1; });
await p.reload(); await p.waitForSelector('.today-h');
assert.equal(await water(), 600);
console.log('✓ banco falha uma vez ao abrir: abre na nova tentativa');

await p.evaluate(() => { sessionStorage.failOpen = 99; });
await p.reload(); await p.waitForSelector('text=Não foi possível abrir seus dados');
assert.equal(await p.locator('[data-act=obimport]').count(), 0, 'não mostra a primeira abertura');
assert.equal(await p.evaluate(() => Object.keys(localStorage).filter(k => /^pd_/.test(k)).length), 0);
await p.evaluate(() => { sessionStorage.failOpen = 0; });
await p.click('text=Tentar novamente'); await p.waitForSelector('.today-h');
assert.equal(await water(), 600);
console.log('✓ banco não abre: mostra o erro, não parece vazio, e os dados voltam');
await b.close();
