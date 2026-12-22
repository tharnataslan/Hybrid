/* Feeder como tipo próprio: importação, registro, ficha, evolução e resumo, ao lado de um registro antigo.
   Uso: app em http://localhost:3000 e `node tests/feeder.e2e.mjs [pasta-de-screenshots]`. PLANO=arquivo.json só gera as telas com outro plano. */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.APP_URL || 'http://localhost:3000/', SHOTS = process.argv[2];
const log = (...a) => console.log('✓', ...a);
const base = () => JSON.parse(readFileSync(new URL('./fixtures/plano-teste-v1.json', import.meta.url)));

const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 15'], locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
const p = await ctx.newPage();
p.setDefaultTimeout(8000);
const errs = [];
p.on('pageerror', e => errs.push(e.message));
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
const settle = () => p.waitForTimeout(350);
const shot = async n => { if (SHOTS) { await settle(); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const goto = async r => { await p.evaluate(h => { location.hash = h; }, r); await settle(); };
const submit = async () => { await p.click('#sheet .sheet-f button[type=submit]'); await settle(); };
const tab = async k => { await goto('musculacao'); await p.click(`[data-act=stab][data-k=${k}]`); await settle(); };
const openToday = async () => { await tab('treinar'); await p.click('[data-act=trainday], [data-act=trainresume]'); await p.waitForSelector('#sheet .exb'); };
const S = (ei, si, f) => `#sheet .set[data-ei="${ei}"][data-si="${si}"] [data-f=${f}]`;
const fill = async (si, load, reps) => { await p.fill(S(0, si, 'load'), String(load)); await p.fill(S(0, si, 'reps'), String(reps)); await p.locator(S(0, si, 'reps')).blur(); };
const file = plan => ({ name: 'plano.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(plan)) });
const strength = () => p.evaluate(() => new Promise(r => { const q = indexedDB.open('performance-dashboard'); q.onsuccess = () => { const g = q.result.transaction('strength').objectStore('strength').getAll(); g.onsuccess = () => r(g.result); }; }));

if (process.env.PLANO) {
  await p.clock.install({ time: new Date(process.env.DIA || '2026-12-23T09:00:00-03:00') });
  await p.goto(BASE); await p.click('[data-act=obimport]');
  await p.setInputFiles('#imp-file', file(JSON.parse(readFileSync(process.env.PLANO)))); await p.click('#imp-ok');
  await p.waitForSelector('.today-h'); await openToday(); await shot('treinar');
  await p.click('#sheet button[data-close] >> nth=0'); await settle();
  await tab('fichas'); await p.click('[data-act=ficha]:has-text("Upper")'); await settle(); await p.locator('#sheet .exc:not(.mini)').scrollIntoViewIfNeeded(); await shot('ficha');
  assert.deepEqual(errs, []); await b.close(); process.exit(0);
}

// 1. Plano antigo, sem feeder: mesma tela de antes
await p.clock.install({ time: new Date('2026-12-14T09:00:00-03:00') });
await p.goto(BASE); await p.click('[data-act=obimport]');
await p.setInputFiles('#imp-file', file(base())); await p.click('#imp-ok');
await p.waitForSelector('.today-h'); await openToday();
assert.equal(await p.locator('#sheet .exb[data-ei="0"] .set-t').first().innerText(), 'A');
assert.equal(await p.locator('#sheet .legend').count(), 0, 'sem feeder, nenhuma linha nova na tela');
await fill(0, 20, 12); await fill(1, 40, 10); await submit();
log('plano sem feeder abre e registra como antes');

// 2. Revisão com feeder
await p.clock.setFixedTime(new Date('2026-12-21T09:00:00-03:00')); await p.reload(); await settle();
const next = base(); next.revisao++;
const sets = next.modulos.musculacao.modelos[0].exercicios[0].series;
sets.splice(1, 0, { id: 'f1', tipo: 'feeder', repeticoes_min: 4, repeticoes_max: 6, carga_kg: null }, { id: 'f2', tipo: 'feeder', repeticoes_min: 2, repeticoes_max: 4, carga_kg: null });
await goto('plano'); await p.click('[data-act=planimport]'); await settle();
await p.setInputFiles('#imp-file', file(next)); await p.click('#imp-ok'); await settle();
await openToday();
const badges = await p.locator('#sheet .exb[data-ei="0"] .set-t').allInnerTexts();
assert.deepEqual(badges.slice(0, 4), ['A', '1', '2', '3']);
assert.equal(await p.locator('#sheet .legend').count(), 0);
assert.match(await p.locator('#sheet .exb[data-ei="0"] [data-plan]').innerText(), /1× feeder 4–6 rep · 1× feeder 2–4 rep/);
assert.equal(await p.innerText(S(0, 0, 'prev')), '20 kg × 12');
assert.equal(await p.locator(S(0, 1, 'prev')).count(), 0, 'feeder não herda carga de outro tipo');
assert.equal(await p.innerText(S(0, 3, 'prev')), '40 kg × 10', 'a série de trabalho segue comparada com a de trabalho');
await fill(0, 20, 10); await fill(1, 30, 5);
assert.ok(await p.locator('#sheet .rest').isVisible(), 'descanso começa também depois do feeder');
await fill(2, 200, 3); await fill(3, 42.5, 9); await shot('treinar'); await submit();
const rec = (await strength()).find(r => r.date === '2026-12-21');
assert.deepEqual(rec.log[0].sets.slice(0, 4).map(s => s.type), ['warmup', 'feeder', 'feeder', 'normal']);
assert.equal((await strength()).length, 2, 'o registro antigo continua');
log('feeder aparece numerado, com descanso e último peso próprios');

// 3. Evolução: 200 kg no feeder não entram
await tab('evolucao');
await p.selectOption('.exsel', rec.log[0].ex); await settle();
assert.deepEqual(await p.$$eval('#main svg.chart .hit', els => els.map(e => e.dataset.tip).filter(t => /kg/.test(t))), ['14/12: 40 kg × 10', '21/12: 42,5 kg × 9']);
const main = await p.locator('#main').innerText();
assert.ok(!main.includes('200')); assert.match(main, /1\s*nesta semana · sem aquecimento e feeder/);
await tab('historico'); assert.equal(await p.locator('.hrow:has-text("1 séries informadas")').count(), 2);
log('gráficos, recordes, grupos e contagem ignoram o feeder');

// 4. Ficha: feeder numerado; o tipo é escolhido no menu ⋮
await tab('fichas'); await p.click('[data-act=ficha]:has-text("Treino A")'); await settle();
const inFicha = async () => (await p.locator('#sheet .exc:not(.mini) .sbadge').allInnerTexts()).slice(0, 4);
assert.deepEqual(await inFicha(), ['A', '1', '2', '3']);
await p.locator('#sheet .exc:not(.mini) .sbadge').nth(1).click(); await settle();
assert.deepEqual(await inFicha(), ['A', 'F', '1', '2'], 'o toque leva o feeder para F');
await p.locator('#sheet .exc:not(.mini) [data-setmenu]').nth(1).click(); await settle();
await p.click('.menu button:has-text("Feeder")'); await settle();
assert.deepEqual(await inFicha(), ['A', '1', '2', '3']);
assert.match(await p.locator('#sheet .exc:not(.mini) .sbadge').nth(1).getAttribute('aria-label'), /Feeder/);
await shot('ficha');
assert.ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1, 'sem rolagem lateral');
log('ficha edita o tipo feeder');

assert.deepEqual(errs, []);
await b.close();
