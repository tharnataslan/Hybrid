/* Regras de negócio puras (sem DOM e sem banco): planejamento, geração da
   rotina diária, execução e estatísticas. Testável em Node. */
import { uid, weekday, addDays, range, weekStart, monthKey, monthStart, monthEnd, shiftMonth, clamp, splitList } from './util.js';

export const KINDS = { strength: 'Musculação', run: 'Corrida', meal: 'Refeição', habit: 'Hábito' };
/* Ordem obrigatória das seções na tela Hoje */
export const SECTION_ORDER = ['meal', 'strength', 'run', 'water', 'habit'];
export const CATEGORY_LABEL = { meal: 'Alimentação', strength: 'Musculação', run: 'Corrida', water: 'Hidratação', habit: 'Hábitos' };

/* Sete tipos de corrida: valor no arquivo → rótulo no app */
export const RUN_TYPES = { rodagem_leve: 'Rodagem leve', regenerativo: 'Regenerativo', limiar: 'Limiar', intervalado: 'Intervalado (tiros)', longao: 'Longão', progressivo: 'Progressivo', prova_teste: 'Prova/Teste' };
const RUN_ALIASES = { 'rodagem': 'rodagem_leve', 'rodagem leve': 'rodagem_leve', 'leve': 'rodagem_leve', 'regenerativo': 'regenerativo', 'limiar': 'limiar', 'tempo run': 'limiar', 'intervalado': 'intervalado', 'intervalado (tiros)': 'intervalado', 'tiros': 'intervalado', 'longao': 'longao', 'longão': 'longao', 'progressivo': 'progressivo', 'prova': 'prova_teste', 'teste': 'prova_teste', 'prova/teste': 'prova_teste' };
/* Converte um texto livre antigo em um dos 7 tipos, sem adivinhar: null se não houver correspondência clara. */
export const runTypeOf = t => { if (!t) return null; if (RUN_TYPES[t]) return t; return RUN_ALIASES[String(t).trim().toLowerCase()] || null; };
export const runLabel = r => (r.title && r.title.trim()) || RUN_TYPES[r.type] || 'Corrida';

export const SET_TYPES = { warmup: 'Aquecimento', feeder: 'Feeder', normal: 'Normal', failure: 'Até a falha' };
/* Aquecimento e feeder preparam o músculo: ficam fora de séries, gráficos e recordes. */
export const isPrepSet = st => st.type === 'warmup' || st.type === 'feeder';
export const MEASURES = { weight: ['Peso', 'kg'], waist: ['Cintura', 'cm'], hip: ['Quadril', 'cm'], chest: ['Tórax', 'cm'], neck: ['Pescoço', 'cm'], arm: ['Braço', 'cm'], thigh: ['Coxa', 'cm'], calf: ['Panturrilha', 'cm'] };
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

const numOrNull = (x, min = 0, max = 1e6) => (x == null || x === '' || !isFinite(+x) || +x < min || +x > max) ? null : +x;
export function normalizeSet(x = {}) {
  const type = SET_TYPES[x.type] ? x.type : 'normal';
  let reps = numOrNull(x.reps, 0, 1000), repsMax = numOrNull(x.repsMax, 0, 1000);
  if (repsMax != null && (reps == null || repsMax <= reps)) repsMax = null;
  // Exercícios de tempo. O campo só existe quando há valor: planos já gravados continuam idênticos.
  const sec = intOrNull(x.sec, 1, 3600);
  return { id: str(x.id, 96) || uid(), type, reps: reps != null ? Math.round(reps) : null, repsMax: repsMax != null ? Math.round(repsMax) : null, load: numOrNull(x.load, 0, 2000), note: str(x.note, 1000), ...(sec ? { sec } : {}) };
}
export function normalizeExercise(e = {}) {
  return { id: str(e.id, 96) || uid(), ex: str(e.ex, 96) || null, name: str(e.name, 100) || 'Exercício', muscle: str(e.muscle, 60), sets: (Array.isArray(e.sets) ? e.sets : []).slice(0, 40).map(normalizeSet) };
}
export const BLOCK_TYPES = { aquecimento: 'Aquecimento', trabalho: 'Corrida', recuperacao: 'Recuperação', desaquecimento: 'Desaquecimento', livre: 'Livre' };
const intOrNull = (x, min, max) => { const n = numOrNull(x, min, max); return n == null ? null : Math.round(n); };
export function normalizeBlock(b = {}) {
  const rec = b.rec && (b.rec.distM || b.rec.durSec) ? { distM: intOrNull(b.rec.distM, 1, 1e6), durSec: intOrNull(b.rec.durSec, 1, 86400) } : null;
  return { id: str(b.id, 96) || uid(), type: BLOCK_TYPES[b.type] ? b.type : 'livre', reps: intOrNull(b.reps, 1, 1000) || 1, distM: intOrNull(b.distM, 1, 1e6), durSec: intOrNull(b.durSec, 1, 86400), paceSec: intOrNull(b.paceSec, 1, 3600), rec, note: str(b.note, 1000) };
}
export function normalizeFood(f = {}) { return { id: str(f.id, 96) || uid(), food: f.food == null ? null : String(f.food), name: str(f.name, 200), g: numOrNull(f.g, 0, 100000) }; }
const timeOr = t => /^\d{2}:\d{2}$/.test(t || '') ? t : '';

