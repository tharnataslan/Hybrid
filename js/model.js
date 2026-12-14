/* Regras de negócio puras (sem DOM e sem banco): planejamento, geração da
   rotina diária, execução e estatísticas. Testável em Node. */
import { uid, weekday, addDays, range, weekStart, monthKey, monthStart, monthEnd, shiftMonth, clamp, splitList } from './util.js';

export const KINDS = { strength: 'Musculação', run: 'Corrida', meal: 'Refeição', habit: 'Hábito' };
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

export function defaultPlan() {
  const meal = (name, time) => ({ id: uid(), name, time, desc: '', active: true, days: [...ALL_DAYS] });
  return {
    meals: [meal('Café da manhã', '07:00'), meal('Almoço', '12:30'), meal('Pré-treino', '17:00'), meal('Pós-treino', '19:30'), meal('Jantar', '21:00')],
    strength: [],
    runs: [],
    habits: [],
    waterGoal: 3.5,
  };
}

/* ---------- validação ---------- */
const validDays = d => Array.isArray(d) ? [...new Set(d.map(Number).filter(x => x >= 0 && x <= 6))].sort() : [];
const str = (x, max = 400) => String(x ?? '').trim().slice(0, max);
const posNum = x => (x == null || x === '' || !isFinite(+x) || +x <= 0) ? null : +x;

export function normalizePlan(p = {}) {
  return {
    meals: (p.meals || []).map(m => ({ id: m.id || uid(), name: str(m.name, 60) || 'Refeição', time: /^\d{2}:\d{2}$/.test(m.time) ? m.time : '', desc: str(m.desc, 600), active: m.active !== false, days: m.days ? validDays(m.days) : [...ALL_DAYS] })),
    strength: (p.strength || []).map(s => ({ id: s.id || uid(), name: str(s.name, 60) || 'Treino', groups: Array.isArray(s.groups) ? s.groups.map(g => str(g, 40)).filter(Boolean) : splitList(s.groups), desc: str(s.desc), days: validDays(s.days) })),
    runs: (p.runs || []).map(r => ({ id: r.id || uid(), type: str(r.type, 60) || 'Corrida', km: posNum(r.km), pace: posNum(r.pace), notes: str(r.notes), days: validDays(r.days) })),
    habits: (p.habits || []).map(h => ({ id: h.id || uid(), name: str(h.name, 60) || 'Hábito', detail: str(h.detail, 120), days: validDays(h.days) })),
    waterGoal: clamp(posNum(p.waterGoal) ?? 0, 0, 15),
  };
}

/* ---------- versões do planejamento ----------
   Cada alteração da rotina padrão cria uma versão com data de início.
   Datas passadas sempre usam a versão vigente naquele dia, então o histórico
   nunca é reescrito. */
export function planFor(state, date) {
  const v = state.versions;
  if (!v.length) return normalizePlan(defaultPlan());
  let cur = v[0];
  for (const x of v) if (x.from <= date) cur = x;
  return cur.plan;
}
export const latestPlan = state => state.versions.length ? state.versions[state.versions.length - 1].plan : normalizePlan(defaultPlan());

/* Data a partir da qual uma alteração da rotina padrão passa a valer:
   hoje, se o dia ainda não foi iniciado; senão amanhã. */
export const effectiveFrom = (state, todayStr) => state.days[todayStr] ? addDays(todayStr, 1) : todayStr;

export function withNewVersion(versions, from, plan) {
  return [...versions.filter(v => v.from < from), { from, plan: normalizePlan(plan) }].sort((a, b) => a.from < b.from ? -1 : 1);
}

/* ---------- geração da rotina do dia ---------- */
export function generateItems(plan, date) {
  const wd = weekday(date), on = x => x.days.includes(wd);
  const items = [];
  for (const s of plan.strength.filter(on)) items.push({ id: s.id, kind: 'strength', title: s.name, groups: [...s.groups], desc: s.desc });
  for (const r of plan.runs.filter(on)) items.push({ id: r.id, kind: 'run', title: r.type, km: r.km, pace: r.pace, notes: r.notes });
  for (const m of plan.meals.filter(m => m.active && on(m)).sort(byTime)) items.push({ id: m.id, kind: 'meal', title: m.name, time: m.time, desc: m.desc });
  for (const h of plan.habits.filter(on)) items.push({ id: h.id, kind: 'habit', title: h.name, detail: h.detail });
  return items;
}
export const byTime = (a, b) => (a.time || '99') < (b.time || '99') ? -1 : (a.time || '99') > (b.time || '99') ? 1 : 0;

/* Visão de um dia: registro salvo (planejado congelado + execução) ou rotina gerada. */
export function dayView(state, date) {
  const rec = state.days[date];
  if (rec) return { ...rec, recorded: true };
  const plan = planFor(state, date);
  return { date, items: generateItems(plan, date), done: {}, water: 0, waterGoal: Math.round(plan.waterGoal * 1000), custom: false, recorded: false };
}

