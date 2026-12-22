/* Armazenamento persistente local (IndexedDB), com fallback em localStorage.
   Cada gravação é atômica (uma transação por lote) e registra a alteração na
   "outbox", usada pela sincronização opcional com a nuvem. */

const DB_NAME = 'performance-dashboard';
const DB_VERSION = 2;
/* v2: acrescenta 'measures' (medidas corporais) e 'layers' (planejamentos importados/editados).
   As stores antigas são mantidas intactas. */
export const STORES = { kv: 'key', days: 'date', runs: 'id', strength: 'id', measures: 'id', layers: 'id' };
const OUTBOX = 'outbox';

let db = null;
let mode = 'idb'; // 'idb' | 'local' | 'memory'
const mem = {};

function reqP(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

/* Mensagens para a pessoa: o que houve e o que fazer. O erro técnico fica em "cause". */
const MSG = {
  closed: 'A conexão com os dados deste aparelho caiu. Feche e abra o app e salve de novo.',
  quota: 'Falta espaço livre no aparelho. Libere espaço e salve de novo.',
  aborted: 'O aparelho interrompeu a gravação. Tente de novo; se repetir, confira o espaço livre.',
  blocked: 'O app está aberto em outra aba. Feche a outra aba e tente de novo.',
  open: 'Seus dados continuam neste aparelho, mas não foi possível abri-los agora. Tente de novo; se repetir, feche e abra o app.',
};
export function dbError(kind, cause) { const e = new Error(MSG[kind], { cause }); e.kind = kind; return e; }
const nameOf = e => (e && e.name) || '';
/* Conexão fechada (InvalidStateError) ou servidor do banco caído no Safari (UnknownError que cita
   o servidor). Um UnknownError comum é só gravação recusada: no Safari, ocorre com o disco cheio. */
export const isClosedError = e => nameOf(e) === 'InvalidStateError' || /connection is clos|database server/i.test(String((e && e.message) || ''));
function explain(e) {
  if (e && e.kind) return e;
  if (nameOf(e) === 'QuotaExceededError') return dbError('quota', e);
  if (isClosedError(e)) return dbError('closed', e);
  if (!e || ['AbortError', 'UnknownError'].includes(nameOf(e))) return dbError('aborted', e);
  return e;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const OPEN_TIMEOUT = 8000;
const RETRY_WAIT = [150, 600]; // novas tentativas quando a conexão cai ou a gravação é interrompida

function openIDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    let late = false;
    const fail = e => { late = true; clearTimeout(timer); rej(e); };
    // No iPhone a abertura pode nunca responder depois de o app ficar em segundo plano.
    const timer = setTimeout(() => fail(dbError('open')), OPEN_TIMEOUT);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const [name, keyPath] of Object.entries(STORES)) if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, { keyPath });
      if (!d.objectStoreNames.contains(OUTBOX)) d.createObjectStore(OUTBOX, { keyPath: 'k' });
    };
    r.onsuccess = () => { if (late) return r.result.close(); clearTimeout(timer); res(r.result); };
    r.onerror = () => fail(r.error);
    r.onblocked = () => fail(dbError('blocked'));
  });
}

let opening = null;
function connection() {
  if (db) return Promise.resolve(db);
  return opening ||= openIDB().then(d => {
    d.onversionchange = () => { d.close(); location.reload(); };
    d.onclose = () => { if (db === d) db = null; }; // fechada pelo navegador
    return (db = d);
  }).finally(() => { opening = null; });
}

/* Executa fn(conexão). Se a conexão caiu ou a transação foi interrompida sem motivo, reabre e
   repete. Repetir é seguro: cada lote é atômico e grava sempre os mesmos valores. */
async function withDB(fn) {
  for (let attempt = 0; ; attempt++) {
    let d = null;
    try { d = await connection(); return await fn(d); }
    catch (e) {
      const x = explain(e);
      if (attempt >= RETRY_WAIT.length || !['closed', 'aborted'].includes(x.kind)) throw x;
      if (d) { if (db === d) db = null; try { d.close(); } catch { /* já fechada */ } }
      await wait(RETRY_WAIT[attempt]);
    }
  }
}

/* localStorage fallback: um JSON por store */
const lsKey = s => 'pd_' + s;
function lsRead(s) { try { return JSON.parse(localStorage.getItem(lsKey(s)) || '{}'); } catch { return {}; } }
function lsWrite(s, obj) { localStorage.setItem(lsKey(s), JSON.stringify(obj)); }

