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
const discard = async (selector, accept) => {
  let message;
  const onDialog = async d => { message = d.message(); if (accept) await d.accept(); else await d.dismiss(); };
  p.once('dialog', onDialog);
  try { await p.click(selector); await settle(); } finally { p.off('dialog', onDialog); }
  assert.match(message || '', /Descartar/);
};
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
assert.match(await task('Almoço').innerText(), /Arroz integral/);
assert.doesNotMatch(await task('Almoço').innerText(), /cozido/, 'nome curto na lista; o completo fica no detalhe');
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
assert.match(await p.locator('#sheet [data-plan]').first().innerText(), /8–12 rep × 40 kg/);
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

// 12b. Editor de treino em tela cheia: tipo da série por toque, nova série, ⋮ remover, salvar
await p.click('[data-act=ficha]:has-text("Treino A2")'); await settle();
assert.ok(await p.locator('#sheet .sheet.screen').isVisible());
assert.match(await p.locator('#sheet .ed-head').innerText(), /Treino A2\s*Musculação\s*\/\s*Planejamento importado/);
const badges = () => p.$$eval('#sheet .exc:not(.mini) .sbadge', bs => bs.map(b => b.textContent.trim()));
const b0 = await badges();
await p.click('#sheet .exc:not(.mini) [data-addset]'); await settle();
assert.equal((await badges()).length, b0.length + 1);
// aquecimento → feeder → normal
await p.click('#sheet .exc:not(.mini) .sbadge >> nth=0'); await settle();
await p.click('#sheet .exc:not(.mini) .sbadge >> nth=0'); await settle();
await p.click('#sheet .exc:not(.mini) [data-setmenu] >> nth=-1'); await settle();
await p.click('.menu button:has-text("Remover série")'); await settle();
assert.equal((await badges()).length, b0.length);
await p.fill('#sheet .exc:not(.mini) .sgrid[data-si="1"] [data-k=load]', '45');
await shot('06-editor-treino');
assert.equal(await p.evaluate(() => { const s = document.querySelector('#sheet .sheet-b'); return s.scrollWidth - s.clientWidth; }), 0);
await p.click('#sheet .scr-f button[type=submit]'); await settle();
await p.click('[data-act=ficha]:has-text("Treino A2")'); await settle();
assert.equal(await p.inputValue('#sheet .exc:not(.mini) .sgrid[data-si="1"] [data-k=load]'), '45');
await p.fill('#sheet input[name=name]', 'Rascunho temporário');
await discard('#sheet [data-cancel]', false);
assert.equal(await p.inputValue('#sheet input[name=name]'), 'Rascunho temporário');
await discard('#sheet .scr-h [data-close]', true);
assert.ok(!await p.locator('#sheet').evaluate(el => el.classList.contains('on')));
assert.ok(await p.locator('[data-act=ficha]:has-text("Treino A2")').isVisible());
log('editor de treino: séries por toque, menu ⋮, salvar e descarte protegido');