export function normalizePlan(p = {}) {
  return {
    meals: (p.meals || []).map(m => ({ id: m.id || uid(), name: str(m.name, 100) || 'Refeição', time: /^\d{2}:\d{2}$/.test(m.time) ? m.time : '', desc: str(m.desc, 1000), active: m.active !== false, days: m.days ? validDays(m.days) : [...ALL_DAYS], foods: (m.foods || []).map(normalizeFood).filter(f => f.food || f.name) })),
    strength: (p.strength || []).map(s => ({ id: s.id || uid(), name: str(s.name, 100) || 'Treino', time: timeOr(s.time), groups: Array.isArray(s.groups) ? s.groups.map(g => str(g, 40)).filter(Boolean) : splitList(s.groups), desc: str(s.desc), days: validDays(s.days), exercises: (s.exercises || []).map(normalizeExercise) })),
    runs: (p.runs || []).map(r => {
      const type = runTypeOf(r.type);
      // registros antigos guardavam o tipo como texto livre: preserva o texto como título
      const title = str(r.title, 60) || (type ? '' : str(r.type, 60));
      return { id: r.id || uid(), type, title, time: timeOr(r.time), km: posNum(r.km), pace: posNum(r.pace), blocks: (r.blocks || []).map(normalizeBlock), notes: str(r.notes, 1000), days: validDays(r.days) };
    }),
    habits: (p.habits || []).map(h => ({ id: h.id || uid(), name: str(h.name, 100) || 'Hábito', time: timeOr(h.time), detail: str(h.detail, 1000), days: validDays(h.days) })),
    waterGoal: clamp(posNum(p.waterGoal) ?? 0, 0, 15),
  };
}

/* ---------- versões do planejamento ----------
   Cada alteração da rotina padrão cria uma versão com data de início.
   Datas passadas sempre usam a versão vigente naquele dia, então o histórico
   nunca é reescrito. */
