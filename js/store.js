/* Estado em memória + ações que gravam no IndexedDB.
   Toda mutação passa por aqui: grava primeiro, depois atualiza a tela. */
import * as db from './db.js';
import { clearDrafts } from './draft.js';
import { today, uid, addDays } from './util.js';
import { normalizePlan, defaultPlan, withNewVersion, effectiveFrom, materialize, reapplyPlanned, plannedFor, linkKey, findLinked, fromLegacy, latestPlan, activeLayer, layerTemplates, withLayerTemplates } from './model.js';

export const state = { settings: {}, meta: {}, profile: {}, customExercises: [], versions: [], days: {}, runs: [], strength: [], measures: [], layers: [] };
const listeners = new Set();
export const subscribe = fn => listeners.add(fn);
const emit = () => listeners.forEach(fn => fn());
let onError = () => {};
export const setErrorHandler = fn => { onError = fn; };

export async function load() {
  const mode = await db.open();
  const [kv, days, runs, strength, measures, layers] = await Promise.all(['kv', 'days', 'runs', 'strength', 'measures', 'layers'].map(s => db.getAll(s)));
  const k = Object.fromEntries(kv.map(x => [x.key, x.value]));
  state.settings = k.settings || {};
  state.meta = k.meta || {};
  state.profile = k.profile || {};
  state.customExercises = k.customExercises || [];
  state.measures = measures;
  state.layers = layers;
  state.versions = (k.versions || []).map(v => ({ from: v.from, plan: normalizePlan(v.plan) }));
  state.days = Object.fromEntries(days.map(d => [d.date, d]));
  state.runs = runs;
  state.strength = strength;
  return mode;
}
export function reloadFrom() { return load().then(emit); }

/* Grava e, se falhar, desfaz o estado em memória e avisa. */
async function commit(ops, mutateMemory) {
  const snapshot = JSON.stringify({ d: state.days, r: state.runs, s: state.strength, v: state.versions, m: state.meta, st: state.settings, p: state.profile, c: state.customExercises, me: state.measures, l: state.layers });
  mutateMemory();
  emit();
  try { await db.batch(ops); }
  catch (e) {
    const s = JSON.parse(snapshot);
    Object.assign(state, { days: s.d, runs: s.r, strength: s.s, versions: s.v, meta: s.m, settings: s.st, profile: s.p, customExercises: s.c, measures: s.me, layers: s.l });
    emit();
    onError('Não foi possível salvar: ' + (e && e.message || e));
    throw e;
  }
}
const kvOp = (key, value) => ({ store: 'kv', put: { key, value } });

/* ---------- onboarding / plano ---------- */
export const isConfigured = () => state.versions.length > 0;

export function initPlan(plan = defaultPlan()) {
  const t = today();
  const versions = [{ from: t, plan: normalizePlan(plan) }];
  const meta = { ...state.meta, startDate: state.meta.startDate || t };
  return commit([kvOp('versions', versions), kvOp('meta', meta)], () => { state.versions = versions; state.meta = meta; });
}

/* Altera a rotina padrão. Dias já iniciados (e passados) não mudam. */
export function savePlan(plan) {
  const t = today();
  const from = effectiveFrom(state, t);
  const versions = withNewVersion(state.versions, from, plan);
  return commit([kvOp('versions', versions)], () => { state.versions = versions; }).then(() => from);
}

export function saveSettings(patch) {
  const settings = { ...state.settings, ...patch };
  return commit([kvOp('settings', settings)], () => { state.settings = settings; });
}
export function saveMeta(patch) {
  const meta = { ...state.meta, ...patch };
  return commit([kvOp('meta', meta)], () => { state.meta = meta; });
}

/* ---------- execução diária ---------- */
const dayRec = date => state.days[date] ? JSON.parse(JSON.stringify(state.days[date])) : materialize(state, date);
const putDay = rec => ({ store: 'days', put: rec });

export function setDone(date, itemId, on, extra = []) {
  const rec = dayRec(date);
  if (on) rec.done[itemId] = Date.now(); else delete rec.done[itemId];
  const ops = [putDay(rec), ...extra.map(x => x.op)];
  return commit(ops, () => { state.days[date] = rec; extra.forEach(x => x.mem()); });
}

export function addWater(date, ml) {
  const rec = dayRec(date);
  rec.water = Math.max(0, Math.round((rec.water || 0) + ml));
  return commit([putDay(rec)], () => { state.days[date] = rec; });
}
export function setWater(date, ml) {
  const rec = dayRec(date);
  rec.water = Math.max(0, Math.round(ml));
  return commit([putDay(rec)], () => { state.days[date] = rec; });
}