// 12c. Editor de corrida: resumo esquemático, subtela de etapa, repetição com recuperação
await goto('corridas');
await p.click('[data-act=runplan]:has-text("Tiros de 400 m")'); await settle();
assert.match(await p.locator('#rsum').innerText(), /6,4 km[\s\S]*6×/);
assert.ok(await p.locator('#rsum .rbars i').count() >= 13);
assert.match(await p.locator('#sheet .steps').innerText(), /Repetir 6×[\s\S]*400 m \/ 4:30\/km[\s\S]*Recuperação\s*200 m/);
await p.click('#sheet [data-step="1"][data-rec]'); await settle();
await p.click('#sheet [data-rmode=both]'); await settle();
assert.equal(await p.inputValue('#sheet input[name=srecDist]'), '200');
await p.fill('#sheet input[name=srecDur]', '1:30');
await p.fill('#sheet input[name=sreps]', '20');
await p.locator('#sheet input[name=sreps]').dispatchEvent('change'); await settle();
await discard('#sheet .scr-h [data-close]', false);
assert.equal(await p.inputValue('#sheet input[name=srecDur]'), '1:30');
await sheetSubmit();
assert.match(await p.locator('#sheet .steps').innerText(), /200 m \+ 1:30/);
assert.match(await p.locator('#rsum').innerText(), /difere da soma das etapas/);
assert.match(await p.locator('#rsum').innerText(), /24 de 41 etapas/);
assert.equal(await p.locator('#rsum .rbars i').count(), 24);
assert.ok(await p.locator('#rsum .rbars i.b-desaquecimento').count());
assert.equal(await p.locator('#rsum .rbars').evaluate(el => el.scrollWidth - el.clientWidth), 0);
await p.click('#rsum [data-use-block-distance]'); await settle();
assert.equal(await p.inputValue('#sheet input[name=dist]'), '14,8');
assert.equal(await p.locator('#rsum [data-use-block-distance]').count(), 0);
await p.click('#sheet [data-step="1"][data-rec]'); await settle();
assert.equal(await p.inputValue('#sheet input[name=srecDist]'), '200');
assert.equal(await p.inputValue('#sheet input[name=srecDur]'), '1:30');
await p.click('#sheet .scr-h [data-close]'); await settle();
await discard('#sheet [data-cancel]', true);
await p.click('[data-act=runplan]:has-text("Tiros de 400 m")'); await settle();
assert.match(await p.locator('#rsum').innerText(), /6,4 km[\s\S]*6×/);
await p.click('#sheet [data-addrep]'); await settle();
assert.equal(await p.locator('#sheet .scr-t').innerText(), 'Editar etapa');
await p.fill('#sheet input[name=sdist]', '800');
await p.fill('#sheet input[name=space]', '4:40');
await p.fill('#sheet input[name=sreps]', '3'); await p.locator('#sheet input[name=sreps]').dispatchEvent('change'); await settle();
await p.click('#sheet [data-rmode=time]'); await settle();
await p.fill('#sheet input[name=srecDur]', '1:30');
await shot('07-editor-etapa');
await p.click('#sheet .scr-f button[type=submit]'); await settle();
assert.equal(await p.locator('#sheet .scr-t').innerText(), 'Editar corrida');
assert.match(await p.locator('#sheet .steps').innerText(), /Repetir 3×[\s\S]*800 m \/ 4:40\/km[\s\S]*Recuperação\s*1:30/);
await p.click('#sheet [data-addstep]'); await settle();
await p.click('#sheet .scr-h [data-close]'); await settle();
assert.equal(await p.locator('#sheet .scr-t').innerText(), 'Editar corrida', 'voltar da etapa retorna ao editor');
assert.equal(await p.locator('#sheet .steprow, #sheet .sgroup').count(), 4, 'etapa cancelada não é criada');
await shot('08-editor-corrida');
await p.click('#sheet .scr-f button[type=submit]'); await settle();
await p.click('[data-act=runplan]:has-text("Tiros de 400 m")'); await settle();
assert.match(await p.locator('#sheet .steps').innerText(), /Repetir 3×/);
await p.click('#sheet [data-cancel]'); await settle();
log('editor de corrida: etapas, repetições e recuperação');

// 12d. Treinar: último peso ao lado, andamento guardado e gráfico (segunda seguinte)
await p.clock.setFixedTime(new Date('2026-12-21T18:00:00-03:00'));
await goto('dash'); await p.reload(); await p.waitForSelector('.today-h');
await goto('musculacao');
await p.click('[data-act=stab][data-k=treinar]'); await settle();
await shot('11-treinar');
await noOverflow('Treinar');
assert.ok(await p.locator('.seg').evaluate(el => el.scrollWidth - el.clientWidth) <= 0, 'as cinco abas cabem na tela');
await p.click('[data-act=trainday]'); await p.waitForSelector('#sheet .exb');
// A primeira série da ficha deixou de ser aquecimento em 12b: a comparação segue a 1ª série de trabalho.
const S = (si, f) => `#sheet .set[data-ei="0"][data-si="${si}"] [data-f=${f}]`;
assert.equal(await p.innerText(S(0, 'prev')), '42,5 kg × 10');
assert.equal(await p.inputValue(S(0, 'load')), '', 'o último peso não é gravado sozinho');
assert.equal(await p.locator(S(1, 'prev')).count(), 0, 'série sem registro anterior não inventa valor');
await p.click(S(0, 'done'));
assert.equal(await p.inputValue(S(0, 'load')), '42,5'); assert.equal(await p.inputValue(S(0, 'reps')), '10');
await p.fill(S(0, 'load'), '45'); await p.fill(S(0, 'reps'), '9');
await shot('12-treino-em-andamento');
assert.equal(await p.evaluate(() => { const s = document.querySelector('#sheet .sheet-b'); return s.scrollWidth - s.clientWidth; }), 0);
await p.reload(); await p.waitForSelector('[data-act=trainresume]');
await p.click('[data-act=trainresume]'); await p.waitForSelector('#sheet .exb');
assert.equal(await p.inputValue(S(0, 'load')), '45', 'andamento sobrevive a recarregar o app');
await p.click('#sheet [data-cancel]'); await settle();
await p.click('[data-act=trainresume]'); await p.waitForSelector('#sheet .exb');
// Falha ao gravar: a sessão continua aberta e o andamento, guardado
await p.evaluate(() => { window._tx = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = () => { throw new Error('conexão simulada fechada'); }; });
await sheetSubmit();
assert.match(await p.locator('#sheet .form-err').innerText(), /conexão simulada/);
await p.evaluate(() => { IDBDatabase.prototype.transaction = window._tx; });
assert.equal(await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('hybrid_treinos_em_andamento'))).length), 1);
await sheetSubmit();
assert.equal(await p.evaluate(() => localStorage.getItem('hybrid_treinos_em_andamento')), null);
assert.equal(await p.locator('[data-act=trainresume]').count(), 0);
await p.click('#toast [data-t=a]'); await settle();
assert.deepEqual(await p.$$eval('#main svg.chart .hit', els => els.map(e => e.dataset.tip).filter(t => /kg/.test(t))), ['14/12: 42,5 kg × 10', '21/12: 45 kg × 9']);
await shot('13-grafico');
// Sessão extra a partir de uma ficha e descarte do andamento
await p.click('[data-act=stab][data-k=treinar]'); await settle();
await p.click('[data-act=newstr]'); await settle();
await p.fill('#sheet input[name=name]', 'Treino livre');
await p.click('#sheet [data-cancel]'); await settle();
await p.click('[data-act=traindrop]'); await settle(); await sheetSubmit();
assert.equal(await p.locator('[data-act=trainresume]').count(), 0);
await p.clock.setFixedTime(new Date('2026-12-15T07:00:00-03:00'));
await p.reload(); await settle();
log('treinar: último peso por série, andamento guardado, falha ao gravar sem perda e gráfico');

