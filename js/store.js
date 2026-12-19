/* Estado em memória + ações que gravam no IndexedDB.
   Toda mutação passa por aqui: grava primeiro, depois atualiza a tela. */
import * as db from './db.js';
import { today, uid, addDays } from './util.js';
import { normalizePlan, defaultPlan, withNewVersion, effectiveFrom, materialize, reapplyPlan, linkKey, findLinked, fromLegacy, latestPlan, planFor } from './model.js';

export const state = { settings: {}, meta: {}, versions: [], days: {}, runs: [], strength: [] };
const listeners = new Set();
export const subscribe = fn => listeners.add(fn);
const emit = () => listeners.forEach(fn => fn());
let onError = () => {};
export const setErrorHandler = fn => { onError = fn; };

export async function load() {
  const mode = await db.open();
  const [kv, days, runs, strength] = await Promise.all(['kv', 'days', 'runs', 'strength'].map(s => db.getAll(s)));
  const k = Object.fromEntries(kv.map(x => [x.key, x.value]));
  state.settings = k.settings || {};
  state.meta = k.meta || {};
  state.versions = (k.versions || []).map(v => ({ from: v.from, plan: normalizePlan(v.plan) }));
  state.days = Object.fromEntries(days.map(d => [d.date, d]));
  state.runs = runs;
  state.strength = strength;
  return mode;
}
export function reloadFrom() { return load().then(emit); }

/* Grava e, se falhar, desfaz o estado em memória e avisa. */
async function commit(ops, mutateMemory) {
  const snapshot = JSON.stringify({ d: state.days, r: state.runs, s: state.strength, v: state.versions, m: state.meta, st: state.settings });
  mutateMemory();
  emit();
  try { await db.batch(ops); }
  catch (e) {
    const s = JSON.parse(snapshot);
    Object.assign(state, { days: s.d, runs: s.r, strength: s.s, versions: s.v, meta: s.m, settings: s.st });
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
/* Volta o dia para a rotina padrão vigente naquela data (mantém marcações compatíveis). */
export function resetDay(date) {
  const rec = state.days[date];
  if (!rec) return Promise.resolve();
  const next = reapplyPlan(rec, planFor(state, date));
  const empty = !Object.keys(next.done).length && !next.water;
  if (empty && date > today()) return commit([{ store: 'days', del: date }], () => { delete state.days[date]; });
  return commit([putDay(next)], () => { state.days[date] = next; });
}
/* Aplica a rotina padrão mais recente a hoje (quando a alteração ficou para amanhã). */
export function applyLatestToToday() {
  const t = today();
  const rec = state.days[t];
  const plan = latestPlan(state);
  const versions = withNewVersion(state.versions, t, plan);
  const next = rec ? reapplyPlan(rec, plan) : null;
  const ops = [kvOp('versions', versions)];
  if (next) ops.push(putDay(next));
  return commit(ops, () => { state.versions = versions; if (next) state.days[t] = next; });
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
      ? { id: uid(), date, title: item.title, km: null, sec: null, notes: '', link, plannedKm: item.km ?? null }
      : { id: uid(), date, name: item.title, groups: [...(item.groups || [])], exercises: '', minutes: null, notes: '', link };
    extra.push({ op: { store, put: rec }, mem: () => list.push(rec) });
  }
  if (!on && existing && isEmptyRecord(store, existing)) {
    extra.push({ op: { store, del: existing.id }, mem: () => { state[store] = state[store].filter(x => x.id !== existing.id); } });
  }
  return setDone(date, item.id, on, extra).then(() => findLinked(state[store], date, item.id));
}
export const isEmptyRecord = (store, r) => store === 'runs' ? !(r.km > 0) && !(r.sec > 0) && !r.notes : !r.exercises && !(r.minutes > 0) && !r.notes;

/* ---------- backup ---------- */
export function exportData() {
  return { app: 'performance-dashboard', version: 1, exportedAt: new Date().toISOString(), settings: state.settings, meta: state.meta, versions: state.versions, days: Object.values(state.days), runs: state.runs, strength: state.strength };
}
export async function importData(data) {
  if (!data || data.app !== 'performance-dashboard' || !Array.isArray(data.versions)) throw new Error('Arquivo de backup inválido.');
  const ops = [kvOp('settings', data.settings || {}), kvOp('meta', data.meta || {}), kvOp('versions', data.versions.map(v => ({ from: v.from, plan: normalizePlan(v.plan) })))];
  for (const d of data.days || []) if (d && d.date) ops.push({ store: 'days', put: d });
  for (const r of data.runs || []) if (r && r.id) ops.push({ store: 'runs', put: r });
  for (const s of data.strength || []) if (s && s.id) ops.push({ store: 'strength', put: s });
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
export async function wipe() { await db.clearAll(); await reloadFrom(); }
export { addDays };
