import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePlan, defaultPlan, generateItems, dayView, dayStats, planFor, withNewVersion, effectiveFrom, reapplyPlan, rangeStats, isTracked, fromLegacy, materialize, pendingThisWeek, normalizeSet, weekSummary, exerciseHistory, previousSets, isRealSet } from '../js/model.js';
import { blockDistanceM, plannedDistM, runSequence, recoveryMode, parseRecovery, trackDraft } from '../js/editors.js';
import { shortFood } from '../js/catalog.js';
import { mealAction } from '../js/views/food.js';
import { timeMask, parseDuration, parsePace, weekStart, addDays, weekday, isValidDate, fmtDuration } from '../js/util.js';

const MON = '2026-12-14'; // segunda-feira
const mkState = plan => ({ settings: {}, meta: { startDate: MON }, versions: [{ from: MON, plan: normalizePlan(plan) }], days: {}, runs: [], strength: [] });
const basePlan = () => { const p = defaultPlan(); p.strength = [{ id: 's1', name: 'Peito e tríceps', groups: ['Peito', 'Tríceps'], days: [1, 4] }]; p.runs = [{ id: 'r1', type: 'Intervalado', km: 5, days: [1, 3] }]; p.habits = [{ id: 'h1', name: 'Mobilidade', days: [0, 1, 2, 3, 4, 5, 6] }]; return p; };

test('datas', () => {
  assert.equal(weekday(MON), 1);
  assert.equal(weekStart('2026-12-20'), MON);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.ok(isValidDate('2026-02-28') && !isValidDate('2026-02-30'));
  assert.equal(parseDuration('45'), 2700); assert.equal(parseDuration('25:30'), 1530); assert.equal(parseDuration('1:02:03'), 3723);
  assert.ok(Number.isNaN(parseDuration('5:75'))); assert.equal(parseDuration(''), null);
  assert.equal(parsePace('5:30'), 330); assert.equal(fmtDuration(3723), '1:02:03');
});

test('rotina gerada por dia da semana', () => {
  const s = mkState(basePlan());
  const mon = dayView(s, MON).items.map(i => i.kind + ':' + i.title);
  // ordem obrigatória: alimentação, musculação, corrida, hábitos
  assert.equal(mon.filter(x => x.startsWith('meal')).length, 5);
  assert.deepEqual(mon.slice(5), ['strength:Peito e tríceps', 'run:Intervalado (tiros)', 'habit:Mobilidade']);
  const tue = dayView(s, addDays(MON, 1)).items;
  assert.equal(tue.filter(i => i.kind === 'strength' || i.kind === 'run').length, 0);
  assert.equal(dayView(s, MON).waterGoal, 3500);
});

test('refeição desativada e dias específicos', () => {
  const p = basePlan(); p.meals[2].active = false; p.meals[3].days = [1];
  const s = mkState(p);
  assert.equal(generateItems(normalizePlan(p), MON).filter(i => i.kind === 'meal').length, 4);
  assert.equal(generateItems(normalizePlan(p), addDays(MON, 1)).filter(i => i.kind === 'meal').length, 3);
  assert.ok(s);
});

test('progresso inclui hidratação proporcional', () => {
  const s = mkState(basePlan());
  const rec = materialize(s, MON);
  rec.items.forEach(i => { rec.done[i.id] = 1; });
  rec.water = 1750;
  const st = dayStats(rec);
  assert.equal(st.total, rec.items.length + 1);
  assert.equal(st.progress, (rec.items.length + 0.5) / (rec.items.length + 1));
  assert.equal(st.meals.done, 5);
});

test('alterar rotina padrão não altera histórico nem dia iniciado', () => {
  const s = mkState(basePlan());
  // segunda iniciada
  const rec = materialize(s, MON); rec.done[rec.items[0].id] = 1; s.days[MON] = rec;
  const before = JSON.stringify(dayView(s, MON).items);
  const p2 = JSON.parse(JSON.stringify(s.versions[0].plan)); p2.runs[0].km = 8; p2.meals[0].time = '06:30';
  const from = effectiveFrom(s, MON);
  assert.equal(from, addDays(MON, 1));
  s.versions = withNewVersion(s.versions, from, p2);
  assert.equal(JSON.stringify(dayView(s, MON).items), before, 'dia iniciado preservado');
  // quarta (futura) já reflete a mudança
  assert.equal(dayView(s, addDays(MON, 2)).items.find(i => i.kind === 'run').km, 8);
  // um dia passado sem registro continua usando a versão vigente na data
  const s2 = mkState(basePlan());
  s2.versions = withNewVersion(s2.versions, addDays(MON, 7), p2);
  assert.equal(dayView(s2, addDays(MON, 2)).items.find(i => i.kind === 'run').km, 5);
  assert.equal(planFor(s2, addDays(MON, 9)).runs[0].km, 8);
});

