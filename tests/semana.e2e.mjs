/* Pranchas por tempo, contador de descanso, resumo da semana, nomes curtos e áreas de toque.
   Uso: servir a pasta em http://localhost:3000 e rodar `node tests/semana.e2e.mjs [pasta-de-screenshots]`. */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.APP_URL || 'http://localhost:3000/';
const SHOTS = process.argv[2] || '';
const log = (...a) => console.log('✓', ...a);

// Arquivo no protocolo 1.0 com prancha: a duração não existe no contrato, só repetições.
const plan = JSON.parse(readFileSync(new URL('./fixtures/plano-teste-v1.json', import.meta.url)));
const serie = id => ({ id, tipo: 'normal', repeticoes_min: 1, repeticoes_max: 1, carga_kg: null });
plan.modulos.musculacao.modelos[0].exercicios.push({ id: 'ex3', exercicio_id: 'HYB-EX-293', series: [serie('s1'), serie('s2')] });

const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 15'], locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(e.message));
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
const settle = () => p.waitForTimeout(350);
const shot = async n => { if (SHOTS) { await settle(); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const goto = async r => { await p.evaluate(h => { location.hash = h; }, r); await settle(); };
const submit = async () => { await p.click('#sheet .sheet-f button[type=submit]'); await settle(); };
const noOverflow = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1, 'sem rolagem lateral');
const S = (ei, si, f) => `#sheet .set[data-ei="${ei}"][data-si="${si}"] [data-f=${f}]`;
const strength = () => p.evaluate(() => new Promise(r => { const q = indexedDB.open('performance-dashboard'); q.onsuccess = () => { const g = q.result.transaction('strength').objectStore('strength').getAll(); g.onsuccess = () => r(g.result); }; }));
const rest = p.locator('#sheet .rest');
const openToday = async () => { await goto('musculacao'); await p.click('[data-act=stab][data-k=treinar]'); await settle(); await p.click('[data-act=trainday], [data-act=trainresume]'); await p.waitForSelector('#sheet .exb'); };

await p.clock.install({ time: new Date('2026-12-14T09:00:00-03:00') });
await p.goto(BASE);
await p.click('[data-act=obimport]');
await p.setInputFiles('#imp-file', { name: 'plano.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(plan)) });
await p.click('#imp-ok');
await p.waitForSelector('.today-h'); await settle();
log('plano 1.0 com prancha é importado como antes');

// 1. Nomes curtos na lista, nome completo no detalhe
assert.match(await p.locator('.task:has-text("Almoço") .task-m').innerText(), /^Arroz integral, Merluza$/);
await p.click('.task:has-text("Almoço") .task-b'); await settle();
assert.match(await p.locator('#sheet .foods').innerText(), /Arroz, integral, cozido[\s\S]*Merluza, filé/);
await p.click('#sheet [data-close] >> nth=-1'); await settle();
log('nomes curtos em Hoje, completos no detalhe');

// 2. Planejar sem o cartão repetido; os quatro destinos continuam acessíveis
await goto('plano');
assert.equal(await p.locator('[data-act=goto]').count(), 0);
await goto('alimentacao'); assert.ok(await p.locator('[data-act=mplan]').count());
await goto('corridas'); assert.ok(await p.locator('[data-act=runplan]').count());
await goto('perfil'); assert.ok(await p.locator('[data-act=watercfg2]').isVisible() && await p.locator('[data-act=habit]').count());
await goto('musculacao'); await p.click('[data-act=stab][data-k=fichas]'); await settle();
log('refeições, fichas, corridas, hidratação e hábitos acessíveis nas próprias abas');

// 3. Ficha: meta de tempo da prancha (o dia ainda não começou, então vale hoje)
await p.click('[data-act=ficha]:has-text("Treino A")'); await settle();
await p.click('#sheet [data-openex]:has-text("Prancha")'); await settle();
assert.match(await p.locator('#sheet .exc:not(.mini) .sgrid.head').innerText(), /tempo \(s\)/i);
assert.equal(await p.locator('#sheet .exc:not(.mini) [data-k=reps]').count(), 0);
for (const i of [0, 1]) await p.fill(`#sheet .exc:not(.mini) .sgrid[data-si="${i}"] [data-k=sec]`, '45');
await shot('ficha-prancha');
await submit();
await openToday();
assert.match(await p.locator('#sheet .exb[data-ei="2"] [data-plan]').innerText(), /2× 45 s/);
assert.match(await p.locator('#sheet .exb[data-ei="0"] [data-plan]').innerText(), /8–12 rep × 40 kg/);
log('ficha aceita meta em segundos; os outros exercícios seguem por repetições');

// 4. Descanso
assert.ok(await rest.isHidden(), 'nada aparece antes da primeira série');
await p.fill(S(0, 0, 'load'), '20');
await p.fill(S(0, 0, 'reps'), '12');
assert.ok(await rest.isHidden(), 'não começa no meio da digitação');
await p.locator(S(0, 0, 'reps')).blur();
assert.match(await rest.innerText(), /Descanso\s*1:(30|29)/);
await p.clock.runFor(30000);
assert.match(await rest.innerText(), /Descanso\s*(1:00|0:59)/);
await shot('descanso');
await p.click('#sheet [data-rest="15"]');
assert.match(await rest.innerText(), /1:1[45]/);
// Mesma série de outro exercício tem o mesmo id no arquivo: precisa contar como série nova.
await p.fill(S(1, 0, 'reps'), '10'); await p.locator(S(1, 0, 'reps')).blur();
assert.match(await rest.innerText(), /1:4[45]/, 'o ajuste vale para os próximos descansos');
// Tela bloqueada ou app recarregado: vale a hora de término
await p.clock.runFor(20000);
await p.reload(); await openToday();
assert.match(await rest.innerText(), /1:(2\d|1\d)/, 'continua certo depois de recarregar');
await p.clock.runFor(100000);
assert.match(await rest.innerText(), /Descanso concluído/);
await p.clock.runFor(61000);
assert.ok(await rest.isHidden(), 'some sozinho');
await p.click(S(0, 1, 'done')); assert.ok(await rest.isVisible());
await p.click(S(0, 1, 'done')); assert.ok(await rest.isHidden(), 'desmarcar a série encerra o descanso');
await p.click(S(0, 1, 'done')); await p.click('#sheet [data-rest=x]'); assert.ok(await rest.isHidden());
log('descanso: começa na série concluída, ajusta, sobrevive a recarregar, avisa e some');

// 5. Prancha registrada em segundos
assert.equal(await p.locator(S(2, 0, 'reps')).count(), 0);
await p.fill(S(0, 2, 'load'), '40'); await p.fill(S(0, 2, 'reps'), '8');
await p.fill(S(2, 0, 'sec'), '4,5'); await submit();
assert.match(await p.locator('#sheet .form-err').innerText(), /segundos inteiros/);
await p.fill(S(2, 0, 'sec'), '40'); await p.fill(S(2, 1, 'sec'), '35'); await p.locator(S(2, 1, 'sec')).blur();
assert.ok(await rest.isHidden(), 'sem descanso depois da última série');
await shot('prancha');
await submit();
let recs = await strength();
assert.deepEqual(recs[0].log[2].sets.map(s => [s.sec, s.reps, s.pSec]), [[40, null, 45], [35, null, 45]]);
assert.ok(!('sec' in recs[0].log[0].sets[0]), 'exercícios comuns não ganham campo novo');
log('prancha gravada em segundos, sem virar repetição');

// 6. Semana seguinte: último tempo, evolução e resumo
await p.clock.setFixedTime(new Date('2026-12-21T09:00:00-03:00'));
await p.reload(); await settle();
await openToday();
assert.equal(await p.innerText(S(2, 0, 'prev')), '40 s');
await p.click(S(2, 0, 'prev')); assert.equal(await p.inputValue(S(2, 0, 'sec')), '40');
await p.fill(S(2, 0, 'sec'), '50');
await p.fill(S(0, 2, 'load'), '40'); await p.fill(S(0, 2, 'reps'), '8');
await submit();
await p.click('[data-act=stab][data-k=evolucao]'); await settle();
await p.selectOption('.exsel', 'HYB-EX-293'); await settle();
assert.deepEqual(await p.$$eval('#main svg.chart .hit', els => els.map(e => e.dataset.tip).filter(t => / s$/.test(t))), ['14/12: 40 s', '21/12: 50 s']);
await goto('perfil');
for (const [d, w] of [['2026-12-15', '97'], ['2026-12-21', '96,4']]) { await p.click('[data-act=editmeasure][data-id=""]'); await p.fill('#sheet input[name=date]', d); await p.fill('#sheet input[name=weight]', w); await submit(); }
await goto('corridas'); await p.click('[data-act=rtab][data-k=historico]'); await settle();
await p.click('[data-act=newrun]'); await p.fill('#sheet input[name=km]', '5,2'); await submit();
await goto('dash');
const wk = await p.locator('.wgrid .wk').innerText();
assert.match(wk, /Treinos\s*1 de 3\s*\+1 extra/);
assert.match(wk, /Corrida\s*5,2 de 6,4 km/);
assert.match(wk, /Cargas\s*1 de 2\s*exercícios evoluíram/);
assert.match(wk, /Peso médio\s*96,4 kg\s*−0,6 kg na semana/);
await p.locator('.wgrid').scrollIntoViewIfNeeded(); await shot('semana');
await noOverflow();
await p.click('.today-h [data-act=shift][data-n="1"]'); await settle();
assert.ok(await p.locator('.wgrid .wk').count());
await p.evaluate(() => { for (let i = 0; i < 7; i++) document.querySelector('.today-h [data-act=shift][data-n="1"]').click(); }); await settle();
assert.equal(await p.locator('.wgrid .wk').count(), 0, 'semana futura não tem números');
log('último tempo, gráfico em segundos e resumo da semana');

// 7. Áreas de toque: todo botão pequeno responde a 40 px ou mais de altura, sem roubar o toque do vizinho
const small = async where => {
  const bad = await p.evaluate(() => {
    const root = document.querySelector('#sheet.on') || document.querySelector('#main');
    return [...root.querySelectorAll('.icon-btn, .check, .btn.sm, .linkbtn, .tlink, .kebab')].filter(e => e.offsetParent && !e.disabled).flatMap(e => {
      e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, hit = (a, c) => { const t = document.elementFromPoint(a, c); return t && (t === e || e.contains(t)); };
      const out = [];
      if (!hit(x, y - 19.5) || !hit(x, y + 19.5)) out.push(`baixo: ${e.className}`);
      if (!hit(r.left + 1, y) || !hit(r.right - 1, y)) out.push(`coberto pelo vizinho: ${e.className}`);
      return out;
    });
  });
  assert.deepEqual([...new Set(bad)], [], where);
};
await p.evaluate(() => { for (let i = 0; i < 8; i++) document.querySelector('.today-h [data-act=shift][data-n="-1"]').click(); }); await settle();
await small('Hoje');
for (const r of ['plano', 'musculacao', 'corridas', 'alimentacao', 'perfil']) { await goto(r); await small(r); await noOverflow(); }
await openToday(); await small('sessão');
await p.click('#sheet [data-cancel]'); await settle();
await p.click('[data-act=stab][data-k=fichas]'); await settle(); await p.click('[data-act=ficha]:has-text("Treino A")'); await settle(); await small('ficha');
log('botões pequenos com área de toque ampliada, sem sobreposição');

assert.deepEqual(errs, [], 'erros no console: ' + errs.join('\n'));
log('sem erros no console');
await b.close();
