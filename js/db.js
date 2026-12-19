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

function openIDB() {
  return new Promise((res, rej) => {
    if (!globalThis.indexedDB) return rej(new Error('IndexedDB indisponível'));
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const [name, keyPath] of Object.entries(STORES)) if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, { keyPath });
      if (!d.objectStoreNames.contains(OUTBOX)) d.createObjectStore(OUTBOX, { keyPath: 'k' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('Banco bloqueado por outra aba'));
  });
}

/* localStorage fallback: um JSON por store */
const lsKey = s => 'pd_' + s;
function lsRead(s) { try { return JSON.parse(localStorage.getItem(lsKey(s)) || '{}'); } catch { return {}; } }
function lsWrite(s, obj) { localStorage.setItem(lsKey(s), JSON.stringify(obj)); }

export async function open() {
  try {
    db = await openIDB();
    db.onversionchange = () => { db.close(); location.reload(); };
    mode = 'idb';
  } catch (e) {
    try { localStorage.setItem('pd_probe', '1'); localStorage.removeItem('pd_probe'); mode = 'local'; }
    catch { mode = 'memory'; }
  }
  // Pede ao navegador para não apagar os dados automaticamente (quando suportado)
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch { /* opcional */ }
  return mode;
}
export const storageMode = () => mode;

const keyOf = (store, v) => v[store === OUTBOX ? 'k' : STORES[store]];

export async function getAll(store) {
  if (mode === 'idb') return reqP(db.transaction(store).objectStore(store).getAll());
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
    await new Promise((res, rej) => {
      const tx = db.transaction(names, 'readwrite');
      for (const o of full) {
        const st = tx.objectStore(o.store);
        if (o.put) st.put(o.put); else st.delete(o.del);
      }
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error || new Error('Falha ao gravar'));
      tx.onabort = () => rej(tx.error || new Error('Gravação cancelada (armazenamento cheio?)'));
    });
    return;
  }
  const touched = {};
  for (const o of full) {
    const t = touched[o.store] ||= (mode === 'local' ? lsRead(o.store) : { ...(mem[o.store] || {}) });
    if (o.put) t[keyOf(o.store, o.put)] = JSON.parse(JSON.stringify(o.put)); else delete t[o.del];
  }
  for (const [s, obj] of Object.entries(touched)) { if (mode === 'local') lsWrite(s, obj); else mem[s] = obj; }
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
    await new Promise((res, rej) => { const tx = db.transaction(names, 'readwrite'); names.forEach(n => tx.objectStore(n).clear()); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  } else names.forEach(n => mode === 'local' ? localStorage.removeItem(lsKey(n)) : delete mem[n]);
}