test('reaplicar rotina preserva marcações compatíveis', () => {
  const s = mkState(basePlan());
  const rec = materialize(s, MON); const meal = rec.items.find(i => i.kind === 'meal'); rec.done[meal.id] = 1; rec.done.r1 = 1;
  const p2 = JSON.parse(JSON.stringify(s.versions[0].plan)); p2.runs = [];
  const n = reapplyPlan(rec, p2);
  assert.ok(n.done[meal.id]); assert.ok(!n.done.r1);
});

test('estatísticas ignoram dias antes do início e futuros', () => {
  const s = mkState(basePlan());
  assert.ok(!isTracked(s, addDays(MON, -1), MON));
  assert.ok(!isTracked(s, addDays(MON, 1), MON));
  const rec = materialize(s, MON); rec.items.filter(i => i.kind === 'meal').slice(0, 4).forEach(i => { rec.done[i.id] = 1; }); s.days[MON] = rec;
  const r = rangeStats(s, addDays(MON, -3), addDays(MON, 3), MON);
  assert.equal(r.days, 1); assert.equal(r.meals.planned, 5); assert.equal(r.meals.done, 4);
});

test('dia sem nada planejado não conta', () => {
  const p = basePlan(); p.meals = []; p.strength = []; p.runs = []; p.habits = []; p.waterGoal = 0;
  const s = mkState(p);
  assert.equal(dayStats(dayView(s, MON)).progress, null);
  assert.equal(rangeStats(s, MON, MON, MON).consistency, null);
});

test('importação do app anterior', () => {
  const r = fromLegacy({ runs: [{ id: 'a', date: MON, km: 5, sec: 1500, type: 'Longão' }], log: [{ id: 'b', date: MON, split: 'A', items: [{ name: 'Supino' }] }] });
  assert.equal(r.runs[0].km, 5); assert.equal(r.runs[0].title, 'Longão');
  assert.equal(r.strength[0].exercises, 'Supino');
});

/* Regressões dos editores: cálculos, recuperação, consultas históricas e rascunhos. */
test('distância: total manual divergente é identificado; só soma etapas com distância completa', () => {
  const blocks = [
    { type: 'aquecimento', reps: 1, distM: 2000 },
    { type: 'trabalho', reps: 6, distM: 400, rec: { distM: 200, durSec: 90 } },
    { type: 'desaquecimento', reps: 1, distM: 1000 },
  ];
  assert.equal(blockDistanceM(blocks), 6400); // 5 recuperações, não 6
  assert.deepEqual(plannedDistM({ km: 6.4 }, blocks), { m: 6400, from: '', mismatch: false, sum: 6400 });
  blocks[1].reps = 7;
  assert.deepEqual(plannedDistM({ km: 6.4 }, blocks), { m: 6400, from: '', mismatch: true, sum: 7000 });
  assert.deepEqual(plannedDistM({ km: null }, blocks), { m: 7000, from: 'pela soma das etapas', mismatch: false, sum: 7000 });
  blocks[1].rec = { distM: null, durSec: 90 };
  assert.equal(blockDistanceM(blocks), null);
  assert.equal(plannedDistM({ km: 6.4 }, blocks).mismatch, false);
  assert.equal(plannedDistM({ km: null }, blocks), null);
  blocks[1].reps = 1;
  assert.equal(blockDistanceM(blocks), 3400); // nenhuma recuperação entre uma única repetição
  assert.equal(blockDistanceM([{ reps: 1, durSec: 120 }]), null);
  assert.equal(blockDistanceM([]), null);
});

