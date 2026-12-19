/* Teste ponta a ponta (Playwright + Chromium, viewport de iPhone 15).
   Uso: servir a pasta em http://localhost:3000 e rodar `node tests/e2e.mjs [pasta-de-screenshots]`. */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const BASE = process.env.APP_URL || 'http://localhost:3000/';
const SHOTS = process.argv[2] || '';
const log = (...a) => console.log('✓', ...a);

const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 15'], deviceScaleFactor: SHOTS ? 2 : 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(e.message));
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
const shot = async n => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
const settle = () => p.waitForTimeout(350);
const sheetSubmit = async () => { await p.click('#sheet .sheet-f button[type=submit]'); await settle(); };
const task = title => p.locator('.task', { has: p.locator('.task-t', { hasText: title }) }).first();
const isDone = async title => (await task(title).getAttribute('class')).includes('done');
const pctText = async () => (await p.locator('.hero .ring-c b').innerText()).replace(/\s/g, '');

// Segunda-feira, 14/12/2026, 09:00
await p.clock.install({ time: new Date('2026-12-14T09:00:00-03:00') });
await p.goto(BASE);
await p.waitForSelector('#ob');

// 1. Onboarding
await p.fill('textarea[name=d0]', '3 ovos, pão integral, banana');
await p.fill('input[name=water]', '3,5');
await p.click('#ob button[type=submit]');
await p.waitForSelector('.seg');
assert.equal(new URL(p.url()).hash, '#plano');
log('onboarding cria a rotina e abre o planejamento');

// 2. Planejamento: musculação (seg/qui), corrida (seg/qua), hábito diário
await p.click('[data-act=strength][data-id=""]');
await p.fill('#sheet input[name=name]', 'Peito e tríceps');
await p.fill('#sheet input[name=groups]', 'Peito, Tríceps');
await p.click('#sheet .chip:has(input[value="1"])'); await p.click('#sheet .chip:has(input[value="4"])');
await sheetSubmit();
await p.click('[data-act=run][data-id=""]');
await p.fill('#sheet input[name=type]', 'Intervalado');
await p.fill('#sheet input[name=km]', '6');
await p.fill('#sheet input[name=pace]', '5:10');
await p.click('#sheet .chip:has(input[value="1"])'); await p.click('#sheet .chip:has(input[value="3"])');
await sheetSubmit();
// validação: hábito sem dias
await p.click('[data-act=ptab][data-k=habitos]');
await p.click('[data-act=habit][data-id=""]');
await p.fill('#sheet input[name=name]', 'Mobilidade');
for (const d of [0, 1, 2, 3, 4, 5, 6]) await p.click(`#sheet .chip:has(input[value="${d}"])`); // desmarca todos (padrão = todos)
await p.click('#sheet .sheet-f button[type=submit]');
assert.match(await p.locator('#sheet .form-err').innerText(), /ao menos um dia/);
for (const d of [0, 1, 2, 3, 4, 5, 6]) await p.click(`#sheet .chip:has(input[value="${d}"])`);
await sheetSubmit();
log('validação de formulário e cadastro de treinos/hábitos');
await p.click('[data-act=ptab][data-k=semana]');
await settle();
await shot('02-planejamento');
const monday = await p.locator('.wp-day', { hasText: 'Segunda-feira' }).innerText();
assert.match(monday, /Peito e tríceps/); assert.match(monday, /Intervalado/);
const tuesday = await p.locator('.wp-day', { hasText: 'Terça-feira' }).innerText();
assert.doesNotMatch(tuesday, /Intervalado|Peito/);
log('semana gerada automaticamente a partir do plano');

// 3. Dashboard: rotina do dia já montada
await p.click('#nav a[href="#dash"]');
await p.waitForSelector('.hero');
assert.equal(await p.locator('.task').count(), 8); // 2 treinos + 5 refeições + 1 hábito
assert.equal(await pctText(), '0%');
await shot('03-dashboard-vazio');

// marcar café, corrida, água
await task('Café da manhã').locator('.check').click(); await settle();
assert.ok(await isDone('Café da manhã'));
await task('Intervalado').locator('.check').click(); await settle();
assert.ok(await isDone('Intervalado'));
assert.match(await p.locator('#toast').innerText(), /Corrida concluída/);
await p.click('.task-x .linkbtn'); // adicionar dados da corrida
await p.fill('#sheet input[name=km]', '5,4');
await p.fill('#sheet input[name=time]', '28:05');
assert.match(await p.locator('#pace-out').innerText(), /5:12/);
await sheetSubmit();
await p.click('[data-act=water][data-ml="500"]'); await p.click('[data-act=water][data-ml="500"]'); await settle();
assert.match(await p.locator('.water .big').innerText(), /1 \/ 3,5 L/);
const pct1 = await pctText();
// (2 itens + 1/3.5 de água) / (8 + 1) = 25%
assert.equal(pct1, '25%');
log('marcações atualizam progresso:', pct1);
await shot('04-dashboard-marcado');

// 4. Persistência após recarregar
await p.reload(); await p.waitForSelector('.hero');
assert.ok(await isDone('Café da manhã')); assert.ok(await isDone('Intervalado'));
assert.equal(await pctText(), pct1);
log('dados persistem após recarregar a página');

