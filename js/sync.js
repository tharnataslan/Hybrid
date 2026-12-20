/* Sincronização OPCIONAL com Supabase. O app funciona 100% sem ela.
   Modelo: cada registro local (kv, days, runs, strength) vira uma linha em
   public.pp_records (jsonb). Regra de conflito: vence a alteração mais recente
   (por registro). Execute supabase/schema.sql uma vez no projeto. */
import * as db from './db.js';
import { state, reloadFrom, subscribe } from './store.js';

const CFG = globalThis.FIT_CONFIG || {};
const TABLE = 'pp_records';
export const sync = { available: !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY), user: null, busy: false, error: '', last: null, pending: 0 };
let sb = null, timer = 0, watching = false, notify = () => {};
function watch() {
  if (watching) return;
  watching = true;
  subscribe(() => { clearTimeout(timer); if (sync.user) timer = setTimeout(syncNow, 2500); });
  addEventListener('online', () => sync.user && syncNow());
  document.addEventListener('visibilitychange', () => { if (!document.hidden && sync.user) syncNow(); });
}
export const onSyncChange = fn => { notify = fn; };
const set = patch => { Object.assign(sync, patch); notify(); };

function loadLib() {
  if (globalThis.supabase) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/vendor/supabase.js'; s.onload = res; s.onerror = () => rej(new Error('Não foi possível carregar a biblioteca de sincronização.')); document.head.appendChild(s); });
}
async function client() {
  if (sb) return sb;
  await loadLib();
  sb = globalThis.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pd-auth' } });
  return sb;
}
const lastKey = () => 'pd_sync_last_' + sync.user.id;
const friendly = e => {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/pp_records|42P01|PGRST205|does not exist|schema cache/i.test(m)) return 'Tabela de sincronização não encontrada. Execute supabase/schema.sql no seu projeto Supabase.';
  if (/invalid login/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/already registered/i.test(m)) return 'Este e-mail já está cadastrado.';
  if (/fetch|network|load failed/i.test(m)) return 'Sem conexão com o servidor.';
  return m;
};

export async function initSync() {
  if (!sync.available) return;
  // Só carrega a biblioteca se o usuário já ativou a sincronização antes
  if (!localStorage.getItem('pd_sync_on')) return;
  try {
    const c = await client();
    const { data } = await c.auth.getSession();
    if (data.session) { set({ user: data.session.user }); await countPending(); syncNow(); }
  } catch (e) { set({ error: friendly(e) }); }
  watch();
}

export async function signIn(email, password, create = false) {
  const c = await client();
  const r = create ? await c.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } }) : await c.auth.signInWithPassword({ email, password });
  if (r.error) throw new Error(friendly(r.error));
  if (!r.data.session) return 'confirm';
  localStorage.setItem('pd_sync_on', '1');
  set({ user: r.data.session.user, error: '' });
  watch();
  await syncNow();
  return 'ok';
}
export async function signOut() {
  if (sb) await sb.auth.signOut();
  localStorage.removeItem('pd_sync_on');
  set({ user: null, error: '', last: null });
}

async function countPending() { set({ pending: (await db.outbox()).length }); }

function localRecord(store, id) {
  if (store === 'kv') { const v = { settings: state.settings, meta: state.meta, versions: state.versions, profile: state.profile, customExercises: state.customExercises }[id]; return v === undefined ? null : { key: id, value: v }; }
  if (store === 'days') return state.days[id] || null;
  return state[store].find(x => x.id === id) || null;
}
export async function syncNow() {
  if (!sync.user || sync.busy || !navigator.onLine) return;
  set({ busy: true, error: '' });
  try {
    const c = await client();
    // 1) PULL: alterações remotas desde a última sincronização (com folga de 2 min)
    const since = localStorage.getItem(lastKey());
    const from = since ? new Date(new Date(since).getTime() - 120000).toISOString() : '1970-01-01T00:00:00Z';
    let rows = [], page = 0, maxTs = since;
    for (;;) {
      const { data, error } = await c.from(TABLE).select('store,id,data,deleted,client_updated_at,updated_at').gte('updated_at', from).order('updated_at').range(page * 1000, page * 1000 + 999);
      if (error) throw error;
      rows = rows.concat(data);
      if (data.length < 1000) break;
      page++;
    }
    const caches = {};
    const ops = [], seen = [];
    for (const r of rows) {
      if (!db.STORES[r.store]) continue;
      if (!maxTs || r.updated_at > maxTs) maxTs = r.updated_at;
      const all = caches[r.store] ||= Object.fromEntries((await db.getAll(r.store)).map(x => [x[db.STORES[r.store]], x._u || 0]));
      const lu = all[r.id];
      if (lu !== undefined && lu >= r.client_updated_at) continue; // local é mais recente
      if (lu === undefined && r.deleted) continue;
      ops.push(r.deleted ? { store: r.store, del: r.id } : { store: r.store, put: { ...r.data, _u: r.client_updated_at } });
      seen.push({ k: r.store + '|' + r.id, _u: r.client_updated_at });
    }
    if (ops.length) {
      await db.batch(ops, { track: false });
      await db.clearOutbox(seen); // descarta pendências locais mais antigas que a versão remota
      await reloadFrom();
    }
    // 2) PUSH: pendências locais
    const out = await db.outbox();
    for (let i = 0; i < out.length; i += 200) {
      const chunk = out.slice(i, i + 200);
      const payload = [];
      for (const e of chunk) {
        const rec = e.deleted ? null : localRecord(e.store, e.id);
        payload.push({ user_id: sync.user.id, store: e.store, id: String(e.id), data: rec ? JSON.parse(JSON.stringify(rec)) : null, deleted: !rec, client_updated_at: e._u });
      }
      const { error } = await c.from(TABLE).upsert(payload, { onConflict: 'user_id,store,id' });
      if (error) throw error;
      await db.clearOutbox(chunk);
    }
    if (maxTs) localStorage.setItem(lastKey(), maxTs);
    set({ last: new Date() });
  } catch (e) {
    if (/jwt|token/i.test(e && e.message || '')) { try { await sb.auth.refreshSession(); } catch { /* */ } }
    set({ error: friendly(e) });
  } finally {
    set({ busy: false });
    await countPending();
  }
}

/* Importa corridas e treinos das tabelas do app anterior (Fitness Tracker). */
export async function fetchLegacyCloud() {
  const c = await client();
  const get = async t => { const { data, error } = await c.from(t).select('*'); if (error) throw new Error(friendly(error)); return data; };
  const [runs, logs, items] = await Promise.all([get('runs'), get('workout_logs'), get('workout_log_items').catch(() => [])]);
  return {
    runs: runs.map(r => ({ id: r.id, date: r.run_date, km: r.km, sec: r.duration_s, type: r.run_type, notes: r.notes })),
    log: logs.map(l => ({ id: l.id, date: l.log_date, split: l.split_name, items: items.filter(i => i.log_id === l.id).map(i => ({ name: i.name })) })),
  };
}

/* Token da sessão atual (usado só pela integração Garmin opcional, para o servidor validar quem chama).
   Não carrega a biblioteca nem inicia login: sem sincronização ativa, retorna null. */
export async function accessToken() {
  if (!sync.user || !sb) return null;
  const { data } = await sb.auth.getSession();
  return (data && data.session && data.session.access_token) || null;
}
