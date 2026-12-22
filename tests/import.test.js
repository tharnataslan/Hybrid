/* Importador (protocolo v1.0) e camadas de planejamento — regras puras. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeImport, validateSchema, hashOf } from '../js/importer.js';
import { setCatalogs, exercisesReady, tacoReady, nutrientTotals, findFood, searchExercises, searchFoods } from '../js/catalog.js';
import { normalizePlan, defaultPlan, dayView, plannedFor, categoryCell, materialize, exerciseHistory, personalRecords, previousSets, previousFor, exKey, realSetsIn, loggedExercises, withLayerTemplates, layerTemplates } from '../js/model.js';

const J = p => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const schema = J('../data/import-schema-v1.json');
setCatalogs({ ex: J('../data/exercicios.json'), taco: J('../data/taco4.json') });
const fixture = () => J('./fixtures/plano-teste-v1.json');
const MON = '2026-12-14';
const mkState = (extra = {}) => { const p = defaultPlan(); p.strength = [{ id: 'base-s', name: 'Base', days: [1, 3, 5] }]; return { settings: {}, meta: { startDate: MON }, versions: [{ from: MON, plan: normalizePlan(p) }], days: {}, runs: [], strength: [], layers: [], customExercises: [], ...extra }; };
const ctx = (state, today = MON) => ({ schema, exercises: exercisesReady().byId, customExercises: state.customExercises, taco: tacoReady().byId, state, today });

test('catálogos oficiais: 125 exercícios e 597 alimentos', () => {
  assert.equal(exercisesReady().list.length, 125);
  assert.equal(tacoReady().list.length, 597);
  assert.equal(searchExercises('supino reto', [])[0].id, 'HYB-EX-001');
  assert.ok(searchFoods('arroz integral cozido').some(a => a.id === 'TACO4-001'));
});

test('totais nutricionais não tratam indisponível como zero', () => {
  const r = nutrientTotals([{ food: 'TACO4-001', g: 200 }]);
  assert.equal(r.totals.energia_kcal.value, 248);
  assert.equal(r.totals.energia_kcal.partial, false);
  const fish = findFood('TACO4-301'); assert.equal(fish.nutrientes_por_100g.fibra_g, null);
  const r2 = nutrientTotals([{ food: 'TACO4-001', g: 100 }, { food: 'TACO4-301', g: 100 }]);
  assert.equal(r2.totals.fibra_g.partial, true);
  assert.equal(r2.totals.fibra_g.value, 2.7);
});

test('exemplo oficial passa no esquema, mas é recusado pelos IDs fictícios', () => {
  const ex = J('../docs/HYBRID_IMPORT_EXEMPLO_V1.json');
  assert.deepEqual(validateSchema(schema, ex), []);
  const r = analyzeImport(ex, ctx(mkState(), '2026-12-31'));
  assert.ok(r.errors.some(e => /catálogo "DEMONSTRACAO"/.test(e.msg)));
  assert.ok(r.errors.some(e => e.where.includes('treino_a > ex_a') && /exercício inexistente/.test(e.msg)));
});

test('erros estruturais e semânticos são específicos e bloqueiam', () => {
  const d = fixture(); d.versao = '2.0';
  assert.match(analyzeImport(d, ctx(mkState())).errors[0].msg, /versão "2.0" não suportada/);
  const d2 = fixture(); d2.modulos.corrida.modelos[0].blocos[0].distancia_m = null;
  assert.ok(analyzeImport(d2, ctx(mkState())).errors.some(e => e.where === 'corrida > tiros > bloco b1' && /distância ou duração/.test(e.msg)));
  const d3 = fixture(); d3.modulos.musculacao.semana.ter = ['inexistente'];
  assert.ok(analyzeImport(d3, ctx(mkState())).errors.some(e => /referência inexistente "inexistente"/.test(e.msg)));
  const d4 = fixture(); d4.modulos.musculacao.modelos[0].exercicios[0].series[1].repeticoes_min = 15;
  assert.ok(analyzeImport(d4, ctx(mkState())).errors.some(e => /mínimas maiores/.test(e.msg)));
  const d5 = fixture(); d5.extra = 1;
  assert.ok(analyzeImport(d5, ctx(mkState())).errors.some(e => /propriedade não suportada/.test(e.msg)));
  const d6 = fixture(); d6.periodo.fim = '2027-01-31';
  assert.ok(analyzeImport(d6, ctx(mkState())).errors.some(e => /limite aplicado é 31 dias/.test(e.msg)));
  const d7 = fixture(); d7.modulos.alimentacao.modelos[0].alimentos[0].alimento_id = 'TACO4-999';
  assert.ok(analyzeImport(d7, ctx(mkState())).errors.some(e => /alimento inexistente/.test(e.msg)));
  const d8 = fixture(); d8.modulos.corrida.modelos[0].distancia_m = 5000;
  const r8 = analyzeImport(d8, ctx(mkState()));
  assert.equal(r8.errors.length, 0); assert.ok(r8.warnings.some(w => /difere da soma dos blocos \(6400 m\)/.test(w.msg)));
});

test('aplicação: calendário híbrido, exceções e módulos ausentes preservados', () => {
  const s = mkState();
  const r = analyzeImport(fixture(), ctx(s));
  assert.equal(r.errors.length, 0);
  assert.equal(r.preview.from, MON);
  s.layers.push(r.layer);
  const mon = dayView(s, MON);
  assert.deepEqual(mon.items.filter(i => i.kind === 'strength').map(i => i.title), ['Treino A']); // substitui a ficha base
  assert.equal(mon.items.filter(i => i.kind === 'meal').length, 1);
  assert.equal(mon.waterGoal, 3000);
  const ex = mon.items.find(i => i.kind === 'strength').exercises[0];
  assert.equal(ex.name, 'Supino reto com barra'); assert.equal(ex.sets[1].reps, 8); assert.equal(ex.sets[1].repsMax, 12); assert.equal(ex.sets[0].type, 'warmup');
  assert.equal(dayView(s, '2026-12-17').items.filter(i => i.kind === 'strength').length, 0); // exceção vazia
  assert.equal(dayView(s, '2026-12-15').items.find(i => i.kind === 'run').km, 6.4);
  assert.equal(dayView(s, '2026-12-28').items.find(i => i.kind === 'strength').title, 'Base'); // fora do período
  // hábitos ausentes no arquivo: continuam vindo da rotina base (nenhum)
  assert.equal(mon.items.filter(i => i.kind === 'habit').length, 0);
});

test('reimportar não duplica; mesma revisão diferente = conflito; revisão antiga recusada', () => {
  const s = mkState();
  const r = analyzeImport(fixture(), ctx(s)); s.layers.push(r.layer);
  const again = analyzeImport(fixture(), ctx(s));
  assert.equal(again.duplicate, true); assert.equal(again.errors.length, 0);
  const changed = fixture(); changed.nome = 'Outro';
  assert.ok(analyzeImport(changed, ctx(s)).errors.some(e => /já foi importada com conteúdo diferente/.test(e.msg)));
  const r2 = fixture(); r2.revisao = 3; r2.nome = 'Rev 3';
  const a2 = analyzeImport(r2, ctx(s)); assert.equal(a2.errors.length, 0); s.layers.push({ ...a2.layer, createdAt: a2.layer.createdAt + 1 });
  const old = fixture(); old.revisao = 2;
  assert.ok(analyzeImport(old, ctx(s)).errors.some(e => /anterior à revisão 3/.test(e.msg)));
  assert.equal(hashOf({ a: 1, b: [1, 2] }), hashOf({ b: [1, 2], a: 1 }));
});

test('passado e dia já iniciado são preservados', () => {
  const s = mkState();
  const rec = materialize(s, '2026-12-16'); rec.done[rec.items[0].id] = 1; s.days['2026-12-16'] = rec;
  const r = analyzeImport(fixture(), ctx(s, '2026-12-16'));
  assert.equal(r.preview.from, '2026-12-17');
  assert.ok(r.warnings.some(w => /datas passadas/.test(w.msg)));
  assert.ok(r.warnings.some(w => /hoje já foi iniciado/.test(w.msg)));
  s.layers.push(r.layer);
  assert.equal(dayView(s, MON).items.find(i => i.kind === 'strength').title, 'Base'); // passado intocado
  assert.deepEqual(dayView(s, '2026-12-16').items, rec.items);
});

test('dia ajustado manualmente aparece como conflito e é mantido', () => {
  const s = mkState();
  const rec = materialize(s, '2026-12-20'); rec.custom = true; s.days['2026-12-20'] = rec;
  const r = analyzeImport(fixture(), ctx(s));
  assert.equal(r.conflicts.length, 1);
  s.layers.push(r.layer);
  assert.equal(dayView(s, '2026-12-20').custom, true);
});

test('importar só corrida não altera os outros módulos', () => {
  const s = mkState();
  const d = fixture(); delete d.modulos.musculacao; delete d.modulos.alimentacao; delete d.modulos.hidratacao;
  const r = analyzeImport(d, ctx(s)); s.layers.push(r.layer);
  const before = plannedFor({ ...s, layers: [] }, MON), after = plannedFor(s, MON);
  assert.deepEqual(after.items.filter(i => i.kind !== 'run'), before.items.filter(i => i.kind !== 'run'));
  assert.equal(after.waterGoal, before.waterGoal);
  assert.deepEqual(r.preview.absent.sort(), ['alimentacao', 'habitos', 'hidratacao', 'musculacao']);
});

test('edição de template da camada preserva ordem e exceções', () => {
  const s = mkState(); const r = analyzeImport(fixture(), ctx(s));
  const m = r.layer.modules.strength;
  const items = layerTemplates(m); items[0].days = [1, 2];
  const n = withLayerTemplates(m, items);
  assert.deepEqual(n.week[2], [items[0].id]); assert.deepEqual(n.week[4], []);
  assert.deepEqual(n.exceptions['2026-12-17'], []);
});

test('grade semanal distingue futuro, sem plano, sem registro e não realizado', () => {
  const s = mkState();
  assert.equal(categoryCell(s, '2026-12-16', 'run', MON).status, 'none');
  assert.equal(categoryCell(s, '2026-12-16', 'meal', MON).status, 'future');
  assert.equal(categoryCell(s, '2026-12-13', 'meal', MON).status, 'norecord');
  const c = categoryCell(s, MON, 'meal', MON); assert.equal(c.status, 'ok'); assert.equal(c.ratio, 0);
});

test('evolução usa somente séries informadas; aquecimento separado', () => {
  const log = sets => [{ id: 'e', ex: 'HYB-EX-001', name: 'Supino', muscle: 'Peitorais', sets }];
  const s = mkState({ strength: [
    { id: 'a', date: '2026-12-01', log: log([{ type: 'warmup', reps: 12, load: 60, done: true }, { type: 'normal', reps: 10, load: 40, done: true }, { type: 'normal', reps: null, load: null, done: false, pReps: 8, pLoad: 50 }]) },
    { id: 'b', date: '2026-12-08', log: log([{ type: 'normal', reps: 8, load: 45, done: true }]) },
    { id: 'c', date: '2026-12-09', log: null },
  ] });
  const h = exerciseHistory(s, 'HYB-EX-001');
  assert.deepEqual(h.map(x => x.maxLoad), [40, 45]);
  assert.equal(personalRecords(s)[0].load, 45);
  assert.equal(previousSets(s, exKey({ ex: 'HYB-EX-001' }), '2026-12-08').date, '2026-12-01');
});

test('último peso: compara série com série, separa aquecimento e ignora o que não foi informado', () => {
  const st = (type, load, reps, done = true) => ({ type, load, reps, done });
  const rec = (date, sets) => ({ id: date, date, log: [{ ex: 'HYB-EX-001', name: 'Supino', sets }] });
  const s = { strength: [
    rec('2026-12-01', [st('warmup', 20, 12), st('normal', 40, 10), st('normal', null, null), st('failure', 45, 6)]),
    rec('2026-12-08', [st('normal', 50, 8, false)]), // digitada, mas não feita: não é a última execução
    rec('2026-12-15', [st('normal', 60, 5)]),
  ] };
  const key = exKey({ ex: 'HYB-EX-001' });
  const prev = previousSets(s, key, '2026-12-15');
  assert.equal(prev.date, '2026-12-01');
  const now = [{ type: 'warmup' }, { type: 'warmup' }, { type: 'normal' }, { type: 'normal' }, { type: 'normal' }, { type: 'normal' }];
  assert.deepEqual(now.map((_, i) => previousFor(prev, now, i)), [{ load: 20, reps: 12 }, null, { load: 40, reps: 10 }, null, { load: 45, reps: 6 }, null]);
  assert.equal(previousSets(s, key, '2026-12-01'), null);
  assert.equal(previousFor(null, now, 0), null);
  assert.equal(exerciseHistory(s, key)[0].loadReps, 6);
});

test('feeder: tipo próprio na importação, fora de séries, gráficos e recordes; planos sem feeder não mudam', () => {
  const plan = fixture(), state = mkState();
  const before = analyzeImport(fixture(), ctx(state)).layer.modules;
  const sets = plan.modulos.musculacao.modelos[0].exercicios[0].series;
  sets.splice(1, 0, { id: 'f1', tipo: 'feeder', repeticoes_min: 4, repeticoes_max: 6, carga_kg: null });
  const r = analyzeImport(plan, ctx(state));
  assert.deepEqual(r.errors, []);
  const got = r.layer.modules.strength.templates[0].exercises[0].sets;
  assert.deepEqual([got[0].type, got[1].type], ['warmup', 'feeder']);
  assert.equal(got[1].repsMax, 6);
  got.splice(1, 1);
  assert.deepEqual(r.layer.modules, before);

  const st = (type, load, reps) => ({ type, load, reps, done: true });
  const s = { strength: [{ id: 'a', date: '2026-12-01', log: [{ ex: 'HYB-EX-001', name: 'Supino', sets: [st('warmup', 40, 8), st('feeder', 60, 5), st('feeder', 120, 3), st('failure', 100, 7)] }] }] };
  assert.equal(realSetsIn(s, '2026-12-01', '2026-12-01'), 1);
  const [h] = exerciseHistory(s, 'HYB-EX-001');
  assert.deepEqual([h.maxLoad, h.maxReps, h.sets], [100, 7, 1]);
  assert.equal(personalRecords(s)[0].load, 100);
  const prev = previousSets(s, 'HYB-EX-001', '2026-12-08');
  const now = [{ type: 'warmup' }, { type: 'feeder' }, { type: 'feeder' }, { type: 'failure' }];
  assert.deepEqual(now.map((_, i) => previousFor(prev, now, i).load), [40, 60, 120, 100]);
  s.strength[0].log[0].sets = [st('feeder', 60, 5)];
  assert.deepEqual([loggedExercises(s), personalRecords(s)], [[], []]);
});