// 5. Corridas: registro vinculado sem duplicidade
await p.click('#nav a[href="#corridas"]'); await settle();
assert.equal(await p.locator('.hrow').count(), 1);
assert.match(await p.locator('.hrow').innerText(), /5,4/);
// registrar manualmente vinculando ao mesmo item -> não pode duplicar
await p.click('[data-act=newrun]');
assert.equal(await p.locator('#sheet select[name=link]').count(), 0, 'corrida já vinculada não aparece como opção');
await p.fill('#sheet input[name=km]', '3');
await p.fill('#sheet input[name=title]', 'Regenerativo');
await sheetSubmit();
assert.equal(await p.locator('.hrow').count(), 2);
await shot('05-corridas');
log('histórico de corridas, vínculo único e registro manual');

// desmarcar corrida com dados mantém o registro
await p.click('#nav a[href="#dash"]'); await settle();
await task('Intervalado').locator('.check').click(); await settle();
assert.ok(!(await isDone('Intervalado')));
await p.click('#nav a[href="#corridas"]'); await settle();
assert.equal(await p.locator('.hrow').count(), 2);
await p.click('#nav a[href="#dash"]'); await settle();
await task('Intervalado').locator('.check').click(); await settle();
await p.click('#nav a[href="#corridas"]'); await settle();
assert.equal(await p.locator('.hrow').count(), 2, 'remarcar reaproveita o registro existente');
log('desmarcar/remarcar não perde nem duplica registros');

// 6. Musculação: marcar treino planejado sem dados cria sessão
await p.click('#nav a[href="#dash"]'); await settle();
await task('Peito e tríceps').locator('.check').click(); await settle();
await p.click('#nav a[href="#musculacao"]'); await settle();
assert.equal(await p.locator('.hrow').count(), 1);
await shot('06-musculacao');
log('musculação registrada a partir do checklist');

// 7. Alterar rotina padrão com o dia já iniciado -> vale a partir de amanhã
await p.click('#nav a[href="#plano"]'); await settle();
await p.click('[data-act=ptab][data-k=refeicoes]');
await p.locator('.pi', { hasText: 'Jantar' }).click();
await p.fill('#sheet input[name=time]', '20:00');
await p.fill('#sheet textarea[name=desc]', 'Arroz, feijão, frango');
await sheetSubmit();
assert.match(await p.locator('#toast').innerText(), /amanhã/);
await p.click('#nav a[href="#dash"]'); await settle();
assert.match(await task('Jantar').innerText(), /21:00/, 'hoje preservado');
assert.equal(await p.locator('[data-act=applytoday]').count(), 1);
log('alteração da rotina padrão preserva o dia iniciado');

// 8. Alteração pontual: quarta sem corrida
await p.click('#nav a[href="#plano"]'); await settle();
await p.click('[data-act=ptab][data-k=semana]');
await p.fill('#pick-day', '2026-12-16');
await p.click('[data-act=openday]');
const runRow = p.locator('#sheet .de-row', { hasText: 'Corrida' });
await runRow.locator('[data-rm]').click();
await sheetSubmit();
assert.equal(await p.locator('.exc-i').count(), 1);
await p.click('#nav a[href="#dash"]'); await settle();
await p.click('[data-act=pick][data-d="2026-12-16"]'); await settle();
assert.equal(await task('Intervalado').count(), 0, 'quarta sem corrida');
assert.match(await task('Jantar').innerText(), /20:00/, 'quarta usa a nova rotina');
assert.equal(await p.locator('.check:disabled').count() > 0, true, 'dia futuro não permite marcar');
log('alteração de um dia específico sem afetar a rotina');

// 9. Virada do dia: terça
await p.clock.setSystemTime(new Date('2026-12-15T08:00:00-03:00'));
await p.reload(); await p.waitForSelector('.hero');
assert.match(await p.locator('.dash-h').innerText(), /Terça/);
assert.equal(await task('Intervalado').count(), 0);
assert.match(await task('Jantar').innerText(), /20:00/);
assert.equal(await pctText(), '0%');
await task('Almoço').locator('.check').click(); await settle();
// segunda continua intacta
await p.click('[data-act=shift][data-n="-1"]'); await settle();
assert.ok(await isDone('Café da manhã'));
assert.match(await task('Jantar').innerText(), /21:00/);
assert.equal(await pctText(), '37%'); // (3 itens + 1/3,5 de água) / 9
log('mudança de data: novo dia gerado e histórico anterior intacto');
await p.click('[data-act=pick][data-d="2026-12-15"]'); await settle();
await shot('07-dashboard-terca');

// 10. Gráficos com dados reais e estados vazios
await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await settle();
assert.ok(await p.locator('.charts .chart').count() >= 3);
await p.click('#nav a[href="#alimentacao"]'); await settle();
assert.ok(await p.locator('.charts .chart').count() >= 3);
await shot('08-alimentacao');
await p.click('#nav a[href="#dash"]'); await settle();
await p.click('.dash-h a[href="#ajustes"]'); await settle();
assert.match(await p.locator('.kv').first().innerText(), /IndexedDB/);
await shot('09-ajustes');
log('gráficos renderizados e ajustes');

// 11. Backup: exportar
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act=export]')]);
const data = JSON.parse(await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8'));
assert.equal(data.runs.length, 2); assert.ok(data.days.length >= 2);
log('backup exportado com', data.days.length, 'dias e', data.runs.length, 'corridas');

// 12. Layout: nada transborda horizontalmente no iPhone
for (const r of ['dash', 'plano', 'corridas', 'musculacao', 'alimentacao', 'ajustes']) {
  await p.goto(BASE + '#' + r); await settle();
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(over <= 0, `overflow horizontal em ${r}: ${over}px`);
}
log('sem overflow horizontal em 393px');

assert.deepEqual(errs, [], 'erros no console');
log('nenhum erro no console');
await b.close();
