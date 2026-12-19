/* Teste ponta a ponta (Playwright + Chromium, viewport de iPhone 15).
   Uso: servir a pasta em http://localhost:3000 e rodar `node tests/e2e.mjs [pasta-de-screenshots]`. */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = createRequire(process.execPath.replace(/bin\/node$/, 'lib/node_modules/'))('playwright'); }
const { chromium, devices } = pw;
const BASE = process.env.APP_URL || 'http://localhost:3000/';
const SHOTS = process.argv[2] || '';
const FIXTURE = fileURLToPath(new URL('./fixtures/plano-teste-v1.json', import.meta.url));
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
const goto = async r => { await p.evaluate(h => { location.hash = h; }, r); await settle(); };
const noOverflow = async name => { const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(w <= 1, `overflow horizontal em ${name}: ${w}px`); };

// Segunda-feira, 14/12/2026, 09:00
await p.clock.install({ time: new Date('2026-12-14T09:00:00-03:00') });
await p.goto(BASE);
await p.waitForSelector('[data-act=obimport]');
await shot('00-primeira-abertura');

// 1. Primeira abertura: importar o planejamento completo em uma sequência única
await p.click('[data-act=obimport]');
await p.setInputFiles('#imp-file', FIXTURE);
await p.waitForSelector('#imp-ok');
const prev = await p.locator('.imp-prev').innerText();
assert.match(prev, /Plano de teste automatizado/);
assert.match(prev, /Hábitos\s*sem alteração/);
assert.match(prev, /14\/12 a 27\/12/);
await shot('01-previa');
await p.click('#imp-ok');
await p.waitForSelector('.today-h');
await settle();
log('primeira abertura: importar → prévia → confirmar → Hoje');

// 2. Hoje: data, progresso, ordem obrigatória das seções
const order = await p.$$eval('#main section.card', els => els.map(e => [...e.classList].find(c => c.startsWith('sec-') || ['water', 'wgrid'].includes(c))).filter(Boolean));
assert.deepEqual(order, ['sec-meal', 'sec-strength', 'water', 'wgrid']);
assert.match(await p.locator('.pt-n').innerText(), /0%\s*0 de 3 objetivos/);
assert.ok(await task('Almoço').isVisible());
assert.match(await task('Almoço').innerText(), /Arroz, integral, cozido/);
await shot('02-hoje');
await noOverflow('Hoje');
log('Hoje mostra data, progresso e checklist na ordem definida');

// 3. Um toque conclui, desfazer funciona, o item permanece visível
await p.click('.task:has-text("Almoço") .check');
await settle();
assert.ok(await isDone('Almoço'));
assert.match(await p.locator('.pt-n').innerText(), /1 de 3/);
await p.click('#toast [data-t=u]'); await settle();
assert.ok(!await isDone('Almoço'));
await p.click('.task:has-text("Almoço") .check'); await settle();
log('concluir com um toque, desfazer e refazer');

// 4. Musculação: conclusão rápida não inventa séries
await p.click('.task:has-text("Treino A") .check'); await settle();
assert.ok(await isDone('Treino A'));
let recs = await p.evaluate(() => new Promise(r => { const q = indexedDB.open('performance-dashboard'); q.onsuccess = () => { const g = q.result.transaction('strength').objectStore('strength').getAll(); g.onsuccess = () => r(g.result); }; }));
assert.equal(recs.length, 1); assert.equal(recs[0].log, null); assert.ok(recs[0].link);
log('conclusão rápida da musculação cria vínculo sem dados fictícios');

// 5. Registro detalhado: tocar no nome abre a ficha planejada; informar uma série
await p.click('.task:has-text("Treino A") .task-b');
await p.waitForSelector('#sheet .exb');
assert.match(await p.locator('#sheet').innerText(), /Supino reto com barra/);
assert.match(await p.locator('#sheet .set[data-si="1"] .set-p').innerText(), /8–12 rep × 40 kg/);
await p.fill('#sheet .set[data-ei="0"][data-si="1"] input[data-f=load]', '42,5');
await p.fill('#sheet .set[data-ei="0"][data-si="1"] input[data-f=reps]', '10');
await shot('03-sessao');
await sheetSubmit();
recs = await p.evaluate(() => new Promise(r => { const q = indexedDB.open('performance-dashboard'); q.onsuccess = () => { const g = q.result.transaction('strength').objectStore('strength').getAll(); g.onsuccess = () => r(g.result); }; }));
assert.equal(recs.length, 1, 'sem duplicar a sessão');
const sets = recs[0].log[0].sets;
assert.equal(sets[1].load, 42.5); assert.equal(sets[1].reps, 10); assert.equal(sets[1].done, true);
assert.equal(sets[2].load, null); assert.equal(sets[2].done, false);
assert.match(await task('Treino A').innerText(), /1 séries registradas/);
log('registro detalhado salva só o que foi informado, sem duplicar');

// 6. Hidratação: botões rápidos, desfazer e quantidade manual
await p.click('[data-act=water][data-ml="500"]'); await settle();
assert.match(await p.locator('.water-line').innerText(), /0,5/);
await p.click('#toast [data-t=u]'); await settle();
assert.match(await p.locator('.water-line').innerText(), /^0\s/);
await p.click('[data-act=wateradd]');
await p.fill('#sheet input[name=ml]', '330'); await sheetSubmit();
assert.match(await p.locator('.water-line').innerText(), /0,33/);
log('hidratação com botões rápidos, desfazer e quantidade manual');

