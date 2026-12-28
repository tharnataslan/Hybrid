/* Sincronização OPCIONAL com Supabase. O app funciona 100% sem ela.
   Modelo: cada registro local (kv, days, runs, strength, measures, layers) vira uma linha em
   public.pp_records (jsonb). Regra de conflito: vence a alteração mais recente
   (por registro). Execute supabase/schema.sql no projeto (de novo quando ele mudar). */
import * as db from './db.js';
import { state, reloadFrom, subscribe } from './store.js';
import { mergeDay } from './model.js';

const CFG = globalThis.FIT_CONFIG || {};
const TABLE = 'pp_records';
export const sync = { available: !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY), user: null, busy: false, error: '', last: null, pending: 0 };
let running = null, paused = false; // sincronização em curso; bloqueio enquanto os dados são apagados
let sb = null, clientPending = null, initPending = null, timer = 0, watching = false, notify = () => {};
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
  if (!clientPending) {
    clientPending = loadLib().then(() => {
      sb = globalThis.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pd-auth' } });
      return sb;
    }).finally(() => { clientPending = null; });
  }
  return clientPending;
}
/* Esquece até onde este aparelho já leu a nuvem; a próxima sincronização busca tudo. */
function forgetPosition() { Object.keys(localStorage).filter(k => k.startsWith('pd_sync_last_')).forEach(k => localStorage.removeItem(k)); }
const lastKey = () => 'pd_sync_last_' + sync.user.id;
/* Tipos aceitos por bancos criados com o schema.sql antigo e os incluídos depois. */
const LATER_STORES = ['measures', 'layers'];
const isOldSchema = e => (e && e.code) === '23514' || /pp_records_store_check/i.test((e && e.message) || '');
const OLD_SCHEMA = 'Treinos e dias sincronizados. Planejamentos importados e medidas aguardam a atualização do banco no Supabase (passo a passo no README).';
const friendly = e => {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/42P01|PGRST205/.test((e && e.code) || '') || /does not exist|schema cache/i.test(m)) return 'Tabela de sincronização não encontrada. Execute supabase/schema.sql no seu projeto Supabase.';
  if (/invalid login/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/already registered/i.test(m)) return 'Este e-mail já está cadastrado.';
  if (/fetch|network|load failed/i.test(m)) return 'Sem conexão com o servidor.';
  return m;
};

export function initSync() {
  if (!initPending) initPending = restoreSync();
  return initPending;
}
async function restoreSync() {
  if (!sync.available) return;
  // Só carrega a biblioteca se o usuário já ativou a sincronização antes
  if (!localStorage.getItem('pd_sync_on')) return;
  try {
    const c = await client();
    const { data, error } = await c.auth.getSession();
    if (error) throw error;
    if (data?.session && localStorage.getItem('pd_sync_on')) { set({ user: data.session.user }); await countPending(); syncNow(); }
  } catch (e) { set({ error: friendly(e) }); }
  watch();
}

export async function signIn(email, password, create = false) {
  const c = await client();
  const r = create ? await c.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } }) : await c.auth.signInWithPassword({ email, password });
  if (r.error) throw new Error(friendly(r.error));
  if (!r.data.session) return 'confirm';
  localStorage.setItem('pd_sync_on', '1');
  forgetPosition(); // ao entrar, confere a nuvem inteira: o aparelho pode ter sido apagado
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

/* ---------- apagar tudo ---------- */
export const syncEnabled = () => !!localStorage.getItem('pd_sync_on');
/* Alterações que ainda não chegaram à nuvem, depois de uma última tentativa de envio. */
export async function pendingAfterSync() {
  if (running) await running;
  await syncNow();
  await countPending();
  return sync.pending;
}
/* Apaga os dados sem que uma sincronização em curso os traga de volta.
   cloud: também esvazia os registros da conta (os outros aparelhos conectados recebem a exclusão).
   A nuvem vem primeiro: se ela falhar, nada é apagado aqui. Sem cloud, desconecta a conta,
   e os dados da nuvem voltam quando a pessoa entrar de novo. */
export async function eraseData(wipeLocal, { cloud = false } = {}) {
  paused = true;
  try {
    clearTimeout(timer);
    if (running) await running;
    if (cloud) {
      const c = await client();
      const { data, error } = await c.auth.getSession();
      if (error) throw new Error(friendly(error));
      if (!sync.user || data?.session?.user?.id !== sync.user.id) throw new Error('Sua conta foi desconectada. Entre de novo para apagar a nuvem.');
      const r = await c.from(TABLE).update({ deleted: true, data: null, client_updated_at: Date.now() }).eq('user_id', sync.user.id);
      if (r.error) throw new Error(friendly(r.error));
    } else if (syncEnabled()) await signOut();
    await wipeLocal();
    forgetPosition();
    set({ pending: 0, last: null, error: '' });
  } finally { paused = false; }
}

