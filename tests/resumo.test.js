import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSummary, defaultPeriod } from '../js/resumo.js';
import { normalizePlan, materialize, weekSummary } from '../js/model.js';
import { targetsFor, draftFor } from '../js/garmin/match.js';

const T = '2026-12-23', MON = '2026-12-21', TUE = '2026-12-22'; // quarta, segunda, terça
const set = (o = {}) => ({ id: 'x', type: 'normal', pReps: 8, pRepsMax: 12, pLoad: null, reps: null, load: null, done: false, ...o });
function mk() {
  const plan = { meals: [{ id: 'm1', name: 'Almoço', time: '12:00' }, { id: 'm2', name: 'Jantar', time: '21:00' }], strength: [{ id: 'a', name: 'Lower', days: [1, 3] }], runs: [{ id: 'r', type: 'rodagem_leve', km: 4, pace: 372, days: [2] }], habits: [], waterGoal: 3 };
  const s = { settings: {}, profile: { name: 'Nome Secreto', birth: '2000-01-01' }, meta: { startDate: '2026-12-19' }, versions: [{ from: '2026-12-01', plan: normalizePlan(plan) }], days: {}, runs: [], strength: [], measures: [], layers: [] };
  const day = (d, done, extra = {}) => { s.days[d] = { ...materialize(s, d), done: Object.fromEntries(done.map(k => [k, 1])), ...extra }; };
  return { s, day };
}

test('resumo: séries, corridas, refeições e medidas reais', () => {
  const { s, day } = mk();
  day(MON, ['a', 'm1'], { water: 3000, notes: { m2: 'troquei\npor pizza' } });
  day(TUE, ['r', 'm1', 'm2'], { water: 1500 });
  s.strength.push({ id: '1', date: MON, name: 'Lower', link: MON + '|a', minutes: 55, notes: 'joelho ok', log: [
    { ex: 'HYB-EX-001', name: 'Agachamento', sets: [set({ type: 'warmup', reps: 12, load: 20, done: true, pReps: 12, pRepsMax: null }), set({ reps: 10, load: 62.5, done: true }), set({ reps: 10, load: 62.5, done: true }), set({ done: true }), set()] },
    { ex: 'HYB-EX-286', name: 'Prancha', sets: [set({ pReps: null, pRepsMax: null, pSec: 40, sec: 45, done: true })] }] });
  s.runs.push({ id: '2', date: TUE, title: 'Rodagem leve', type: 'rodagem_leve', km: 4.2, sec: 1560, hr: 138, rpe: 4, notes: '', link: TUE + '|r' });
  s.measures.push({ id: 'p', date: '2026-12-10', weight: 97 }, { id: 'q', date: TUE, weight: 96.4, waist: 98 });
  const r = buildSummary(s, '2026-12-19', T, T), has = x => assert.ok(r.text.includes(x), `faltou: ${x}\n${r.text}`);
  has('- Seg 21/12 · Lower · 55 min\n');
  has('Agachamento [HYB-EX-001]: 20 kg × 12 rep (aquecimento), 2× 62,5 kg × 10 rep, feita, sem números, não feita | planejado: 12 rep (aquecimento), 4× 8–12 rep');
  has('Prancha [HYB-EX-286]: 45 s | planejado: 40 s');
  has('Observação: joelho ok');
  has('- Ter 22/12 · Rodagem leve · 4,2 km · 26:00 · 6:11/km · 138 bpm · esforço 4/10 | planejado: 4 km · 6:12/km');
  has('- 21/12 a 23/12: 4,2 km registrados, 4 km planejados (3 dias da semana)');
  has('Cumpridas: 3 de 4'); has('- Almoço: 2 de 2'); has('- Jantar: 1 de 2'); has('Jantar: troquei por pizza');
  has('Média de 2,25 L nos 2 dias'); has('Meta atingida em 1.');
  has('Antes do período, 10/12/2026: Peso 97 kg'); has('- 22/12/2026: Peso 96,4 kg · Cintura 98 cm');
  has('Dias com registro no checklist: 2 de 5'); has('Dias sem nenhum registro: Sáb 19/12, Dom 20/12\n');
  has('Qua 23/12 · Lower · hoje, ainda em aberto'); has('Concluídos: 1 de 1 planejados.');
  assert.ok(!/Secreto|2000/.test(r.text), 'sem dados de identificação');
  assert.deepEqual(r.counts, { lifts: 1, runs: 1, km: 4.2, meals: { done: 3, planned: 4 }, measures: 1 });
});