export function planFor(state, date) {
  const v = state.versions;
  if (!v.length) return normalizePlan({}); // ainda sem rotina: nada planejado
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
const copy = o => JSON.parse(JSON.stringify(o));
export const itemFromPlan = {
  meal: m => ({ id: m.id, kind: 'meal', title: m.name, time: m.time, desc: m.desc, foods: copy(m.foods || []) }),
  strength: s => ({ id: s.id, kind: 'strength', title: s.name, time: s.time || '', groups: [...(s.groups || [])], desc: s.desc || '', exercises: copy(s.exercises || []) }),
  run: r => ({ id: r.id, kind: 'run', title: runLabel(r), type: r.type, time: r.time || '', km: r.km, pace: r.pace, blocks: copy(r.blocks || []), notes: r.notes || '' }),
  habit: h => ({ id: h.id, kind: 'habit', title: h.name, time: h.time || '', detail: h.detail || '' }),
};
const PLAN_KEY = { meal: 'meals', strength: 'strength', run: 'runs', habit: 'habits' };
export const MODULES = ['meal', 'strength', 'run', 'habit', 'water'];
function baseItems(plan, date, mod) {
  const wd = weekday(date), on = x => x.days.includes(wd);
  let list = plan[PLAN_KEY[mod]].filter(on);
  if (mod === 'meal') list = list.filter(m => m.active).sort(byTime);
  return list.map(itemFromPlan[mod]);
}
export function generateItems(plan, date) { return ['meal', 'strength', 'run', 'habit'].flatMap(m => baseItems(plan, date, m)); }

/* ---------- camadas de planejamento importadas ----------
   Uma camada cobre um período [from, to] e alguns módulos. Para cada data e módulo
   vale a camada mais recente (createdAt) que cobre a data; sem camada, vale a rotina
   semanal (versões). Módulos ausentes na camada mantêm o planejamento anterior. */
export function activeLayer(state, date, mod) {
  let best = null;
  for (const l of state.layers || []) {
    if (!l.modules || !l.modules[mod] || date < l.from || date > l.to) continue;
    if (!best || l.createdAt > best.createdAt) best = l;
  }
  return best;
}
export const layerIds = (m, date) => (m.exceptions && Object.prototype.hasOwnProperty.call(m.exceptions, date)) ? m.exceptions[date] : (m.week[weekday(date)] || []);
function layerItems(m, date, mod) {
  const byId = Object.fromEntries(m.templates.map(t => [t.id, t]));
  let list = layerIds(m, date).map(id => byId[id]).filter(Boolean);
  if (mod === 'meal') list = [...list].sort(byTime);
  return list.map(itemFromPlan[mod]);
}
/* Itens planejados de uma data a partir das fontes (sem considerar o registro salvo do dia). */
export function plannedFor(state, date) {
  const plan = planFor(state, date);
  const items = [];
  for (const mod of ['meal', 'strength', 'run', 'habit']) {
    const L = activeLayer(state, date, mod);
    items.push(...(L ? layerItems(L.modules[mod], date, mod) : baseItems(plan, date, mod)));
  }
  const LW = activeLayer(state, date, 'water');
  let waterGoal;
  if (LW) { const ids = layerIds(LW.modules.water, date); const t = LW.modules.water.templates.find(x => x.id === ids[0]); waterGoal = t ? t.ml : 0; }
  else waterGoal = Math.round(plan.waterGoal * 1000);
  return { items, waterGoal };
}
/* Templates editáveis (com dias da semana) de um módulo em uma camada */
export function layerTemplates(m) {
  return m.templates.map(t => ({ ...copy(t), days: ALL_DAYS.filter(d => (m.week[d] || []).includes(t.id)) }));
}
export function withLayerTemplates(m, items) {
  const ids = new Set(items.map(i => i.id));
  const week = {};
  for (const d of ALL_DAYS) {
    const keep = (m.week[d] || []).filter(id => ids.has(id) && items.find(i => i.id === id).days.includes(d));
    for (const i of items) if (i.days.includes(d) && !keep.includes(i.id)) keep.push(i.id);
    week[d] = keep;
  }
  const exceptions = Object.fromEntries(Object.entries(m.exceptions || {}).map(([d, l]) => [d, l.filter(id => ids.has(id))]));
  return { templates: items.map(({ days, ...t }) => t), week, exceptions };
}

export const byTime = (a, b) => (a.time || '99') < (b.time || '99') ? -1 : (a.time || '99') > (b.time || '99') ? 1 : 0;

/* Visão de um dia: registro salvo (planejado congelado + execução) ou rotina gerada. */
export function dayView(state, date) {
  const rec = state.days[date];
  if (rec) return { notes: {}, ...rec, recorded: true };
  const { items, waterGoal } = plannedFor(state, date);
  return { date, items, done: {}, notes: {}, water: 0, waterGoal, custom: false, recorded: false };
}

/* Cria (sem salvar) o registro do dia, congelando o planejado. */
export function materialize(state, date) {
  const v = dayView(state, date);
  const { recorded, ...rec } = v;
  return JSON.parse(JSON.stringify(rec));
}

/* ---------- marcações do dia ----------
   Cada marcação guarda o horário (done) e cada desmarcação também (undone). A água guarda
   os toques com identificação (waterOps). Assim dois lugares podem mudar o mesmo dia
   (outro aparelho, widget) e as marcações são somadas em vez de uma apagar a outra. */
export function markDone(rec, itemId, on, at) {
  const undone = { ...(rec.undone || {}) };
  if (on) { rec.done[itemId] = at; delete undone[itemId]; } else { delete rec.done[itemId]; undone[itemId] = at; }
  if (Object.keys(undone).length) rec.undone = undone; else delete rec.undone;
}
export const markedAt = (rec, itemId) => Math.max((rec.done || {})[itemId] || 0, (rec.undone || {})[itemId] || 0);
export function waterOp(rec, id, ml) {
  const before = rec.water || 0;
  rec.water = Math.max(0, Math.round(before + ml));
  rec.waterOps = [...(rec.waterOps || []), { id, ml: rec.water - before }];
}
/* Junta duas versões do mesmo dia: itens e observações da mais nova; marcações e água das duas. */
export function mergeDay(newer, older) {
  const out = JSON.parse(JSON.stringify(newer));
  for (const { id } of out.items) {
    const a = markedAt(newer, id), b = markedAt(older, id);
    if (b > a) markDone(out, id, !!(older.done || {})[id], b);
  }
  const known = new Set((newer.waterOps || []).map(o => o.id));
  for (const o of older.waterOps || []) if (!known.has(o.id)) waterOp(out, o.id, o.ml);
  return out;
}

/* Registro criado ao marcar um treino sem preencher detalhes, e quando ele ainda está vazio. */
export function quickRecord(id, date, item) {
  const link = linkKey(date, item.id);
  return item.kind === 'run'
    ? { id, date, title: item.title, type: item.type || null, km: null, sec: null, hr: null, rpe: null, notes: '', link, plannedKm: item.km ?? null, plannedPace: item.pace ?? null, quick: true }
    : { id, date, name: item.title, groups: [...(item.groups || [])], exercises: '', log: null, minutes: null, notes: '', link, quick: true };
}
export const isEmptyRecord = (store, r) => store === 'runs' ? !(r.km > 0) && !(r.sec > 0) && !r.notes && r.hr == null && r.rpe == null : !r.exercises && !(r.minutes > 0) && !r.notes && !(r.log && r.log.some(e => e.sets.some(st => st.done || st.reps != null || st.load != null || st.sec != null)));

/* Reaplica o planejamento atual em um dia já iniciado, preservando o que foi marcado. */
export function reapplyPlanned(rec, planned) {
  const ids = new Set(planned.items.map(i => i.id));
  const done = Object.fromEntries(Object.entries(rec.done).filter(([k]) => ids.has(k)));
  const notes = Object.fromEntries(Object.entries(rec.notes || {}).filter(([k]) => ids.has(k)));
  return { ...rec, items: copy(planned.items), done, notes, waterGoal: planned.waterGoal, custom: false };
}
export const reapplyPlan = (rec, plan) => reapplyPlanned(rec, { items: generateItems(plan, rec.date), waterGoal: Math.round(plan.waterGoal * 1000) });
const stripItems = items => JSON.stringify(items.map(({ id, kind, title, time, desc, km, pace, groups, notes, detail, type, foods, exercises, blocks }) => [id, kind, title, time, desc, km, pace, groups, notes, detail, type, foods, exercises, blocks]));
export function dayDiffersFromPlanned(rec, planned) { return stripItems(rec.items) !== stripItems(planned.items) || rec.waterGoal !== planned.waterGoal; }
export function dayDiffersFromPlan(rec, plan) { return dayDiffersFromPlanned(rec, { items: generateItems(plan, rec.date), waterGoal: Math.round(plan.waterGoal * 1000) }); }

/* ---------- estatísticas ---------- */
export function dayStats(v) {
  const ids = new Set(v.items.map(i => i.id));
  const doneIds = Object.keys(v.done || {}).filter(k => ids.has(k));
  const isDone = i => !!v.done[i.id];
  const of = k => { const a = v.items.filter(i => i.kind === k); return { planned: a.length, done: a.filter(isDone).length }; };
  const waterFrac = v.waterGoal > 0 ? clamp((v.water || 0) / v.waterGoal, 0, 1) : 0;
  const total = v.items.length + (v.waterGoal > 0 ? 1 : 0);
  const done = doneIds.length + waterFrac;
  const strength = of('strength'), run = of('run');
  const tr = { planned: strength.planned + run.planned, done: strength.done + run.done };
  return { total, done, progress: total ? done / total : null, meals: of('meal'), strength, run, training: tr, habits: of('habit'), waterFrac, tasksDone: doneIds.length + (waterFrac >= 1 ? 1 : 0) };
}

/* Situação de uma categoria em um dia, para a grade semanal.
   status: 'future' | 'none' (sem planejamento) | 'norecord' (antes do início de uso) | 'ok' (proporção em ratio) */
export function categoryCell(state, date, cat, todayStr) {
  const v = dayView(state, date);
  const planned = cat === 'water' ? (v.waterGoal > 0 ? 1 : 0) : v.items.filter(i => i.kind === cat).length;
  if (!planned) return { status: 'none', planned: 0, done: 0 };
  if (date > todayStr) return { status: 'future', planned, done: 0 };
  if (!isTracked(state, date, todayStr)) return { status: 'norecord', planned, done: 0 };
  if (cat === 'water') { const f = clamp((v.water || 0) / v.waterGoal, 0, 1); return { status: 'ok', planned: v.waterGoal, done: v.water || 0, ratio: f }; }
  const done = v.items.filter(i => i.kind === cat && v.done[i.id]).length;
  return { status: 'ok', planned, done, ratio: done / planned };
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

export const plannedKmIn = (state, from, to) => range(from, to).reduce((s, d) => s + dayView(state, d).items.filter(i => i.kind === 'run').reduce((a, i) => a + (i.km || 0), 0), 0);

/* Resumo de uma semana, só com dados informados (nada é estimado).
   Cargas: melhor série da semana contra a última sessão anterior do mesmo exercício;
   mais peso, ou o mesmo peso com mais repetições (ou mais tempo), conta como evolução. */
const beats = (a, b) => {
  const score = x => [x.maxLoad ?? 0, (x.maxLoad != null ? x.loadReps : x.maxReps) ?? 0, x.maxSec ?? 0];
  const A = score(a), B = score(b), i = A.findIndex((v, k) => v !== B[k]);
  return i >= 0 && A[i] > B[i];
};
export function weekSummary(state, from, todayStr) {
  const to = addDays(from, 6), inWeek = x => x.date >= from && x.date <= to;
  const training = { planned: 0, done: 0, extra: 0 };
  for (const d of range(from, to)) {
    if (d <= todayStr && !isTracked(state, d, todayStr)) continue;
    const t = dayStats(dayView(state, d)).training;
    training.planned += t.planned; training.done += t.done;
  }
  const runs = runsIn(state, from, to), lifts = strengthIn(state, from, to);
  training.extra = [...runs, ...lifts].filter(r => !r.link).length;
  const km = { done: kmOf(runs), planned: plannedKmIn(state, from, to), missing: runs.filter(r => !(r.km > 0)).length };
  const load = { up: 0, compared: 0 };
  for (const key of new Set(lifts.flatMap(r => (r.log || []).map(exKey)))) {
    const h = exerciseHistory(state, key), prev = h.filter(x => x.date < from).pop(), cur = h.filter(inWeek);
    if (!prev || !cur.length) continue;
    load.compared++;
    if (cur.some(x => beats(x, prev))) load.up++;
  }
  const mean = (a, b) => { const v = (state.measures || []).filter(m => m.date >= a && m.date <= b && m.weight != null).map(m => m.weight); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  return { training, km, load, weight: { mean: mean(from, to), prev: mean(addDays(from, -7), addDays(from, -1)) } };
}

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

/* Dia desta semana em que uma atividade ainda está pendente: primeiro o atraso mais antigo, depois o próximo dia. */
export function pendingThisWeek(state, itemId, todayStr) {
  const ws = weekStart(todayStr);
  return range(ws, addDays(ws, 6)).find(d => {
    if (d === todayStr || (d < todayStr && !isTracked(state, d, todayStr))) return false;
    const v = dayView(state, d);
    return v.items.some(i => i.id === itemId) && !v.done[itemId] && !findLinked(state.strength, d, itemId);
  }) || null;
}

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

/* ---------- musculação: referências e indicadores (somente dados realmente informados) ---------- */
export const exKey = e => e.ex || ('nome:' + String(e.name || '').trim().toLowerCase());
/* Série realizada = marcada como feita e com carga, repetições ou tempo informados. */
export const isRealSet = st => !!st && st.done && (st.reps != null || st.load != null || st.sec != null);
/* Última execução de um exercício, série a série: cada série é comparada com a de mesma
   posição e natureza (aquecimento com aquecimento, feeder com feeder, trabalho com trabalho). */
const setGroup = st => isPrepSet(st) ? st.type : 'work';
export function previousSets(state, key, beforeDate) {
  const list = state.strength.filter(r => r.date < beforeDate && Array.isArray(r.log)).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  for (const r of list) {
    const e = r.log.find(x => exKey(x) === key && x.sets.some(isRealSet));
    if (!e) continue;
    const out = { date: r.date, warmup: [], feeder: [], work: [] };
    for (const st of e.sets) out[setGroup(st)].push(isRealSet(st) ? { load: st.load, reps: st.reps, ...(st.sec != null ? { sec: st.sec } : {}) } : null);
    return out;
  }
  return null;
}
export const previousFor = (prev, sets, si) => prev ? prev[setGroup(sets[si])][sets.slice(0, si).filter(x => setGroup(x) === setGroup(sets[si])).length] || null : null;
export function exerciseHistory(state, key) {
  const out = [];
  for (const r of state.strength) {
    if (!Array.isArray(r.log)) continue;
    const e = r.log.find(x => exKey(x) === key);
    if (!e) continue;
    const work = e.sets.filter(st => isRealSet(st) && !isPrepSet(st));
    if (!work.length) continue;
    const loads = work.filter(st => st.load != null).map(st => st.load);
    const maxLoad = loads.length ? Math.max(...loads) : null;
    const atMax = work.filter(st => maxLoad != null && st.load === maxLoad && st.reps != null).map(st => st.reps);
    const reps = work.filter(st => st.reps != null).map(st => st.reps);
    const secs = work.filter(st => st.sec != null).map(st => st.sec);
    out.push({ date: r.date, name: e.name, maxLoad, loadReps: atMax.length ? Math.max(...atMax) : null, maxReps: reps.length ? Math.max(...reps) : null, ...(secs.length ? { maxSec: Math.max(...secs) } : {}), sets: work.length });
  }
  return out.sort((a, b) => a.date < b.date ? -1 : 1);
}
/* Exercícios com registro real: nome e chave */
export function loggedExercises(state) {
  const m = new Map();
  for (const r of state.strength) for (const e of r.log || []) if (e.sets.some(st => isRealSet(st) && !isPrepSet(st))) m.set(exKey(e), e.name);
  return [...m].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
export function personalRecords(state) {
  return loggedExercises(state).map(({ key, name }) => {
    let best = null;
    for (const r of state.strength) for (const e of r.log || []) if (exKey(e) === key) for (const st of e.sets) {
      if (!isRealSet(st) || isPrepSet(st) || st.load == null) continue;
      if (!best || st.load > best.load || (st.load === best.load && (st.reps || 0) > (best.reps || 0))) best = { load: st.load, reps: st.reps, date: r.date };
    }
    return best ? { key, name, ...best } : null;
  }).filter(Boolean).sort((a, b) => a.date < b.date ? 1 : -1);
}
export const realSetsIn = (state, from, to) => strengthIn(state, from, to).reduce((n, r) => n + (r.log || []).reduce((m, e) => m + e.sets.filter(st => isRealSet(st) && !isPrepSet(st)).length, 0), 0);