// 7. Grade semanal
const cells = await p.locator('.wgrid .gc[data-tip]').count();
assert.equal(cells, 4 * 7); // alimentação, musculação, corrida (terça) e hidratação
assert.ok(await p.locator('.wgrid .gc.future').count() > 0);
log('grade semanal compacta por categoria');

// 8. Reimportar o mesmo arquivo não duplica
await goto('plano');
await p.click('[data-act=planimport]');
await p.setInputFiles('#imp-file', FIXTURE);
await p.waitForSelector('.imp-prev');
assert.match(await p.locator('.imp-prev').innerText(), /já foi importado/);
assert.equal(await p.locator('#imp-ok').count(), 0);
await p.click('#sheet .sheet-h [data-close]'); await settle();
assert.equal(await p.locator('[data-act=layer]').count(), 1);
await shot('04-planejar');
await noOverflow('Planejar');
log('reimportação idêntica bloqueada sem duplicar');

// 9. Persistência após recarregar
await goto('dash'); await p.reload(); await p.waitForSelector('.today-h');
assert.ok(await isDone('Almoço')); assert.ok(await isDone('Treino A'));
log('dados persistem após recarregar');

// 10. Dia seguinte: corrida com blocos e registro realizado
await p.clock.setFixedTime(new Date('2026-12-15T07:00:00-03:00'));
await p.reload(); await p.waitForSelector('.today-h');
assert.match(await p.locator('.today-h h1').innerText(), /15 de dezembro/);
assert.ok(!await isDone('Almoço'), 'novo dia começa limpo');
await p.click('.task:has-text("Tiros de 400 m") .task-b');
await p.waitForSelector('#sheet .plan-box');
assert.match(await p.locator('#sheet .plan-box').innerText(), /6 × 400 m @ 4:30\/km · rec. 200 m/);
await p.fill('#sheet input[name=km]', '6,4');
await p.fill('#sheet input[name=time]', '32:00');
assert.match(await p.locator('#pace-out').innerText(), /5:00/);
await sheetSubmit();
assert.ok(await isDone('Tiros de 400 m'));
assert.match(await task('Tiros de 400 m').innerText(), /6,4 km em 32:00/);
log('corrida: plano com blocos, registro realizado e ritmo calculado');

// 11. Musculação: evolução e biblioteca
await goto('musculacao');
await p.click('[data-act=stab][data-k=evolucao]'); await settle();
assert.match(await p.locator('#main').innerText(), /42,5\s*kg × 10/);
await p.click('[data-act=stab][data-k=biblioteca]'); await p.waitForSelector('#libq');
assert.match(await p.locator('#main').innerText(), /125 exercícios essenciais/);
await p.fill('#libq', 'agachamento'); await settle();
assert.ok(await p.locator('.plist.lib .pi').count() > 0);
await noOverflow('Musculação');
log('musculação: recordes, evolução e biblioteca de 125');

// 12. Editar ficha importada vale a partir do dia seguinte e não reescreve o passado
await p.click('[data-act=stab][data-k=fichas]'); await settle();
assert.match(await p.locator('#main').innerText(), /Do planejamento importado/);
await p.click('[data-act=ficha]:has-text("Treino A")');
await p.fill('#sheet input[name=name]', 'Treino A2');
await sheetSubmit();
const past = await p.evaluate(() => new Promise(r => { const q = indexedDB.open('performance-dashboard'); q.onsuccess = () => { const g = q.result.transaction('days').objectStore('days').get('2026-12-14'); g.onsuccess = () => r(g.result); }; }));
assert.ok(past.items.some(i => i.title === 'Treino A'));
log('editar ficha importada preserva o passado');

// 13. Alimentação: banco TACO
await goto('alimentacao');
await p.click('[data-act=ftab][data-k=banco]'); await p.waitForSelector('#foodq');
await p.fill('#foodq', 'merluza assado'); await settle();
await p.click('[data-act=food]:has-text("Merluza, filé, assado")');
assert.match(await p.locator('#sheet').innerText(), /Fibra alimentar \(g\)\s*NA \(não aplicável\)/);
await p.click('#sheet .sheet-h [data-close]'); await settle();
await noOverflow('Alimentação');
log('banco TACO com status de nutrientes preservados');

// 14. Perfil e medidas
await goto('perfil');
await p.click('[data-act=editmeasure][data-id=""]');
await p.fill('#sheet input[name=weight]', '80,5');
await p.fill('#sheet input[name=waist]', '84');
await sheetSubmit();
assert.match(await p.locator('#main').innerText(), /80,5/);
await shot('05-perfil');
await noOverflow('Perfil');
log('perfil com medidas corporais');

// 15. Navegação: seis destinos
const tabs = await p.$$eval('#nav a', as => as.map(a => a.innerText.trim()));
assert.deepEqual(tabs, ['Hoje', 'Planejar', 'Musculação', 'Corrida', 'Alimentação', 'Perfil']);
log('navegação inferior com seis destinos');

assert.deepEqual(errs, [], 'erros no console: ' + errs.join('\n'));
log('sem erros no console');
await b.close();