test('resumo: conclusão rápida, extra e falta de registro não viram números', () => {
  const { s, day } = mk();
  day(MON, ['a']); day(TUE, []);
  s.strength.push({ id: '1', date: MON, name: 'Lower', link: MON + '|a', log: null, quick: true, exercises: '' });
  s.runs.push({ id: '3', date: MON, title: 'Parque', km: 3, sec: null, link: null });
  const r = buildSummary(s, '2026-12-19', T, T);
  assert.match(r.text, /Seg 21\/12 · Lower · sem cargas nem repetições registradas\n/);
  assert.match(r.text, /Seg 21\/12 · Parque · fora do plano do dia · 3 km\n/);
  assert.match(r.text, /Ter 22\/12 · Rodagem leve · não marcado como concluído \| planejado: 4 km/);
  assert.match(r.text, /Concluídas: 0 de 1 planejadas, mais 1 fora do plano/);
  assert.doesNotMatch(r.text, /NaN|undefined|null|0 kg/);
});

test('resumo: registro com dados e desmarcado continua no arquivo, sem contar como concluído', () => {
  const { s, day } = mk();
  day(TUE, []);
  s.runs.push({ id: '2', date: TUE, km: 4, sec: 1500, link: TUE + '|r' });
  const r = buildSummary(s, TUE, TUE, T);
  assert.match(r.text, /Rodagem leve · não marcado como concluído · 4 km · 25:00/);
  assert.match(r.text, /Concluídas: 0 de 1/);
});

test('resumo: só lê o estado; vazio é avisado; período padrão cobre 31 dias', () => {
  const { s, day } = mk();
  assert.equal(buildSummary(s, '2026-12-19', T, T).empty, true);
  day(MON, ['m1']);
  const before = JSON.stringify(s);
  assert.equal(buildSummary(s, '2026-12-19', T, T).empty, false);
  assert.equal(JSON.stringify(s), before);
  assert.deepEqual(defaultPeriod(s, T), { from: '2026-12-19', to: T });
  assert.deepEqual(defaultPeriod(s, '2027-01-19'), { from: '2026-12-20', to: '2027-01-19' });
});

test('resumo: identifica o plano importado e o ajuste manual', () => {
  const { s, day } = mk();
  day(MON, ['m1']);
  const L = { id: 'l', source: 'import', planId: 'HYBRID-2026-12', rev: 1, name: 'Dezembro', from: '2026-12-20', to: '2027-01-19', period: {}, createdAt: 1, modules: {} };
  s.layers.push(L, { ...L, id: 'e', source: 'edit', createdAt: 2 });
  assert.match(buildSummary(s, '2026-12-19', T, T).text, /Dezembro · HYBRID-2026-12 · revisão 1 · 20\/12\/2026 a 19\/01\/2027 · alterado à mão/);
});

test('corrida trazida do relógio e prancha em segundos entram no resumo da semana e no do mês', () => {
  const { s, day } = mk();
  const run = { id: 'i1', date: TUE, time: '07:00', name: 'Morning Run', km: 4.31, sec: 1600, hr: 139 };
  const target = targetsFor(s, run)[0]; assert.equal(target.item.id, 'r');
  s.runs.push({ ...draftFor(run, target), id: 'novo' });
  day(MON, ['a']); day(TUE, ['r']);
  const plank = (date, sec) => ({ id: date, date, name: 'Lower', link: date === MON ? MON + '|a' : null, log: [{ ex: 'HYB-EX-286', name: 'Prancha', sets: [set({ pReps: null, pRepsMax: null, pSec: 40, sec, done: true })] }] });
  s.strength.push(plank('2026-12-19', 40), plank(MON, 45));
  const w = weekSummary(s, MON, T);
  assert.deepEqual(w.km, { done: 4.31, planned: 4, missing: 0 });
  assert.deepEqual(w.load, { up: 1, compared: 1 });
  const r = buildSummary(s, '2026-12-19', T, T);
  assert.match(r.text, /Rodagem leve · 4,31 km · 26:40 · .*139 bpm \| planejado: 4 km/);
  assert.match(r.text, /45 s \| planejado: 40 s/);
  assert.equal(r.counts.runs, 1); assert.equal(r.counts.km, 4.31);
});

test('feeder aparece identificado no resumo, sem virar série de trabalho', () => {
  const { s, day } = mk(); day(MON, ['a']);
  s.strength.push({ id: 'l', date: MON, name: 'Lower', link: MON + '|a', log: [{ ex: 'HYB-EX-170', name: 'Agachamento', sets: [set({ type: 'warmup', reps: 8, load: 40, done: true }), set({ type: 'feeder', reps: 5, load: 60, done: true }), set({ type: 'failure', reps: 7, load: 100, done: true })] }] });
  const { text } = buildSummary(s, MON, T, T);
  assert.ok(text.includes('40 kg × 8 rep (aquecimento), 60 kg × 5 rep (feeder), 100 kg × 7 rep (até a falha)'), text);
});
