// Hybrid: checkup diário (widget para o app Scriptable). Arquivo gerado, não edite aqui.
(async () => {
const SUPABASE_URL = "https://ropkzgnhltifpopwyumu.supabase.co", SUPABASE_KEY = "sb_publishable_nFrFkKAYl45DHsdC4jSuag_-uNrHG3L"; // chave pública
/* Utilitários puros: datas locais, formatação e escape de HTML. */

const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const WD_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const WD_LETTER = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
/* Ordem de exibição da semana: segunda a domingo */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const uid = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

/* Datas sempre como string local 'AAAA-MM-DD' (sem fuso), meio-dia para evitar DST. */
const pad = n => String(n).padStart(2, '0');
const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const today = () => toISO(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return toISO(d); };
const weekday = s => parse(s).getDay();
const isValidDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && toISO(parse(s)) === s;
/* Semana começa na segunda-feira */
const weekStart = s => addDays(s, -((weekday(s) + 6) % 7));
const monthKey = s => s.slice(0, 7);
const range = (a, b) => { const out = []; for (let d = a; d <= b; d = addDays(d, 1)) out.push(d); return out; };
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const monthStart = k => k + '-01';
const monthEnd = k => { const [y, m] = k.split('-').map(Number); return toISO(new Date(y, m, 0, 12)); };
const shiftMonth = (k, n) => { const [y, m] = k.split('-').map(Number); return toISO(new Date(y, m - 1 + n, 1, 12)).slice(0, 7); };

const fmtShort = s => `${+s.slice(8)}/${s.slice(5, 7)}`;
const fmtDayMonth = s => `${+s.slice(8)} ${MONTHS[+s.slice(5, 7) - 1]}`;
const fmtMonth = k => MONTHS[+k.slice(5, 7) - 1];
const fmtMonthLong = k => `${MONTHS_LONG[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;
const fmtLong = s => { const d = parse(s); return `${d.getDate()} de ${MONTHS_LONG[d.getMonth()]}`; };
const fmtFull = s => `${WEEKDAYS[weekday(s)]}, ${fmtLong(s)}`;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const pct = (a, b) => b > 0 ? Math.round(a / b * 100) : 0;
const r1 = x => Math.round(x * 10) / 10;
const num = (x, d = 1) => (x == null || isNaN(x)) ? '–' : Number(x).toLocaleString('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: 0 });
const liters = ml => num((ml || 0) / 1000, 2);

/* Tempo: aceita "45", "45:30", "1:05:30". "45" = minutos. Retorna segundos ou null. */
function parseDuration(t) {
  t = String(t ?? '').trim();
  if (!t) return null;
  const p = t.split(':');
  if (p.length > 3 || p.some(x => !/^\d+$/.test(x))) return NaN;
  const n = p.map(Number);
  if (n.length === 1) return n[0] * 60;
  if (n.slice(1).some(x => x >= 60)) return NaN;
  return n.reduce((s, x) => s * 60 + x, 0);
}
function fmtDuration(sec) {
  if (sec == null) return '–';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
/* Teclado numérico do iPhone não tem ":": põe os dois-pontos a partir dos dígitos ("2830" → "28:30").
   Até 2 dígitos ficam como estão (minutos). */
function timeMask(text, maxDigits = 6) {
  const d = String(text ?? '').replace(/\D/g, '').slice(0, maxDigits);
  if (d.length <= 2) return d;
  return d.length <= 4 ? `${d.slice(0, -2)}:${d.slice(-2)}` : `${d.slice(0, -4)}:${d.slice(-4, -2)}:${d.slice(-2)}`;
}
/* Ritmo em segundos por km, a partir de "5:30" */
function parsePace(t) {
  t = String(t ?? '').trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m || +m[2] >= 60) return NaN;
  return +m[1] * 60 + +m[2];
}
const fmtPace = secPerKm => secPerKm == null || !isFinite(secPerKm) ? '–' : fmtDuration(secPerKm);
const paceOf = run => run && run.km > 0 && run.sec > 0 ? run.sec / run.km : null;
const parseNum = t => { t = String(t ?? '').trim().replace(',', '.'); if (!t) return null; const x = Number(t); return isFinite(x) ? x : NaN; };
const splitList = t => String(t ?? '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);

/* Regras de negócio puras (sem DOM e sem banco): planejamento, geração da
   rotina diária, execução e estatísticas. Testável em Node. */


const KINDS = { strength: 'Musculação', run: 'Corrida', meal: 'Refeição', habit: 'Hábito' };
/* Ordem obrigatória das seções na tela Hoje */
const SECTION_ORDER = ['meal', 'strength', 'run', 'water', 'habit'];
const CATEGORY_LABEL = { meal: 'Alimentação', strength: 'Musculação', run: 'Corrida', water: 'Hidratação', habit: 'Hábitos' };

/* Sete tipos de corrida: valor no arquivo → rótulo no app */
const RUN_TYPES = { rodagem_leve: 'Rodagem leve', regenerativo: 'Regenerativo', limiar: 'Limiar', intervalado: 'Intervalado (tiros)', longao: 'Longão', progressivo: 'Progressivo', prova_teste: 'Prova/Teste' };
const RUN_ALIASES = { 'rodagem': 'rodagem_leve', 'rodagem leve': 'rodagem_leve', 'leve': 'rodagem_leve', 'regenerativo': 'regenerativo', 'limiar': 'limiar', 'tempo run': 'limiar', 'intervalado': 'intervalado', 'intervalado (tiros)': 'intervalado', 'tiros': 'intervalado', 'longao': 'longao', 'longão': 'longao', 'progressivo': 'progressivo', 'prova': 'prova_teste', 'teste': 'prova_teste', 'prova/teste': 'prova_teste' };
/* Converte um texto livre antigo em um dos 7 tipos, sem adivinhar: null se não houver correspondência clara. */
const runTypeOf = t => { if (!t) return null; if (RUN_TYPES[t]) return t; return RUN_ALIASES[String(t).trim().toLowerCase()] || null; };
const runLabel = r => (r.title && r.title.trim()) || RUN_TYPES[r.type] || 'Corrida';

const SET_TYPES = { warmup: 'Aquecimento', feeder: 'Feeder', normal: 'Normal', failure: 'Até a falha' };
/* Aquecimento e feeder preparam o músculo: ficam fora de séries, gráficos e recordes. */
const isPrepSet = st => st.type === 'warmup' || st.type === 'feeder';
const MEASURES = { weight: ['Peso', 'kg'], waist: ['Cintura', 'cm'], hip: ['Quadril', 'cm'], chest: ['Tórax', 'cm'], neck: ['Pescoço', 'cm'], arm: ['Braço', 'cm'], thigh: ['Coxa', 'cm'], calf: ['Panturrilha', 'cm'] };
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

function defaultPlan() {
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
function normalizeSet(x = {}) {
  const type = SET_TYPES[x.type] ? x.type : 'normal';
  let reps = numOrNull(x.reps, 0, 1000), repsMax = numOrNull(x.repsMax, 0, 1000);
  if (repsMax != null && (reps == null || repsMax <= reps)) repsMax = null;
  // Exercícios de tempo. O campo só existe quando há valor: planos já gravados continuam idênticos.
  const sec = intOrNull(x.sec, 1, 3600);
  return { id: str(x.id, 96) || uid(), type, reps: reps != null ? Math.round(reps) : null, repsMax: repsMax != null ? Math.round(repsMax) : null, load: numOrNull(x.load, 0, 2000), note: str(x.note, 1000), ...(sec ? { sec } : {}) };
}
function normalizeExercise(e = {}) {
  return { id: str(e.id, 96) || uid(), ex: str(e.ex, 96) || null, name: str(e.name, 100) || 'Exercício', muscle: str(e.muscle, 60), sets: (Array.isArray(e.sets) ? e.sets : []).slice(0, 40).map(normalizeSet) };
}
const BLOCK_TYPES = { aquecimento: 'Aquecimento', trabalho: 'Corrida', recuperacao: 'Recuperação', desaquecimento: 'Desaquecimento', livre: 'Livre' };
const intOrNull = (x, min, max) => { const n = numOrNull(x, min, max); return n == null ? null : Math.round(n); };
function normalizeBlock(b = {}) {
  const rec = b.rec && (b.rec.distM || b.rec.durSec) ? { distM: intOrNull(b.rec.distM, 1, 1e6), durSec: intOrNull(b.rec.durSec, 1, 86400) } : null;
  return { id: str(b.id, 96) || uid(), type: BLOCK_TYPES[b.type] ? b.type : 'livre', reps: intOrNull(b.reps, 1, 1000) || 1, distM: intOrNull(b.distM, 1, 1e6), durSec: intOrNull(b.durSec, 1, 86400), paceSec: intOrNull(b.paceSec, 1, 3600), rec, note: str(b.note, 1000) };
}
function normalizeFood(f = {}) { return { id: str(f.id, 96) || uid(), food: f.food == null ? null : String(f.food), name: str(f.name, 200), g: numOrNull(f.g, 0, 100000) }; }
const timeOr = t => /^\d{2}:\d{2}$/.test(t || '') ? t : '';

function normalizePlan(p = {}) {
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
function planFor(state, date) {
  const v = state.versions;
  if (!v.length) return normalizePlan({}); // ainda sem rotina: nada planejado
  let cur = v[0];
  for (const x of v) if (x.from <= date) cur = x;
  return cur.plan;
}
const latestPlan = state => state.versions.length ? state.versions[state.versions.length - 1].plan : normalizePlan(defaultPlan());

/* Data a partir da qual uma alteração da rotina padrão passa a valer:
   hoje, se o dia ainda não foi iniciado; senão amanhã. */
const effectiveFrom = (state, todayStr) => state.days[todayStr] ? addDays(todayStr, 1) : todayStr;

function withNewVersion(versions, from, plan) {
  return [...versions.filter(v => v.from < from), { from, plan: normalizePlan(plan) }].sort((a, b) => a.from < b.from ? -1 : 1);
}

/* ---------- geração da rotina do dia ---------- */
const copy = o => JSON.parse(JSON.stringify(o));
const itemFromPlan = {
  meal: m => ({ id: m.id, kind: 'meal', title: m.name, time: m.time, desc: m.desc, foods: copy(m.foods || []) }),
  strength: s => ({ id: s.id, kind: 'strength', title: s.name, time: s.time || '', groups: [...(s.groups || [])], desc: s.desc || '', exercises: copy(s.exercises || []) }),
  run: r => ({ id: r.id, kind: 'run', title: runLabel(r), type: r.type, time: r.time || '', km: r.km, pace: r.pace, blocks: copy(r.blocks || []), notes: r.notes || '' }),
  habit: h => ({ id: h.id, kind: 'habit', title: h.name, time: h.time || '', detail: h.detail || '' }),
};
const PLAN_KEY = { meal: 'meals', strength: 'strength', run: 'runs', habit: 'habits' };
const MODULES = ['meal', 'strength', 'run', 'habit', 'water'];
function baseItems(plan, date, mod) {
  const wd = weekday(date), on = x => x.days.includes(wd);
  let list = plan[PLAN_KEY[mod]].filter(on);
  if (mod === 'meal') list = list.filter(m => m.active).sort(byTime);
  return list.map(itemFromPlan[mod]);
}
function generateItems(plan, date) { return ['meal', 'strength', 'run', 'habit'].flatMap(m => baseItems(plan, date, m)); }

/* ---------- camadas de planejamento importadas ----------
   Uma camada cobre um período [from, to] e alguns módulos. Para cada data e módulo
   vale a camada mais recente (createdAt) que cobre a data; sem camada, vale a rotina
   semanal (versões). Módulos ausentes na camada mantêm o planejamento anterior. */
function activeLayer(state, date, mod) {
  let best = null;
  for (const l of state.layers || []) {
    if (!l.modules || !l.modules[mod] || date < l.from || date > l.to) continue;
    if (!best || l.createdAt > best.createdAt) best = l;
  }
  return best;
}
const layerIds = (m, date) => (m.exceptions && Object.prototype.hasOwnProperty.call(m.exceptions, date)) ? m.exceptions[date] : (m.week[weekday(date)] || []);
function layerItems(m, date, mod) {
  const byId = Object.fromEntries(m.templates.map(t => [t.id, t]));
  let list = layerIds(m, date).map(id => byId[id]).filter(Boolean);
  if (mod === 'meal') list = [...list].sort(byTime);
  return list.map(itemFromPlan[mod]);
}
/* Itens planejados de uma data a partir das fontes (sem considerar o registro salvo do dia). */
function plannedFor(state, date) {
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
function layerTemplates(m) {
  return m.templates.map(t => ({ ...copy(t), days: ALL_DAYS.filter(d => (m.week[d] || []).includes(t.id)) }));
}
function withLayerTemplates(m, items) {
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

const byTime = (a, b) => (a.time || '99') < (b.time || '99') ? -1 : (a.time || '99') > (b.time || '99') ? 1 : 0;

/* Visão de um dia: registro salvo (planejado congelado + execução) ou rotina gerada. */
function dayView(state, date) {
  const rec = state.days[date];
  if (rec) return { notes: {}, ...rec, recorded: true };
  const { items, waterGoal } = plannedFor(state, date);
  return { date, items, done: {}, notes: {}, water: 0, waterGoal, custom: false, recorded: false };
}

/* Cria (sem salvar) o registro do dia, congelando o planejado. */
function materialize(state, date) {
  const v = dayView(state, date);
  const { recorded, ...rec } = v;
  return JSON.parse(JSON.stringify(rec));
}

/* ---------- marcações do dia ----------
   Cada marcação guarda o horário (done) e cada desmarcação também (undone). A água guarda
   os toques com identificação (waterOps). Assim dois lugares podem mudar o mesmo dia
   (outro aparelho, widget) e as marcações são somadas em vez de uma apagar a outra. */
function markDone(rec, itemId, on, at) {
  const undone = { ...(rec.undone || {}) };
  if (on) { rec.done[itemId] = at; delete undone[itemId]; } else { delete rec.done[itemId]; undone[itemId] = at; }
  if (Object.keys(undone).length) rec.undone = undone; else delete rec.undone;
}
const markedAt = (rec, itemId) => Math.max((rec.done || {})[itemId] || 0, (rec.undone || {})[itemId] || 0);
function waterOp(rec, id, ml) {
  const before = rec.water || 0;
  rec.water = Math.max(0, Math.round(before + ml));
  rec.waterOps = [...(rec.waterOps || []), { id, ml: rec.water - before }];
}
/* Junta duas versões do mesmo dia: itens e observações da mais nova; marcações e água das duas. */
function mergeDay(newer, older) {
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
function quickRecord(id, date, item) {
  const link = linkKey(date, item.id);
  return item.kind === 'run'
    ? { id, date, title: item.title, type: item.type || null, km: null, sec: null, hr: null, rpe: null, notes: '', link, plannedKm: item.km ?? null, plannedPace: item.pace ?? null, quick: true }
    : { id, date, name: item.title, groups: [...(item.groups || [])], exercises: '', log: null, minutes: null, notes: '', link, quick: true };
}
const isEmptyRecord = (store, r) => store === 'runs' ? !(r.km > 0) && !(r.sec > 0) && !r.notes && r.hr == null && r.rpe == null : !r.exercises && !(r.minutes > 0) && !r.notes && !(r.log && r.log.some(e => e.sets.some(st => st.done || st.reps != null || st.load != null || st.sec != null)));

/* Reaplica o planejamento atual em um dia já iniciado, preservando o que foi marcado. */
function reapplyPlanned(rec, planned) {
  const ids = new Set(planned.items.map(i => i.id));
  const done = Object.fromEntries(Object.entries(rec.done).filter(([k]) => ids.has(k)));
  const notes = Object.fromEntries(Object.entries(rec.notes || {}).filter(([k]) => ids.has(k)));
  return { ...rec, items: copy(planned.items), done, notes, waterGoal: planned.waterGoal, custom: false };
}
const reapplyPlan = (rec, plan) => reapplyPlanned(rec, { items: generateItems(plan, rec.date), waterGoal: Math.round(plan.waterGoal * 1000) });
const stripItems = items => JSON.stringify(items.map(({ id, kind, title, time, desc, km, pace, groups, notes, detail, type, foods, exercises, blocks }) => [id, kind, title, time, desc, km, pace, groups, notes, detail, type, foods, exercises, blocks]));
function dayDiffersFromPlanned(rec, planned) { return stripItems(rec.items) !== stripItems(planned.items) || rec.waterGoal !== planned.waterGoal; }
function dayDiffersFromPlan(rec, plan) { return dayDiffersFromPlanned(rec, { items: generateItems(plan, rec.date), waterGoal: Math.round(plan.waterGoal * 1000) }); }

/* ---------- estatísticas ---------- */
function dayStats(v) {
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
function categoryCell(state, date, cat, todayStr) {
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
const isTracked = (state, date, todayStr) => date >= (state.meta.startDate || todayStr) && date <= todayStr;

function rangeStats(state, from, to, todayStr) {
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

const runsIn = (state, from, to) => state.runs.filter(r => r.date >= from && r.date <= to);
const strengthIn = (state, from, to) => state.strength.filter(s => s.date >= from && s.date <= to);
const kmOf = runs => runs.reduce((s, r) => s + (r.km > 0 ? r.km : 0), 0);

const plannedKmIn = (state, from, to) => range(from, to).reduce((s, d) => s + dayView(state, d).items.filter(i => i.kind === 'run').reduce((a, i) => a + (i.km || 0), 0), 0);

/* Resumo de uma semana, só com dados informados (nada é estimado).
   Cargas: melhor série da semana contra a última sessão anterior do mesmo exercício;
   mais peso, ou o mesmo peso com mais repetições (ou mais tempo), conta como evolução. */
const beats = (a, b) => {
  const score = x => [x.maxLoad ?? 0, (x.maxLoad != null ? x.loadReps : x.maxReps) ?? 0, x.maxSec ?? 0];
  const A = score(a), B = score(b), i = A.findIndex((v, k) => v !== B[k]);
  return i >= 0 && A[i] > B[i];
};
function weekSummary(state, from, todayStr) {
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
function lastWeeks(todayStr, n) {
  const ws = weekStart(todayStr);
  return Array.from({ length: n }, (_, i) => { const a = addDays(ws, -7 * (n - 1 - i)); return { from: a, to: addDays(a, 6), key: a }; });
}
function lastMonths(todayStr, n) {
  const mk = monthKey(todayStr);
  return Array.from({ length: n }, (_, i) => { const k = shiftMonth(mk, i - (n - 1)); return { from: monthStart(k), to: monthEnd(k), key: k }; });
}

/* Associação execução ↔ planejamento: chave única "data|itemId" evita duplicidade. */
const linkKey = (date, itemId) => date + '|' + itemId;
const findLinked = (list, date, itemId) => list.find(x => x.link === linkKey(date, itemId));

/* Dia desta semana em que uma atividade ainda está pendente: primeiro o atraso mais antigo, depois o próximo dia. */
function pendingThisWeek(state, itemId, todayStr) {
  const ws = weekStart(todayStr);
  return range(ws, addDays(ws, 6)).find(d => {
    if (d === todayStr || (d < todayStr && !isTracked(state, d, todayStr))) return false;
    const v = dayView(state, d);
    return v.items.some(i => i.id === itemId) && !v.done[itemId] && !findLinked(state.strength, d, itemId);
  }) || null;
}

/* ---------- importação do app anterior (Fitness Tracker) ---------- */
function fromLegacy(old) {
  const runs = (old.runs || []).filter(r => r && r.id && r.date).map(r => ({
    id: r.id, date: r.date, title: r.type || 'Corrida', km: posNum(r.km), sec: posNum(r.sec), notes: str(r.notes), link: null, source: 'legacy',
  }));
  const strength = (old.log || []).filter(l => l && l.id && l.date).map(l => ({
    id: l.id, date: l.date, name: l.split || 'Treino', groups: [], exercises: (l.items || []).map(i => i.name).filter(Boolean).join(', '), minutes: null, notes: '', link: null, source: 'legacy',
  }));
  return { runs, strength };
}

/* ---------- musculação: referências e indicadores (somente dados realmente informados) ---------- */
const exKey = e => e.ex || ('nome:' + String(e.name || '').trim().toLowerCase());
/* Série realizada = marcada como feita e com carga, repetições ou tempo informados. */
const isRealSet = st => !!st && st.done && (st.reps != null || st.load != null || st.sec != null);
/* Última execução de um exercício, série a série: cada série é comparada com a de mesma
   posição e natureza (aquecimento com aquecimento, feeder com feeder, trabalho com trabalho). */
const setGroup = st => isPrepSet(st) ? st.type : 'work';
function previousSets(state, key, beforeDate) {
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
const previousFor = (prev, sets, si) => prev ? prev[setGroup(sets[si])][sets.slice(0, si).filter(x => setGroup(x) === setGroup(sets[si])).length] || null : null;
function exerciseHistory(state, key) {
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
function loggedExercises(state) {
  const m = new Map();
  for (const r of state.strength) for (const e of r.log || []) if (e.sets.some(st => isRealSet(st) && !isPrepSet(st))) m.set(exKey(e), e.name);
  return [...m].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
function personalRecords(state) {
  return loggedExercises(state).map(({ key, name }) => {
    let best = null;
    for (const r of state.strength) for (const e of r.log || []) if (exKey(e) === key) for (const st of e.sets) {
      if (!isRealSet(st) || isPrepSet(st) || st.load == null) continue;
      if (!best || st.load > best.load || (st.load === best.load && (st.reps || 0) > (best.reps || 0))) best = { load: st.load, reps: st.reps, date: r.date };
    }
    return best ? { key, name, ...best } : null;
  }).filter(Boolean).sort((a, b) => a.date < b.date ? 1 : -1);
}
const realSetsIn = (state, from, to) => strengthIn(state, from, to).reduce((n, r) => n + (r.log || []).reduce((m, e) => m + e.sets.filter(st => isRealSet(st) && !isPrepSet(st)).length, 0), 0);

/* ---------- widget ----------
   Roda no app Scriptable (iPhone). Lê e grava o mesmo registro do dia que o Hybrid usa
   na nuvem, com a conta do próprio usuário. A senha nunca é guardada: só a sessão, no
   Keychain do iPhone. */
const SESSION = 'hybrid-widget-session';
const fm = FileManager.local();
const DIR = fm.joinPath(fm.documentsDirectory(), 'hybrid-widget');
const QUEUE = fm.joinPath(DIR, 'fila');
const CACHE = fm.joinPath(DIR, 'dados.json');
if (!fm.fileExists(QUEUE)) fm.createDirectory(QUEUE, true);

class Offline extends Error {}
class SignedOut extends Error {}

/* ---------- rede ---------- */
async function http(method, path, { token, body, prefer } = {}) {
  const r = new Request(SUPABASE_URL + path);
  r.method = method;
  r.timeoutInterval = 8;
  r.headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(prefer ? { Prefer: prefer } : {}) };
  if (body !== undefined) r.body = JSON.stringify(body);
  let text;
  try { text = await r.loadString(); } catch (e) { throw new Offline(String(e)); }
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* resposta sem JSON */ }
  return { status: r.response.statusCode, data };
}
const keep = d => Keychain.set(SESSION, JSON.stringify({ access: d.access_token, refresh: d.refresh_token, exp: Date.now() + d.expires_in * 1000, user: d.user.id }));
async function signIn(email, password) {
  const r = await http('POST', '/auth/v1/token?grant_type=password', { body: { email, password } });
  if (r.status === 200) { keep(r.data); return true; }
  if (r.status === 400 || r.status === 401) return false;
  throw new Offline('HTTP ' + r.status);
}
async function session() {
  if (!Keychain.contains(SESSION)) throw new SignedOut();
  const s = JSON.parse(Keychain.get(SESSION));
  if (s.exp > Date.now() + 60000) return s;
  const r = await http('POST', '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s.refresh } });
  if (r.status === 200) { keep(r.data); return JSON.parse(Keychain.get(SESSION)); }
  if (r.status === 400 || r.status === 401 || r.status === 403) {
    // Outra cópia do widget pode ter renovado a sessão neste instante.
    const now = Keychain.contains(SESSION) ? JSON.parse(Keychain.get(SESSION)) : null;
    if (now && now.refresh !== s.refresh) return now;
    if (now) Keychain.remove(SESSION);
    throw new SignedOut();
  }
  throw new Offline('HTTP ' + r.status);
}
const TABLE = '/rest/v1/pp_records';
const q = encodeURIComponent;
async function rest(s, method, query, opt = {}) {
  const r = await http(method, TABLE + query, { token: s.access, ...opt });
  if (r.status === 401) throw new Offline('HTTP 401');
  return r;
}
async function select(s, query) {
  const r = await rest(s, 'GET', '?select=store,id,data,deleted,client_updated_at&' + query);
  if (r.status !== 200 || !Array.isArray(r.data)) throw new Offline('HTTP ' + r.status);
  return r.data;
}

/* ---------- dados ---------- */
/* Planejamento e registro do dia, no mesmo formato que o model.js do Hybrid espera. */
async function fetchDay(s, date) {
  const rows = await select(s, `or=(and(store.eq.kv,id.in.(versions,settings)),store.eq.layers,and(store.eq.days,id.eq.${date}))`);
  const live = rows.filter(r => !r.deleted && r.data), kv = id => (live.find(r => r.store === 'kv' && r.id === id) || { data: {} }).data.value;
  const row = rows.find(r => r.store === 'days');
  return {
    date,
    versions: (kv('versions') || []).map(v => ({ from: v.from, plan: normalizePlan(v.plan) })),
    layers: live.filter(r => r.store === 'layers').map(r => r.data),
    buttons: ((kv('settings') || {}).waterButtons || [250, 500]).slice(0, 2),
    day: row && !row.deleted ? row.data : null,
    stamp: row ? row.client_updated_at : null,
  };
}
const viewOf = d => dayView({ versions: d.versions, layers: d.layers, days: d.day ? { [d.date]: d.day } : {} }, d.date);
const recOf = d => { const { recorded, ...rec } = viewOf(d); return JSON.parse(JSON.stringify(rec)); };

/* Aplica um toque. O mesmo toque aplicado duas vezes não muda nada na segunda. */
function apply(rec, op) {
  if (op.ml) { if (!(rec.waterOps || []).some(o => o.id === op.id)) waterOp(rec, op.id, op.ml); return; }
  if (rec.items.some(i => i.id === op.item) && markedAt(rec, op.item) < op.at) markDone(rec, op.item, op.on, op.at);
}

/* Cada toque vira um arquivo e só sai da fila depois de chegar à nuvem. */
const pending = () => fm.listContents(QUEUE).filter(f => f.endsWith('.json')).sort().map(f => { try { return JSON.parse(fm.readString(fm.joinPath(QUEUE, f))); } catch { return null; } }).filter(Boolean);
const enqueue = op => fm.writeString(fm.joinPath(QUEUE, op.id + '.json'), JSON.stringify(op));
const dequeue = op => { const p = fm.joinPath(QUEUE, op.id + '.json'); if (fm.fileExists(p)) fm.remove(p); };

/* Treino marcado também aparece no histórico, como quando é marcado no app. */
async function linkTraining(s, rec, op) {
  const item = rec.items.find(i => i.id === op.item);
  if (!item || (item.kind !== 'run' && item.kind !== 'strength')) return;
  const store = item.kind === 'run' ? 'runs' : 'strength', link = linkKey(rec.date, item.id);
  const found = await select(s, `store=eq.${store}&deleted=is.false&data-%3E%3Elink=eq.${q(link)}`);
  const on = !!rec.done[item.id];
  let row = null;
  if (on && !found.length) row = { id: 'w-' + link, data: quickRecord('w-' + link, rec.date, item), deleted: false };
  if (!on && found.length && isEmptyRecord(store, found[0].data)) row = { id: found[0].id, data: null, deleted: true };
  if (!row) return;
  const r = await rest(s, 'POST', '?on_conflict=user_id,store,id', { prefer: 'resolution=merge-duplicates,return=minimal', body: [{ user_id: s.user, store, client_updated_at: Date.now(), ...row }] });
  if (r.status >= 300) throw new Offline('HTTP ' + r.status);
}

/* Grava só se ninguém mudou o dia desde a leitura; se mudou, lê de novo e reaplica. */
async function flush(s, date, ops) {
  for (let i = 0; i < 4; i++) {
    const d = await fetchDay(s, date);
    if (!d.versions.length) return d;
    const rec = recOf(d);
    const before = JSON.stringify(rec);
    ops.forEach(op => apply(rec, op));
    if (JSON.stringify(rec) !== before) {
      const stamp = Math.max(Date.now(), (d.stamp || 0) + 1);
      rec._u = stamp;
      const body = { data: rec, deleted: false, client_updated_at: stamp };
      const r = d.stamp == null
        ? await rest(s, 'POST', '', { prefer: 'return=representation', body: [{ user_id: s.user, store: 'days', id: date, ...body }] })
        : await rest(s, 'PATCH', `?user_id=eq.${s.user}&store=eq.days&id=eq.${date}&client_updated_at=eq.${d.stamp}`, { prefer: 'return=representation', body });
      if (r.status === 409 || (r.status === 200 && !(r.data || []).length)) continue;
      if (r.status >= 300) throw new Offline('HTTP ' + r.status);
      d.day = rec; d.stamp = stamp;
    }
    for (const id of new Set(ops.filter(o => o.item).map(o => o.item))) await linkTraining(s, rec, { item: id });
    ops.forEach(dequeue);
    return d;
  }
  throw new Offline('conflito');
}

async function loadToday() {
  const date = today();
  let data = null, problem = '';
  try {
    const s = await session();
    const ops = pending();
    for (const old of [...new Set(ops.map(o => o.date))].filter(x => x !== date)) await flush(s, old, ops.filter(o => o.date === old));
    data = await flush(s, date, ops.filter(o => o.date === date));
    fm.writeString(CACHE, JSON.stringify(data));
  } catch (e) {
    if (e instanceof SignedOut) return { problem: 'login' };
    if (!(e instanceof Offline)) throw e;
    problem = 'offline';
    // Sem conexão: mostra o último dia conhecido com os toques que ainda vão ser enviados.
    try { data = JSON.parse(fm.readString(CACHE)); if (data.date !== date) data = { ...data, date, day: null }; } catch { return { problem }; }
  }
  const rec = recOf(data);
  pending().filter(o => o.date === date).forEach(op => apply(rec, op));
  return { rec, buttons: data.buttons, empty: !data.versions.length, problem };
}

/* ---------- desenho ---------- */
const INK = Color.dynamic(new Color('#0f1216'), new Color('#f1f3f6')), GRAY = Color.dynamic(new Color('#6b7280'), new Color('#9aa3b0'));
const GREEN = Color.dynamic(new Color('#12843c'), new Color('#4ade80')), BLUE = Color.dynamic(new Color('#0b84c6'), new Color('#5bb8ec'));
const label = (box, s, font, color = INK) => { const t = box.addText(s); t.font = font; t.textColor = color; t.lineLimit = 1; t.minimumScaleFactor = 0.7; return t; };
const row = box => { const s = box.addStack(); s.layoutHorizontally(); s.centerAlignContent(); return s; };

/* Nome curto para os tamanhos pequeno e médio: a chave ocupa boa parte da linha. */
const short = i => i.kind === 'run' ? 'Corrida' : i.title.replace(/\s*\(.*\)\s*$/, '').replace(/^Café da manhã$/i, 'Café') || i.title;

function summary(m) {
  const { rec } = m, water = rec.waterGoal > 0, full = (rec.water || 0) >= rec.waterGoal;
  // Mesma ordem da tela Hoje; na lista curta, o que falta vem primeiro.
  const items = SECTION_ORDER.flatMap(k => rec.items.filter(i => i.kind === k));
  const open = items.filter(i => !rec.done[i.id]);
  const left = open.length + (water && !full ? 1 : 0);
  return { items, open, water, left, total: items.length + (water ? 1 : 0), title: left ? (left === 1 ? 'Falta 1' : 'Faltam ' + left) : 'Tudo feito', waterText: `${liters(rec.water)}/${liters(rec.waterGoal)} L` };
}
function draw(m, family) {
  const w = new ListWidget();
  const lock = family.startsWith('accessory');
  if (!lock) { w.backgroundColor = Color.dynamic(new Color('#ffffff'), new Color('#14171b')); w.setPadding(family === 'medium' ? 10 : 14, 16, family === 'medium' ? 10 : 12, 16); }
  const next = new Date(); next.setHours(24, 0, 5, 0);
  w.refreshAfterDate = new Date(Math.min(Date.now() + 15 * 60000, next.getTime()));
  const say = m.problem === 'login' ? 'Abra o Scriptable e entre na conta' : !m.rec ? 'Sem conexão' : m.empty ? 'Sincronize o Hybrid primeiro' : '';
  if (say) { label(w, 'Hybrid', Font.boldSystemFont(15)); const t = w.addText(say); t.font = Font.systemFont(13); if (!lock) { t.textColor = GRAY; w.addSpacer(); w.addRefreshButton('Atualizar'); } return w; }
  const s = summary(m);
  if (!s.total) { label(w, 'Hoje', Font.boldSystemFont(15)); label(w, 'Nada planejado', Font.systemFont(13), lock ? undefined : GRAY); return w; }
  const nextItem = s.open[0], nextText = nextItem ? short(nextItem) : s.left ? 'Água ' + s.waterText : '';
  if (lock) {
    if (family === 'accessoryInline') { w.addText(s.title + (nextText ? ' · ' + nextText : '')); return w; }
    if (family === 'accessoryCircular') { w.addAccessoryWidgetBackground = true; const t = w.addText(s.left ? String(s.left) : 'OK'); t.font = Font.boldSystemFont(22); t.centerAlignText(); return w; }
    const a = w.addText(s.title); a.font = Font.boldSystemFont(15); if (nextText) { const b = w.addText(nextText); b.font = Font.systemFont(14); b.lineLimit = 1; }
    return w;
  }
  const tick = (box, i, title = i.title) => box.addToggle(title, !!m.rec.done[i.id], { id: `t|${m.rec.date}|${i.id}` });
  const drink = (box, ml) => box.addButton((ml < 0 ? '−' : '+') + Math.abs(ml) + ' ml', { id: `w|${m.rec.date}|${ml}` });
  const big = m.buttons[m.buttons.length - 1] || 500;
  const note = m.problem ? 'sem conexão' : '';

  if (family === 'small') {
    label(w, note || 'Hoje', Font.systemFont(13), GRAY);
    label(w, s.title, Font.boldSystemFont(24), s.left ? INK : GREEN);
    w.addSpacer();
    if (nextItem) { label(w, [short(nextItem), nextItem.time].filter(Boolean).join(' · '), Font.systemFont(13), GRAY); tick(w, nextItem, 'Feito'); }
    else if (s.left) { label(w, s.waterText, Font.systemFont(13), BLUE); drink(w, big); }
    return w;
  }
  const head = row(w);
  label(head, s.title, Font.boldSystemFont(family === 'medium' ? 18 : 24), s.left ? INK : GREEN);
  if (note) { head.addSpacer(6); label(head, note, Font.systemFont(12), GRAY); }
  head.addSpacer();
  if (s.water) { label(head, s.waterText, Font.systemFont(13), BLUE); if (family === 'medium') { head.addSpacer(8); drink(head, big); } }
  w.addSpacer(family === 'medium' ? 4 : 6);
  const max = family === 'medium' ? 6 : 7, list = s.items.length > max ? [...s.open, ...s.items.filter(i => m.rec.done[i.id])].slice(0, max) : s.items;
  if (family === 'medium') {
    const cols = row(w); cols.topAlignContent();
    const half = Math.ceil(list.length / 2);
    [list.slice(0, half), list.slice(half)].forEach((part, k) => { if (k) cols.addSpacer(10); const c = cols.addStack(); c.layoutVertically(); part.forEach((i, n) => { if (n) c.addSpacer(2); tick(c, i, short(i)); }); });
  } else {
    list.forEach((i, n) => { if (n) w.addSpacer(4); tick(w, i); });
    if (s.water) { w.addSpacer(8); const r = row(w); drink(r, -big); r.addSpacer(8); m.buttons.forEach(ml => { drink(r, ml); r.addSpacer(8); }); }
  }
  w.addSpacer();
  return w;
}

/* ---------- entrada ---------- */
async function login() {
  for (;;) {
    const a = new Alert();
    a.title = 'Entrar no Hybrid';
    a.message = 'Use o mesmo e-mail e senha da sincronização do Hybrid. A senha não fica guardada.';
    a.addTextField('E-mail'); a.addSecureTextField('Senha');
    a.addAction('Entrar'); a.addCancelAction('Cancelar');
    if (await a.presentAlert() === -1) return false;
    let msg = 'E-mail ou senha incorretos.';
    try { if (await signIn(a.textFieldValue(0).trim(), a.textFieldValue(1))) return true; } catch { msg = 'Sem conexão. Tente de novo.'; }
    const x = new Alert(); x.title = msg; x.addAction('OK'); await x.presentAlert();
  }
}
function onTap(action) {
  const [kind, date, value] = [action.id.slice(0, 1), action.id.slice(2, 12), action.id.slice(13)];
  const at = Date.now(), id = at + '-' + Math.random().toString(36).slice(2, 8);
  if (kind === 't') enqueue({ id, date, at, item: value, on: !!action.isOn });
  if (kind === 'w' && +value) enqueue({ id, date, at, ml: +value });
}
async function main() {
  if (config.runsInWidget) {
    if (args.widgetAction) onTap(args.widgetAction);
    Script.setWidget(draw(await loadToday(), config.widgetFamily || 'medium'));
    return;
  }
  if (!Keychain.contains(SESSION) && !(await login())) return;
  const a = new Alert();
  a.title = 'Hybrid conectado';
  a.message = 'Agora adicione o widget do Scriptable à Tela de Início e escolha este script.';
  a.addAction('Ver o widget'); a.addDestructiveAction('Sair da conta'); a.addCancelAction('Fechar');
  const r = await a.presentAlert();
  if (r === 0) { const m = await loadToday(); await draw(m, 'medium').presentMedium(); }
  if (r === 1) { Keychain.remove(SESSION); pending().forEach(dequeue); if (fm.fileExists(CACHE)) fm.remove(CACHE); }
}
await main();

})().catch(e => {
  console.error(e);
  if (!config.runsInWidget) return;
  const w = new ListWidget(); w.addText('Hybrid: erro. Abra o Scriptable para ver.'); Script.setWidget(w);
}).then(() => Script.complete());
