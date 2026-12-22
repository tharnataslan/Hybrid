/* Tempo sem dois-pontos no teclado, confirmação do backup e treino movido para hoje.
   Uso: app em http://localhost:3000 e `node tests/correcoes.e2e.mjs [pasta-de-screenshots]`. */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.APP_URL || 'http://localhost:3000/', SHOTS = process.argv[2];
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 15'], locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
const p = await ctx.newPage(); p.setDefaultTimeout(5000);
const errs = []; p.on('pageerror', e => errs.push(e.message));
const shot = async n => { await p.waitForTimeout(350); if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
const hash = async h => { await p.evaluate(x => { location.hash = x; }, h); await p.waitForTimeout(250); };
const st = fn => p.evaluate(`(async () => { const s = (await import('/js/store.js')).state; return (${fn})(s); })()`);
await p.clock.install({ time: new Date('2026-12-22T09:00:00-03:00') });
await p.goto(BASE); await p.click('[data-act=obmanual]'); await p.click('#ob button[type=submit]'); await p.waitForSelector('.today-h');

// 1. Só dígitos, como no teclado do iPhone
await hash('corridas'); await p.click('[data-k=historico]'); await p.click('[data-act=newrun]');
await p.fill('[name=km]', '5');
const time = p.locator('[name=time]');
await time.pressSequentially('2830'); assert.equal(await time.inputValue(), '28:30');
assert.match(await p.innerText('#pace-out'), /5:42/); await shot('1-tempo');
for (let i = 0; i < 4; i++) await p.keyboard.press("Backspace"); assert.equal(await time.inputValue(), "");
await time.pressSequentially('10530'); assert.equal(await time.inputValue(), '1:05:30');
await p.evaluate(() => document.querySelector('[name=time]').setSelectionRange(2, 2)); // correção no meio: apagar passa pelo ":"
await p.keyboard.press('Backspace'); await p.keyboard.press('Backspace');
assert.equal(await time.inputValue(), '05:30');
await time.fill(''); await time.pressSequentially('45'); await p.locator('[name=km]').focus(); assert.equal(await time.inputValue(), '45:00');
await time.fill('250000'); await p.click('#sheet button[type=submit]'); assert.match(await p.innerText('#sheet .form-err'), /Tempo inválido/);
await time.fill('2830'); await p.click('#sheet button[type=submit]'); await p.waitForTimeout(300);
assert.deepEqual(await st('s => s.runs.map(r => r.sec)'), [1710]);
await p.click('[data-k=plano]'); await p.click('[data-act=runplan]');
await p.locator('[name=pace]').pressSequentially('545'); assert.equal(await p.inputValue('[name=pace]'), '5:45');
await p.click('#sheet .scr-h [data-close]').catch(() => {});
console.log('✓ tempo e ritmo digitados só com números');
await p.goto(BASE + '#dash').catch(() => {}); await p.reload(); await p.waitForSelector('.today-h');

// 2. Backup antigo pede confirmação
const file = async () => ({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(await p.evaluate(async () => JSON.stringify((await import('/js/store.js')).exportData()))) });
const water = ml => p.evaluate(async x => (await import('/js/store.js')).setWater('2026-12-22', x), ml);
await water(500); const old = await file(); await water(2500);
await hash('ajustes');
const pick = f => p.setInputFiles('[data-act="change:import"]', f);
await pick(old); await p.waitForSelector('#sheet.on'); await shot('2-backup');
assert.match(await p.innerText('#sheet'), /22\/12\/2026/);
await p.click('#sheet .sheet-f [data-close]'); await p.waitForTimeout(300);
assert.equal(await st("s => s.days['2026-12-22'].water"), 2500);
await pick(old); await p.click('#sheet button[type=submit]'); await p.waitForTimeout(500);
assert.equal(await st("s => s.days['2026-12-22'].water"), 500);
await pick({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') }); await p.waitForTimeout(200);
assert.match(await p.innerText('#toast'), /inválido/);
console.log('✓ backup: mostra a data, cancelar não muda nada, confirmar substitui');

// 3. Treino de quarta feito na terça
await p.evaluate(async () => { const s = await import('/js/store.js'); await s.saveTemplates('strength', [{ id: 'up', name: 'Upper', groups: [], desc: '', days: [3], exercises: [{ id: 'e', name: 'Supino', sets: [{ reps: 8 }] }] }]); });
await hash('musculacao'); await p.click('[data-k=treinar]');
await p.click('[data-act=trainficha]'); await p.waitForSelector('#as-extra'); await shot('3-mover');
assert.match(await p.innerText('#sheet'), /quarta-feira, 23 de dezembro/);
await p.click('#as-extra'); await p.waitForTimeout(200); assert.match(await p.innerText('#sheet .scr-t'), /Registrar sessão/);
await p.click('#sheet [data-cancel]'); await p.waitForTimeout(400);
assert.equal(await st("s => !!s.days['2026-12-23']"), false, 'treino extra não move nada');
await p.click('[data-act=trainficha]'); await p.click('#sheet button[type=submit]');
await p.waitForSelector('[data-f=load]'); await p.fill('[data-f=load]', '40'); await p.fill('[data-f=reps]', '8');
await p.click('#sheet button[type=submit]'); await p.waitForTimeout(400);
await hash('dash'); assert.match(await p.locator('.task', { hasText: 'Upper' }).getAttribute('class'), /done/);
await p.clock.setFixedTime(new Date('2026-12-23T09:00:00-03:00')); await p.reload(); await p.waitForSelector('.today-h');
assert.equal(await p.locator('.task', { hasText: 'Upper' }).count(), 0);
await p.clock.setFixedTime(new Date('2026-12-30T09:00:00-03:00')); await p.reload(); await p.waitForSelector('.today-h');
assert.equal(await p.locator('.task', { hasText: 'Upper' }).count(), 1, 'a semana seguinte não muda');
console.log('✓ treino movido: concluído hoje, sem pendência no dia original, próxima semana igual');

// 4. Catálogos em Ajustes; sem botão de importar do app anterior e registros antigos preservados
await p.evaluate(async () => { const s = await import('/js/store.js'); await s.importLegacy({ runs: [{ id: 'old', date: '2026-01-05', km: 5, sec: 1500, type: 'Longão' }], log: [{ id: 'oldw', date: '2026-01-06', split: 'A', items: [{ name: 'Supino' }] }] }); });
await p.evaluate(() => { localStorage.setItem('fit_c_x', '{"runs":[{"id":"old"}],"log":[]}'); });
await p.reload(); await p.waitForSelector('.today-h');
await hash('plano'); assert.equal(await p.locator('[data-act=catexport]').count(), 0);
await hash('ajustes'); assert.doesNotMatch(await p.innerText('body'), /app anterior/i); await shot('4-ajustes');
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act=catexport]')]);
assert.match(dl.suggestedFilename(), /^hybrid-catalogos-\d{4}-\d\d-\d\d\.json$/);
const cat = JSON.parse(readFileSync(await dl.path(), 'utf8'));
assert.ok(JSON.stringify(cat).length > 10000, 'catálogo completo');
assert.deepEqual(await st("s => [s.runs, s.strength].map(l => l.filter(x => x.source === 'legacy').length)"), [1, 1]);
console.log('✓ catálogos exportados em Ajustes, registros do app anterior preservados');
assert.deepEqual(errs, []);
await b.close();