// 13. Alimentação: banco TACO
await goto('alimentacao');
await p.click('[data-act=ftab][data-k=banco]'); await p.waitForSelector('#foodq');
await p.fill('#foodq', 'merluza assado'); await settle();
await p.click('[data-act=food]:has-text("Merluza, filé, assado")');
assert.match(await p.locator('#sheet').innerText(), /Fibra alimentar \(g\)\s*NA \(não aplicável\)/);
await p.click('#sheet .sheet-h [data-close]'); await settle();
await noOverflow('Alimentação');
log('banco TACO com status de nutrientes preservados');

// 13b. Alimentação: dia com total planejado, aderência e editor de refeição
await p.click('[data-act=ftab][data-k=refeicoes]'); await settle();
assert.match(await p.locator('#main').innerText(), /Hoje, 15 dez\.[\s\S]*Total planejado[\s\S]*kcal[\s\S]*Aderência às refeições\s*0 de 1[\s\S]*Almoço[\s\S]*Pendente/);
await shot('09-alimentacao');
await p.click('.mrow:has-text("Almoço")'); await p.waitForSelector('#sheet .frow2'); await settle();
const kcal0 = await p.locator('#msum .big').innerText();
await p.fill('#sheet input[name=name]', 'Rascunho da refeição');
await discard('#sheet [data-cancel]', false);
assert.equal(await p.inputValue('#sheet input[name=name]'), 'Rascunho da refeição');
await discard('#sheet [data-cancel]', true);
await p.click('.mrow:has-text("Almoço")'); await p.waitForSelector('#sheet .frow2'); await settle();
assert.equal(await p.inputValue('#sheet input[name=name]'), 'Almoço');
await p.fill('#sheet .frow2 [data-k=g] >> nth=0', '300'); await settle();
assert.notEqual(await p.locator('#msum .big').innerText(), kcal0, 'resumo recalcula ao mudar a quantidade');
assert.match(await p.locator('#sheet').innerText(), /Editar o plano não registra consumo automaticamente/);
await shot('10-editor-refeicao');
await p.click('#sheet .scr-f button[type=submit]'); await settle();
assert.ok(!await p.evaluate(() => { const v = document.querySelector('#main'); return /Feita/.test(v.innerText); }), 'editar o plano não marca a refeição como feita');
await p.click('[data-act=mday][data-d="2026-12-14"]'); await settle();
assert.match(await p.locator('#main').innerText(), /Ontem, 14 dez\.[\s\S]*332 kcal[\s\S]*1 de 1[\s\S]*Feita/);
await p.click('.mrow:has-text("Almoço")'); await settle();
assert.equal(await p.locator('#sheet .sheet.screen').count(), 0);
assert.match(await p.locator('#sheet .food-r').first().innerText(), /150 g/);
assert.equal(await p.locator('#sheet button[type=submit]').count(), 0);
assert.equal(await p.locator('#sheet #edit-meal-plan').count(), 0);
await p.click('#sheet .sheet-h [data-close]'); await settle();
await noOverflow('Alimentação · dia');
log('alimentação: total planejado, aderência, editor e consulta histórica somente leitura');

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