test('recuperação: ambos os valores são mantidos e validados independentemente', () => {
  assert.equal(recoveryMode({ distM: 200, durSec: 90 }), 'both');
  assert.equal(recoveryMode({ distM: 200, durSec: null }), 'dist');
  assert.equal(recoveryMode({ distM: null, durSec: 90 }), 'time');
  assert.equal(recoveryMode(null), 'none');
  const d = { rmode: 'both', recDist: '200', recDur: '1:30' };
  assert.deepEqual(parseRecovery(d, 6), { distM: 200, durSec: 90 });
  assert.deepEqual(parseRecovery({ ...d, rmode: 'dist' }, 4), { distM: 200, durSec: null });
  assert.deepEqual(parseRecovery({ ...d, rmode: 'time' }, 4), { distM: null, durSec: 90 });
  assert.equal(parseRecovery(d, 1), null);
  assert.equal(parseRecovery({ ...d, rmode: 'none' }, 6), null);
  assert.match(parseRecovery({ ...d, recDist: '200.5' }, 6), /metros/);
  assert.match(parseRecovery({ ...d, recDur: '1:90' }, 6), /tempo/);
  assert.match(parseRecovery({ ...d, recDist: '1000001' }, 6), /metros/);
  assert.match(parseRecovery({ ...d, recDur: '24:00:01' }, 6), /tempo/);
});

test('refeição: consulta passada não abre o editor mesmo com o mesmo ID vigente', () => {
  assert.equal(mealAction('2026-12-14', '2026-12-15', true), 'mealday');
  assert.equal(mealAction('2026-12-14', '2026-12-15', false), 'mealday');
  assert.equal(mealAction('2026-12-15', '2026-12-15', true), 'meal');
  assert.equal(mealAction('2026-12-16', '2026-12-15', true), 'meal');
  assert.equal(mealAction('2026-12-15', '2026-12-15', false), 'mealday');
});

test('rascunho: detecta valores inválidos, mudanças de estrutura e reversão ao original', () => {
  const draft = { name: '', amount: null, blocks: [] };
  const read = f => { draft.name = f.name; draft.amount = f.amount; };
  const guard = trackDraft(read, () => draft);
  const unchanged = { name: '', amount: null };
  guard.start(unchanged);
  assert.equal(guard.changed(unchanged), false);
  assert.equal(guard.changed({ ...unchanged, amount: NaN }), true);
  assert.equal(guard.changed({ ...unchanged, name: 'Alterado' }), true);
  assert.equal(guard.changed(unchanged), false);
  draft.blocks.push({ id: 'b1' });
  assert.equal(guard.changed(unchanged), true);
  draft.blocks.pop();
  assert.equal(guard.changed(unchanged), false);
});

test('gráfico: mostra sequência exata e compacta extremos sem inventar última recuperação', () => {
  const seq = reps => runSequence([{ type: 'aquecimento', reps: 1 }, { type: 'trabalho', reps, rec: {} }, { type: 'desaquecimento', reps: 1 }]);
  assert.deepEqual(seq(2), { total: 5, seq: ['aquecimento', 'trabalho', 'rec', 'trabalho', 'desaquecimento'] });
  assert.equal(seq(11).seq.length, 23); // abaixo do limite
  assert.equal(runSequence([{ type: 'trabalho', reps: 24 }]).seq.length, 24);
  const large = seq(1000);
  assert.equal(large.total, 2001);
  assert.equal(large.seq.length, 25);
  assert.equal(large.seq[12], null);
  assert.deepEqual(large.seq.slice(-3), ['rec', 'trabalho', 'desaquecimento']);
  assert.equal(large.seq[0], 'aquecimento');
  assert.deepEqual(runSequence([]), { total: 0, seq: [] });
});

test('tempo digitado só com números (teclado do iPhone)', () => {
  assert.deepEqual(['', '4', '45', '530', '2830', '10530'].map(x => timeMask(x)), ['', '4', '45', '5:30', '28:30', '1:05:30']);
  assert.equal(timeMask('28:30'), '28:30'); assert.equal(timeMask('0:45'), '0:45'); assert.equal(timeMask('61234', 4), '61:23');
  assert.equal(parseDuration(timeMask('2830')), 1710);
});

test('treino pendente na semana: atraso primeiro, sem concluídos nem dias antes do início', () => {
  const plan = normalizePlan({ strength: [{ id: 'a', name: 'A', days: [1, 3, 5] }] });
  const s = { versions: [{ from: '2026-12-01', plan }], days: {}, strength: [], layers: [], meta: { startDate: '2026-12-01' } };
  assert.equal(pendingThisWeek(s, 'a', '2026-12-22'), '2026-12-21');
  s.days['2026-12-21'] = { ...dayView(s, '2026-12-21'), done: { a: 1 } };
  assert.equal(pendingThisWeek(s, 'a', '2026-12-22'), '2026-12-23');
  assert.equal(pendingThisWeek({ ...s, days: {}, meta: { startDate: '2026-12-22' } }, 'a', '2026-12-22'), '2026-12-23');
  assert.equal(pendingThisWeek(s, 'x', '2026-12-22'), null);
});