async function countPending() { set({ pending: (await db.outbox()).length }); }

function localRecord(store, id) {
  if (store === 'kv') { const v = { settings: state.settings, meta: state.meta, versions: state.versions, profile: state.profile, customExercises: state.customExercises }[id]; return v === undefined ? null : { key: id, value: v }; }
  if (store === 'days') return state.days[id] || null;
  return state[store].find(x => x.id === id) || null;
}
export function syncNow() {
  if (!sync.user || sync.busy || paused || !navigator.onLine) return Promise.resolve();
  return running = runSync().finally(() => { running = null; });
}
async function runSync() {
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
    const ops = [], seen = [], merged = [];
    const waiting = new Set((await db.outbox()).filter(e => e.store === 'days' && !e.deleted).map(e => String(e.id)));
    for (const r of rows) {
      if (!db.STORES[r.store]) continue;
      if (!maxTs || r.updated_at > maxTs) maxTs = r.updated_at;
      const all = caches[r.store] ||= Object.fromEntries((await db.getAll(r.store)).map(x => [x[db.STORES[r.store]], x]));
      const local = all[r.id], lu = local && (local._u || 0);
      // Dia alterado aqui e também em outro lugar (outro aparelho ou widget): soma as marcações.
      if (r.store === 'days' && local && !r.deleted && r.data && lu !== r.client_updated_at && waiting.has(String(r.id))) {
        const remote = { ...r.data, _u: r.client_updated_at };
        merged.push({ store: 'days', put: lu > r.client_updated_at ? mergeDay(local, remote) : mergeDay(remote, local) });
        continue;
      }
      if (lu !== undefined && lu >= r.client_updated_at) continue; // local é mais recente
      if (lu === undefined && r.deleted) continue;
      ops.push(r.deleted ? { store: r.store, del: r.id } : { store: r.store, put: { ...r.data, _u: r.client_updated_at } });
      seen.push({ k: r.store + '|' + r.id, _u: r.client_updated_at });
    }
    if (ops.length) {
      await db.batch(ops, { track: false });
      await db.clearOutbox(seen); // descarta pendências locais mais antigas que a versão remota
    }
    if (merged.length) await db.batch(merged); // continua pendente: a versão somada é enviada em seguida
    if (ops.length || merged.length) await reloadFrom();
    // 2) PUSH: pendências locais
    const all = await db.outbox();
    const late = e => LATER_STORES.includes(e.store);
    const push = async out => {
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
    };
    await push(all.filter(e => !late(e)));
    // Um banco ainda não atualizado recusa só estes tipos: eles ficam pendentes sem travar o resto.
    let notice = '';
    try { await push(all.filter(late)); }
    catch (e) { if (!isOldSchema(e)) throw e; notice = OLD_SCHEMA; }
    if (maxTs) localStorage.setItem(lastKey(), maxTs);
    set({ last: new Date(), error: notice });
  } catch (e) {
    if (/jwt|token/i.test(e && e.message || '')) { try { await sb.auth.refreshSession(); } catch { /* */ } }
    set({ error: friendly(e) });
  } finally {
    set({ busy: false });
    await countPending();
  }
}

/* Sessão da integração Garmin: espera a restauração inicial e não confunde
   falha de rede com logout. Nunca inicia login nem envia corridas. */
function garminAuthError(error) {
  const code = error?.code || '';
  const status = error?.status;
  if (['session_not_found', 'refresh_token_not_found', 'refresh_token_already_used', 'bad_jwt', 'invalid_jwt', 'session_expired', 'user_not_found'].includes(code)
      || error?.name === 'AuthSessionMissingError' || status === 401 || status === 403) return 'unauthorized';
  return 'auth_unavailable';
}
let garminRefresh = null;
export async function garminSession({ refresh = false } = {}) {
  if (!sync.available || !localStorage.getItem('pd_sync_on')) return { state: 'nosync' };
  try {
    await initSync();
    if (!localStorage.getItem('pd_sync_on')) return { state: 'nosync' };
    const c = await client();
    let result;
    if (refresh) {
      if (!garminRefresh) garminRefresh = c.auth.refreshSession().finally(() => { garminRefresh = null; });
      result = await garminRefresh;
    } else result = await c.auth.getSession();
    if (!localStorage.getItem('pd_sync_on')) return { state: 'nosync' };
    if (result.error) return { state: garminAuthError(result.error) };
    const session = result.data?.session;
    if (!session?.access_token || !session.user?.id) return { state: 'unauthorized' };
    if (sync.user && sync.user.id !== session.user.id) return { state: 'unauthorized' };
    return { state: 'ready', token: session.access_token };
  } catch (error) { return { state: garminAuthError(error) }; }
}
/* Compatibilidade com versões antigas do módulo Garmin durante a atualização PWA. */
export async function accessToken() {
  return (await garminSession()).token || null;
}