/* Cria (sem salvar) o registro do dia, congelando o planejado. */
export function materialize(state, date) {
  const v = dayView(state, date);
  const { recorded, ...rec } = v;
  return JSON.parse(JSON.stringify(rec));
}

/* Reaplica a rotina padrão atual em um dia já iniciado, preservando o que foi marcado. */
export function reapplyPlan(rec, plan) {
  const items = generateItems(plan, rec.date);
  const ids = new Set(items.map(i => i.id));
  const done = Object.fromEntries(Object.entries(rec.done).filter(([k]) => ids.has(k)));
  return { ...rec, items, done, waterGoal: Math.round(plan.waterGoal * 1000), custom: false };
}
export function dayDiffersFromPlan(rec, plan) {
  const strip = items => JSON.stringify(items.map(({ id, kind, title, time, desc, km, pace, groups, notes, detail }) => [id, kind, title, time, desc, km, pace, groups, notes, detail]));
  return strip(rec.items) !== strip(generateItems(plan, rec.date)) || rec.waterGoal !== Math.round(plan.waterGoal * 1000);
}

/* ---------- estatísticas ---------- */
export function dayStats(v) {
  const ids = new Set(v.items.map(i => i.id));
  const doneIds = Object.keys(v.done || {}).filter(k => ids.has(k));
  const isDone = i => !!v.done[i.id];
  const of = k => { const a = v.items.filter(i => i.kind === k); return { planned: a.length, done: a.filter(isDone).length }; };
  const waterFrac = v.waterGoal > 0 ? clamp((v.water || 0) / v.waterGoal, 0, 1) : 0;
  const total = v.items.length + (v.waterGoal > 0 ? 1 : 0);
  const done = doneIds.length + waterFrac;
  const tr = { planned: of('strength').planned + of('run').planned, done: of('strength').done + of('run').done };
  return { total, done, progress: total ? done / total : null, meals: of('meal'), training: tr, habits: of('habit'), waterFrac, tasksDone: doneIds.length + (waterFrac >= 1 ? 1 : 0) };
}

/* Um dia só entra nas estatísticas a partir do início de uso e até hoje. */
export const isTracked = (state, date, todayStr) => date >= (state.meta.startDate || todayStr) && date <= todayStr;

export function rangeStats(state, from, to, todayStr) {
  let n = 0, prog = 0, mp = 0, md = 0, tp = 0, td = 0, wHit = 0, wDays = 0;
  for (const d of range(from, to)) {
    if (!isTracked(state, d, todayStr)) continue;
    const v = dayView(state, d), s = dayStats(v);
    if (s.progress != null) { n++; prog += s.progress; }
    mp += s.meals.planned; md += s.meals.done; tp += s.training.planned; td += s.training.done;
    if (v.waterGoal > 0) { wDays++; if (s.waterFrac >= 1) wHit++; }
  }
  return { days: n, consistency: n ? prog / n : null, meals: { planned: mp, done: md, rate: mp ? md / mp : null }, training: { planned: tp, done: td }, water: { days: wDays, hit: wHit } };
}

export const runsIn = (state, from, to) => state.runs.filter(r => r.date >= from && r.date <= to);
export const strengthIn = (state, from, to) => state.strength.filter(s => s.date >= from && s.date <= to);
export const kmOf = runs => runs.reduce((s, r) => s + (r.km > 0 ? r.km : 0), 0);

/* Séries: últimas N semanas (segunda a domingo) e últimos N meses */
export function lastWeeks(todayStr, n) {
  const ws = weekStart(todayStr);
  return Array.from({ length: n }, (_, i) => { const a = addDays(ws, -7 * (n - 1 - i)); return { from: a, to: addDays(a, 6), key: a }; });
}
export function lastMonths(todayStr, n) {
  const mk = monthKey(todayStr);
  return Array.from({ length: n }, (_, i) => { const k = shiftMonth(mk, i - (n - 1)); return { from: monthStart(k), to: monthEnd(k), key: k }; });
}

/* Associação execução ↔ planejamento: chave única "data|itemId" evita duplicidade. */
export const linkKey = (date, itemId) => date + '|' + itemId;
export const findLinked = (list, date, itemId) => list.find(x => x.link === linkKey(date, itemId));

/* ---------- importação do app anterior (Fitness Tracker) ---------- */
export function fromLegacy(old) {
  const runs = (old.runs || []).filter(r => r && r.id && r.date).map(r => ({
    id: r.id, date: r.date, title: r.type || 'Corrida', km: posNum(r.km), sec: posNum(r.sec), notes: str(r.notes), link: null, source: 'legacy',
  }));
  const strength = (old.log || []).filter(l => l && l.id && l.date).map(l => ({
    id: l.id, date: l.date, name: l.split || 'Treino', groups: [], exercises: (l.items || []).map(i => i.name).filter(Boolean).join(', '), minutes: null, notes: '', link: null, source: 'legacy',
  }));
  return { runs, strength };
}
