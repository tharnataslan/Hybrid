/* Resumo do mês para o Claude: prévia, período, arquivo baixado e menu de compartilhar.
   Uso: app em http://localhost:3000 e `node tests/resumo.e2e.mjs [pasta-de-screenshots]`. */
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.APP_URL || 'http://localhost:3000/', SHOTS = process.argv[2];
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 15'], locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', acceptDownloads: true });
const p = await ctx.newPage(); p.setDefaultTimeout(5000);
const errs = []; p.on('pageerror', e => errs.push(e.message));
const shot = async (n, o = {}) => { await p.waitForTimeout(350); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, ...o }); };
const dump = () => p.evaluate(async () => { const { exportedAt, ...d } = (await import('/js/store.js')).exportData(); return JSON.stringify(d); });
const open = async () => { await p.evaluate(() => { location.hash = 'plano'; }); await p.click('[data-act=resumo]'); await p.waitForSelector('#sum-out .kv'); };
await p.clock.install({ time: new Date('2026-12-22T09:00:00-03:00') });
// Sem compartilhamento de arquivos: baixa.
await p.addInitScript(() => { navigator.canShare = () => !!window.__share; navigator.share = async d => window.__share(d); });
await p.goto(BASE); await p.click('[data-act=obmanual]'); await p.click('#ob button[type=submit]'); await p.waitForSelector('.today-h');

// 1. Sem registros: avisa e não gera arquivo
await open(); await p.click('#sheet button[type=submit]');
assert.match(await p.innerText('#sheet .form-err'), /Nenhum registro/);
await p.click('#sheet .icon-btn[data-close]');

// 2. Com registros reais, gravados pelas mesmas ações do app
await p.evaluate(async () => {
  const s = await import('/js/store.js'), m = await import('/js/model.js'), d = '2026-12-22';
  await s.saveTemplates('strength', [{ id: 'up', name: 'Upper', days: [2], exercises: [{ id: 'e', ex: 'HYB-EX-001', name: 'Supino reto', sets: [{ reps: 8, repsMax: 12 }] }] }]);
  await s.saveRecord('strength', { date: d, name: 'Upper', groups: [], exercises: '', minutes: 50, notes: '', link: d + '|up', log: [{ id: 'e', ex: 'HYB-EX-001', name: 'Supino reto', sets: [{ id: '1', type: 'normal', pReps: 8, pRepsMax: 12, pLoad: null, reps: 10, load: 60, done: true }] }] });
  await s.saveRecord('runs', { date: d, title: 'Rodagem leve', type: 'rodagem_leve', km: 5.2, sec: 1920, hr: 138, rpe: 4, notes: '', link: null });
  await s.setDone(d, m.dayView(s.state, d).items.find(i => i.kind === 'meal').id, true);
  await s.saveMeasure({ date: d, weight: 96.8 });
});
const before = await dump();
await p.evaluate(() => { location.hash = 'plano'; }); await p.waitForTimeout(200);
await p.locator('[data-act=resumo]').scrollIntoViewIfNeeded(); await shot('1-planejar');
await open(); await shot('2-resumo');
const box = await p.innerText('#sum-out');
assert.match(box, /Treinos de musculação\s*1/); assert.match(box, /Corridas\s*1 · 5,2 km/); assert.match(box, /medidas\s*1/);
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#sheet button[type=submit]')]);
assert.equal(dl.suggestedFilename(), 'hybrid-resumo-2026-12-22-a-2026-12-22.txt');
const text = await readFile(await dl.path(), 'utf8');
assert.match(text, /Supino reto \[HYB-EX-001\]: 60 kg × 10 rep \| planejado: 8–12 rep/); assert.match(text, /5,2 km · 32:00 · 6:09\/km · 138 bpm/); assert.match(text, /Peso 96,8 kg/);
console.log('✓ prévia e arquivo com os números registrados');

// 3. Datas inválidas
await open(); await p.fill('[name=from]', '2026-12-23'); await p.dispatchEvent('[name=from]', 'change'); await p.click('#sheet button[type=submit]');
assert.match(await p.innerText('#sheet .form-err'), /depois da final/);
await p.fill('[name=to]', '2026-12-24'); await p.click('#sheet button[type=submit]'); assert.match(await p.innerText('#sheet .form-err'), /futura/);
await p.click('#sheet .icon-btn[data-close]');

// 4. Menu de compartilhar: fechar mantém a folha; concluir fecha
await p.evaluate(() => { window.__share = async () => { throw new DOMException('', 'AbortError'); }; });
await open(); await p.click('#sheet button[type=submit]'); await p.waitForTimeout(200);
assert.equal(await p.locator('#sheet.on').count(), 1);
await p.evaluate(() => { window.__share = async d => { window.__file = [d.files[0].name, d.files[0].type]; }; });
await p.click('#sheet button[type=submit]'); await p.waitForTimeout(500);
assert.deepEqual(await p.evaluate(() => window.__file), ['hybrid-resumo-2026-12-22-a-2026-12-22.txt', 'text/plain']);
assert.equal(await p.locator('#sheet.on').count(), 0);
console.log('✓ datas conferidas e compartilhamento');
assert.equal(await dump(), before, 'gerar o resumo não altera nenhum dado');
assert.deepEqual(errs, []);
if (SHOTS) (await import('node:fs/promises')).writeFile(`${SHOTS}/exemplo.txt`, text);
await b.close();