test('nome curto dos alimentos: só reorganiza o nome da TACO', () => {
  for (const [full, short] of Object.entries({
    'Frango, peito, sem pele, grelhado': 'Peito de frango', 'Pão, trigo, forma, integral': 'Pão integral', 'Ovo, de galinha, inteiro, cozido/10minutos': 'Ovo',
    'Leite, de vaca, desnatado, pó': 'Leite desnatado', 'Carne, bovina, patinho, sem gordura, grelhado': 'Patinho', 'Batata, doce, cozida': 'Batata doce',
    'Queijo, requeijão, cremoso': 'Requeijão', 'Laranja, pêra, suco': 'Suco de laranja', 'Coco, água de': 'Água de coco', 'Café, infusão 10%': 'Café', 'Whey protein': 'Whey protein', '': '',
  })) assert.equal(shortFood(full), short);
});

test('tempo da série: opcional, e séries antigas continuam idênticas', () => {
  assert.ok(!('sec' in normalizeSet({ reps: 10 })), 'sem tempo, o campo não aparece');
  assert.equal(normalizeSet({ sec: 45 }).sec, 45);
  assert.ok(!('sec' in normalizeSet({ sec: 0 }))); assert.ok(!('sec' in normalizeSet({ sec: 9999 })));
  assert.ok(isRealSet({ done: true, sec: 30 })); assert.ok(!isRealSet({ done: false, sec: 30 })); assert.ok(!isRealSet({ done: true, reps: null, load: null }));
  const plank = (date, sec) => ({ date, log: [{ ex: 'HYB-EX-293', name: 'Prancha', sets: [{ type: 'normal', done: true, load: null, reps: null, sec }] }] });
  const s = { strength: [plank(MON, 30), plank(addDays(MON, 7), 45)] };
  assert.deepEqual(exerciseHistory(s, 'HYB-EX-293').map(x => x.maxSec), [30, 45]);
  assert.deepEqual(previousSets(s, 'HYB-EX-293', addDays(MON, 7)).work, [{ load: null, reps: null, sec: 30 }]);
});

test('resumo da semana: só dados informados, comparados com a sessão anterior', () => {
  const s = mkState(basePlan());
  const W2 = addDays(MON, 7), thu = addDays(W2, 3);
  const lift = (date, ex, load, reps, link = 'x|y') => ({ date, link, log: [{ ex, name: ex, sets: [{ type: 'warmup', done: true, load: 200, reps: 1 }, { type: 'normal', done: true, load, reps }] }] });
  s.measures = [{ date: MON, weight: 97 }, { date: W2, weight: 96 }, { date: thu, weight: 96.4 }, { date: thu, waist: 90 }];
  s.strength = [lift(MON, 'a', 40, 8), lift(MON, 'b', 40, 8), lift(MON, 'c', 40, 8), lift(MON, 'e', null, 10),
    lift(W2, 'a', 42.5, 6), lift(W2, 'b', 40, 9), lift(W2, 'c', 40, 8), lift(W2, 'd', 10, 8), lift(W2, 'e', null, 9, null)];
  s.runs = [{ date: W2, km: 5.2, link: 'x|z' }, { date: thu, km: null, link: 'x|w' }, { date: MON, km: 9, link: null }];
  const rec = materialize(s, W2); rec.done.s1 = 1; rec.done.r1 = 1; s.days[W2] = rec;
  const w = weekSummary(s, W2, thu);
  assert.deepEqual(w.training, { planned: 4, done: 2, extra: 1 });
  assert.deepEqual(w.km, { done: 5.2, planned: 10, missing: 1 });
  assert.deepEqual(w.load, { up: 2, compared: 4 }, 'mais peso ou mais repetições; exercício novo não entra');
  assert.ok(Math.abs(w.weight.mean - 96.2) < 1e-9); assert.equal(w.weight.prev, 97);
  const none = weekSummary(mkState(defaultPlan()), MON, MON);
  assert.deepEqual([none.weight.mean, none.load.compared, none.km.done], [null, 0, 0]);
});