/* Alteração pontual: substitui os itens/meta de água apenas deste dia. */
export function saveDayOverride(date, items, waterGoal) {
  const rec = dayRec(date);
  const ids = new Set(items.map(i => i.id));
  rec.items = items;
  rec.done = Object.fromEntries(Object.entries(rec.done).filter(([k]) => ids.has(k)));
  rec.waterGoal = waterGoal;
  rec.custom = true;
  return commit([putDay(rec)], () => { state.days[date] = rec; });
}
/* Move uma atividade planejada de um dia para outro (só esses dois dias mudam, no mesmo lote). */
export function moveItem(from, to, itemId) {
  const a = dayRec(from), b = dayRec(to);
  const it = a.items.find(i => i.id === itemId);
  if (!it || a.done[itemId] || b.items.some(i => i.id === itemId)) return Promise.reject(new Error('Este treino não pode ser movido.'));
  a.items = a.items.filter(i => i.id !== itemId);
  b.items.push(it);
  if (a.notes && a.notes[itemId]) { b.notes = { ...(b.notes || {}), [itemId]: a.notes[itemId] }; delete a.notes[itemId]; }
  a.custom = b.custom = true;
  return commit([putDay(a), putDay(b)], () => { state.days[from] = a; state.days[to] = b; }).then(() => it);
}
/* Volta o dia para o planejamento vigente naquela data (mantém marcações compatíveis). */
export function resetDay(date) {
  const rec = state.days[date];
  if (!rec) return Promise.resolve();
  const next = reapplyPlanned(rec, plannedFor({ ...state, days: {} }, date));
  const empty = !Object.keys(next.done).length && !next.water;
  if (empty && date > today()) return commit([{ store: 'days', del: date }], () => { delete state.days[date]; });
  return commit([putDay(next)], () => { state.days[date] = next; });
}
/* Aplica a rotina padrão mais recente a hoje (quando a alteração ficou para amanhã). */
export function applyLatestToToday() {
  const t = today();
  const rec = state.days[t];
  const versions = withNewVersion(state.versions, t, latestPlan(state));
  const sim = { ...state, versions, days: {} };
  const next = rec ? reapplyPlanned(rec, plannedFor(sim, t)) : null;
  const ops = [kvOp('versions', versions)];
  if (next) ops.push(putDay(next));
  return commit(ops, () => { state.versions = versions; if (next) state.days[t] = next; });
}
/* Observação opcional de execução (ex.: refeição) */
export function setNote(date, itemId, text) {
  const rec = dayRec(date);
  rec.notes = { ...(rec.notes || {}) };
  if (text) rec.notes[itemId] = text; else delete rec.notes[itemId];
  return commit([putDay(rec)], () => { state.days[date] = rec; });
}

/* ---------- fontes editáveis do planejamento ----------
   Edição manual atua sobre o que está valendo a partir da data efetiva:
   a camada importada que cobre essa data (gera uma nova camada "edit", preservando o passado)
   ou a rotina semanal (gera uma nova versão). */
const PLAN_KEY = { meal: 'meals', strength: 'strength', run: 'runs', habit: 'habits' };
export function sourceFor(mod) {
  const from = effectiveFrom(state, today());
  const layer = activeLayer(state, from, mod);
  return { from, layer };
}
export function templatesFor(mod) {
  const { layer } = sourceFor(mod);
  if (layer) return layerTemplates(layer.modules[mod]);
  return JSON.parse(JSON.stringify(latestPlan(state)[PLAN_KEY[mod]]));
}
function layerCopy(layer, from, mod, modData) {
  return { ...JSON.parse(JSON.stringify(layer)), id: uid(), source: 'edit', parent: layer.id, from: from > layer.from ? from : layer.from, createdAt: Math.max(Date.now(), ...(state.layers || []).map(l => (l.createdAt || 0) + 1)), modules: { [mod]: modData } };
}
export async function saveTemplates(mod, items) {
  const { from, layer } = sourceFor(mod);
  if (layer) {
    const L = layerCopy(layer, from, mod, withLayerTemplates(layer.modules[mod], normalizePlan({ [PLAN_KEY[mod]]: items })[PLAN_KEY[mod]]));
    await commit([{ store: 'layers', put: L }], () => { state.layers.push(L); });
    return { from: L.from, layer: true };
  }
  const plan = JSON.parse(JSON.stringify(latestPlan(state)));
  plan[PLAN_KEY[mod]] = items;
  return { from: await savePlan(plan), layer: false };
}
export function waterGoalNow() {
  const { from, layer } = sourceFor('water');
  if (layer) { const p = plannedFor(state, from); return p.waterGoal / 1000; }
  return latestPlan(state).waterGoal;
}
export async function saveWaterGoal(liters) {
  const { from, layer } = sourceFor('water');
  if (layer) {
    const id = layer.planId + ':water:manual';
    const m = layer.modules.water;
    const week = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, liters > 0 ? [id] : []]));
    const L = layerCopy(layer, from, 'water', { templates: [...m.templates.filter(t => t.id !== id), { id, ml: Math.round(liters * 1000), note: '' }], week, exceptions: m.exceptions });
    await commit([{ store: 'layers', put: L }], () => { state.layers.push(L); });
    return L.from;
  }
  const plan = JSON.parse(JSON.stringify(latestPlan(state)));
  plan.waterGoal = liters;
  return savePlan(plan);
}