let persistAsked = false;
/* A reserva em localStorage só vale quando o navegador não oferece IndexedDB. Uma falha ao abrir
   é informada: trocar de lugar em silêncio faria o app parecer vazio. */
export async function open() {
  let available = !!globalThis.indexedDB;
  if (available) {
    try { await withDB(async () => {}); mode = 'idb'; }
    catch (e) {
      if (nameOf(e) !== 'SecurityError') throw e.kind === 'blocked' ? e : dbError('open', e);
      available = false; // bloqueado pelas configurações do navegador
    }
  }
  if (!available) {
    try { localStorage.setItem('pd_probe', '1'); localStorage.removeItem('pd_probe'); mode = 'local'; }
    catch { mode = 'memory'; }
  }
  // Pede ao navegador para não apagar os dados automaticamente (quando suportado)
  if (!persistAsked) {
    persistAsked = true;
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch { /* opcional */ }
  }
  return mode;
}
export const storageMode = () => mode;

const keyOf = (store, v) => v[store === OUTBOX ? 'k' : STORES[store]];

/* Fila de gravações: uma por vez e na ordem dos toques, para que uma repetição nunca
   sobrescreva uma gravação mais nova. As leituras esperam as gravações já pedidas. */
let tail = Promise.resolve();
function enqueue(fn) { const p = tail.then(fn); tail = p.catch(() => {}); return p; }

function write(d, names, fn) {
  return new Promise((res, rej) => {
    const tx = d.transaction(names, 'readwrite');
    let cause = null;
    tx.oncomplete = () => res();
    tx.onerror = e => { cause ||= e.target && e.target.error; }; // o motivo real; o "abort" vem em seguida
    // Sem motivo informado: pode ser falta de espaço ou uma simples interrupção.
    tx.onabort = () => rej(tx.error || cause || dbError('aborted'));
    fn(tx);
  });
}

export async function getAll(store) {
  await tail;
  if (mode === 'idb') return withDB(d => reqP(d.transaction(store).objectStore(store).getAll()));
  const src = mode === 'local' ? lsRead(store) : (mem[store] || {});
  return Object.values(src);
}

/* ops: [{store, put: obj} | {store, del: key}]. track=false para gravações vindas da nuvem. */
export async function batch(ops, { track = true } = {}) {
  if (!ops.length) return;
  const now = Date.now();
  const full = [];
  for (const o of ops) {
    if (o.put && (track || !o.put._u)) o.put._u = now;
    full.push(o);
    if (track) {
      const id = o.put ? keyOf(o.store, o.put) : o.del;
      full.push({ store: OUTBOX, put: { k: o.store + '|' + id, store: o.store, id, deleted: !!o.del, _u: now } });
    }
  }
  if (mode === 'idb') {
    const names = [...new Set(full.map(o => o.store))];
    const copy = structuredClone(full); // o que foi pedido agora, mesmo que a gravação espere na fila
    return enqueue(() => withDB(d => write(d, names, tx => {
      for (const o of copy) {
        const st = tx.objectStore(o.store);
        if (o.put) st.put(o.put); else st.delete(o.del);
      }
    })));
  }
  const touched = {};
  for (const o of full) {
    const t = touched[o.store] ||= (mode === 'local' ? lsRead(o.store) : { ...(mem[o.store] || {}) });
    if (o.put) t[keyOf(o.store, o.put)] = JSON.parse(JSON.stringify(o.put)); else delete t[o.del];
  }
  for (const [s, obj] of Object.entries(touched)) { if (mode === 'local') { try { lsWrite(s, obj); } catch (e) { throw explain(e); } } else mem[s] = obj; }
}

export const put = (store, value, opt) => batch([{ store, put: value }], opt);
export const del = (store, key, opt) => batch([{ store, del: key }], opt);

/* Outbox (alterações pendentes de envio para a nuvem) */
export const outbox = () => getAll(OUTBOX);
export async function clearOutbox(entries) {
  // remove apenas se não houve nova alteração depois do envio
  const current = Object.fromEntries((await outbox()).map(e => [e.k, e]));
  const ops = entries.filter(e => current[e.k] && current[e.k]._u <= e._u).map(e => ({ store: OUTBOX, del: e.k }));
  if (ops.length) await batch(ops, { track: false });
}

export async function clearAll() {
  const names = [...Object.keys(STORES), OUTBOX];
  if (mode === 'idb') {
    await enqueue(() => withDB(d => write(d, names, tx => names.forEach(n => tx.objectStore(n).clear()))));
  } else names.forEach(n => mode === 'local' ? localStorage.removeItem(lsKey(n)) : delete mem[n]);
}