/* ---------- importação do planejamento (protocolo v1.0) ---------- */
export function applyImport(layer) {
  return commit([{ store: 'layers', put: layer }], () => { state.layers.push(layer); });
}
/* Encerra uma camada em uma data (o passado coberto por ela permanece igual). */
export function endLayer(id, to) {
  const l = state.layers.find(x => x.id === id);
  if (!l) return Promise.resolve();
  const next = { ...l, to };
  return commit([{ store: 'layers', put: next }], () => { state.layers = state.layers.map(x => x.id === id ? next : x); });
}
export function removeLayer(id) {
  return commit([{ store: 'layers', del: id }], () => { state.layers = state.layers.filter(l => l.id !== id); });
}

/* ---------- perfil, medidas e exercícios personalizados ---------- */
export function saveProfile(patch) {
  const profile = { ...state.profile, ...patch };
  return commit([kvOp('profile', profile)], () => { state.profile = profile; });
}
export function saveMeasure(m) {
  const rec = { ...m, id: m.id || uid() };
  return commit([{ store: 'measures', put: rec }], () => { const i = state.measures.findIndex(x => x.id === rec.id); if (i >= 0) state.measures[i] = rec; else state.measures.push(rec); });
}
export function deleteMeasure(id) {
  const old = state.measures.find(x => x.id === id);
  return commit([{ store: 'measures', del: id }], () => { state.measures = state.measures.filter(x => x.id !== id); }).then(() => old);
}
export function saveCustomExercise(ex) {
  const list = [...state.customExercises];
  const rec = { ...ex, id: ex.id || 'HYB-PERS-' + uid().slice(0, 8).toUpperCase() };
  const i = list.findIndex(x => x.id === rec.id);
  if (i >= 0) list[i] = rec; else list.push(rec);
  return commit([kvOp('customExercises', list)], () => { state.customExercises = list; }).then(() => rec);
}

/* ---------- corridas e musculação (histórico) ---------- */
const LIST = { runs: 'runs', strength: 'strength' };

/* Salva um registro; se vinculado a um item planejado, marca o item como concluído
   no mesmo lote (atômico) e garante um único registro por vínculo. */
export function saveRecord(store, rec, { markDone = true } = {}) {
  const list = state[LIST[store]];
  rec = { ...rec, id: rec.id || uid() };
  if (rec.link) {
    const dup = list.find(x => x.link === rec.link && x.id !== rec.id);
    if (dup) rec.id = dup.id; // reaproveita: nunca duplica
  }
  const ops = [{ store, put: rec }];
  let dayMem = () => {};
  if (rec.link && markDone) {
    const [date, itemId] = rec.link.split('|');
    const d = dayRec(date);
    if (d.items.some(i => i.id === itemId)) {
      if (!d.done[itemId]) d.done[itemId] = Date.now();
      ops.push(putDay(d));
      dayMem = () => { state.days[date] = d; };
    }
  }
  return commit(ops, () => {
    const i = list.findIndex(x => x.id === rec.id);
    if (i >= 0) list[i] = rec; else list.push(rec);
    dayMem();
  }).then(() => rec);
}

export function deleteRecord(store, id, { unmark = true } = {}) {
  const list = state[LIST[store]];
  const rec = list.find(x => x.id === id);
  if (!rec) return Promise.resolve();
  const ops = [{ store, del: id }];
  let dayMem = () => {};
  if (rec.link && unmark) {
    const [date, itemId] = rec.link.split('|');
    if (state.days[date] && state.days[date].done[itemId]) {
      const d = dayRec(date); delete d.done[itemId];
      ops.push(putDay(d)); dayMem = () => { state.days[date] = d; };
    }
  }
  return commit(ops, () => { state[LIST[store]] = list.filter(x => x.id !== id); dayMem(); }).then(() => rec);
}
export function restoreRecord(store, rec) { return saveRecord(store, rec); }

/* Marca/desmarca um treino planejado. Ao marcar, cria o registro vinculado
   (sem dados obrigatórios). Ao desmarcar, remove o registro somente se ele
   ainda não tiver dados preenchidos. */
export function toggleTraining(date, item, on) {
  const store = item.kind === 'run' ? 'runs' : 'strength';
  const list = state[store];
  const link = linkKey(date, item.id);
  const existing = findLinked(list, date, item.id);
  const extra = [];
  if (on && !existing) {
    const rec = store === 'runs'
      ? { id: uid(), date, title: item.title, type: item.type || null, km: null, sec: null, hr: null, rpe: null, notes: '', link, plannedKm: item.km ?? null, plannedPace: item.pace ?? null, quick: true }
      : { id: uid(), date, name: item.title, groups: [...(item.groups || [])], exercises: '', log: null, minutes: null, notes: '', link, quick: true };
    extra.push({ op: { store, put: rec }, mem: () => list.push(rec) });
  }
  if (!on && existing && isEmptyRecord(store, existing)) {
    extra.push({ op: { store, del: existing.id }, mem: () => { state[store] = state[store].filter(x => x.id !== existing.id); } });
  }
  return setDone(date, item.id, on, extra).then(() => findLinked(state[store], date, item.id));
}
export const isEmptyRecord = (store, r) => store === 'runs' ? !(r.km > 0) && !(r.sec > 0) && !r.notes && r.hr == null && r.rpe == null : !r.exercises && !(r.minutes > 0) && !r.notes && !(r.log && r.log.some(e => e.sets.some(st => st.done || st.reps != null || st.load != null || st.sec != null)));

/* ---------- backup ---------- */
export function exportData() {
  return { app: 'performance-dashboard', version: 2, exportedAt: new Date().toISOString(), settings: state.settings, meta: state.meta, profile: state.profile, customExercises: state.customExercises, versions: state.versions, days: Object.values(state.days), runs: state.runs, strength: state.strength, measures: state.measures, layers: state.layers };
}
export function checkBackup(data) {
  if (!data || data.app !== 'performance-dashboard' || !Array.isArray(data.versions)) throw new Error('Arquivo de backup inválido.');
}
export async function importData(data) {
  checkBackup(data);
  const ops = [kvOp('settings', data.settings || {}), kvOp('meta', data.meta || {}), kvOp('versions', data.versions.map(v => ({ from: v.from, plan: normalizePlan(v.plan) })))];
  for (const d of data.days || []) if (d && d.date) ops.push({ store: 'days', put: d });
  for (const r of data.runs || []) if (r && r.id) ops.push({ store: 'runs', put: r });
  for (const s of data.strength || []) if (s && s.id) ops.push({ store: 'strength', put: s });
  if (data.profile) ops.push(kvOp('profile', data.profile));
  if (Array.isArray(data.customExercises)) ops.push(kvOp('customExercises', data.customExercises));
  for (const m of data.measures || []) if (m && m.id) ops.push({ store: 'measures', put: m });
  for (const l of data.layers || []) if (l && l.id) ops.push({ store: 'layers', put: l });
  await db.batch(ops);
  await reloadFrom();
}
/* Dados do app anterior: mescla por id (reimportar não duplica). */
export async function importLegacy(old) {
  const { runs, strength } = fromLegacy(old);
  const haveR = new Set(state.runs.map(r => r.id)), haveS = new Set(state.strength.map(s => s.id));
  const nr = runs.filter(r => !haveR.has(r.id)), ns = strength.filter(s => !haveS.has(s.id));
  const ops = [...nr.map(r => ({ store: 'runs', put: r })), ...ns.map(s => ({ store: 'strength', put: s }))];
  if (ops.length) await commit(ops, () => { state.runs.push(...nr); state.strength.push(...ns); });
  return { runs: nr.length, strength: ns.length };
}
export function findLegacyLocal() {
  const out = { runs: [], log: [] };
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!/^fit_c_/.test(k)) continue;
      const s = JSON.parse(localStorage.getItem(k) || 'null');
      if (s) { out.runs.push(...(s.runs || [])); out.log.push(...(s.log || [])); }
    }
  } catch { /* ignore */ }
  return out.runs.length || out.log.length ? out : null;
}
export async function wipe() { await db.clearAll(); clearDrafts(); await reloadFrom(); }
export { addDays };
