/* Reabertura automática da conexão IndexedDB (erro do Safari/iPhone:
   "Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing"). */
import { test } from 'node:test';
import assert from 'node:assert/strict';

/* IndexedDB mínimo em memória, suficiente para js/db.js. Os dados ficam no
   "servidor" e sobrevivem à troca de conexão, como no navegador. */
const server = {};
let opens = 0;
let failNextTx = null; // 'throw' (conexão fechando) | 'abort' (conexão perdida durante a transação)
const conns = [];

const later = fn => setTimeout(fn, 0);
function domError(name, message) { const e = new Error(message); e.name = name; return e; }

class FakeDB {
  constructor() { this.closed = false; this.onclose = null; this.onversionchange = null; this.objectStoreNames = { contains: n => n in server }; }
  createObjectStore(name, { keyPath }) { server[name] = { keyPath, rows: new Map() }; }
  close() { this.closed = true; }
  /* Simula o Safari fechando a conexão em segundo plano */
  browserClose() { this.closed = true; this.onclose?.(); }
  transaction(names) {
    if (this.closed || failNextTx === 'throw') {
      failNextTx = null;
      throw domError('InvalidStateError', "Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing.");
    }
    const abortIt = failNextTx === 'abort'; if (abortIt) failNextTx = null;
    const staged = [];
    const tx = {
      error: null, oncomplete: null, onerror: null, onabort: null,
      abort() { later(() => tx.onabort?.()); },
      objectStore(n) {
        const st = server[n];
        return {
          put: v => staged.push(() => st.rows.set(v[st.keyPath], structuredClone(v))),
          delete: k => staged.push(() => st.rows.delete(k)),
          clear: () => staged.push(() => st.rows.clear()),
          getAll() { const r = {}; later(() => { r.result = [...st.rows.values()].map(v => structuredClone(v)); r.onsuccess?.(); later(() => tx.oncomplete?.()); }); return r; },
        };
      },
    };
    later(() => {
      if (abortIt) { tx.error = domError('UnknownError', 'Connection to Indexed Database server lost. Refresh the page to try again'); tx.onabort?.(); return; }
      staged.forEach(f => f()); tx.oncomplete?.();
    });
    return tx;
  }
}

globalThis.indexedDB = {
  open() {
    opens++;
    const r = {};
    later(() => {
      const d = new FakeDB(); conns.push(d); r.result = d;
      if (!('outbox' in server)) r.onupgradeneeded?.();
      r.onsuccess?.();
    });
    return r;
  },
};
const listeners = {};
globalThis.addEventListener = (type, fn) => { (listeners[type] ||= []).push(fn); };
globalThis.document = { visibilityState: 'visible', addEventListener: globalThis.addEventListener };
globalThis.location = { reload() {} };

const db = await import('../js/db.js');
const last = () => conns[conns.length - 1];

test('abre em IndexedDB', async () => {
  assert.equal(await db.open(), 'idb');
  assert.equal(opens, 1);
  await db.put('kv', { key: 'a', v: 1 });
  assert.deepEqual((await db.getAll('kv')).map(x => x.v), [1]);
});

test('grava depois que o navegador fecha a conexão (evento close)', async () => {
  last().browserClose();
  await db.put('kv', { key: 'b', v: 2 });
  assert.equal(opens, 2);
  assert.deepEqual((await db.getAll('kv')).map(x => x.key).sort(), ['a', 'b']);
});

test('conexão fechando sem aviso: reabre e repete a gravação uma vez', async () => {
  last().closed = true; // fechada sem disparar onclose
  await db.batch([{ store: 'days', put: { date: '2026-12-21', done: true } }]);
  assert.equal(opens, 3);
  const days = await db.getAll('days');
  assert.equal(days.length, 1);
  // a alteração também entra na outbox para a sincronização, sem duplicar
  assert.equal((await db.outbox()).filter(e => e.k === 'days|2026-12-21').length, 1);
});

test('transação abortada por conexão perdida é repetida sem duplicar dados', async () => {
  failNextTx = 'abort';
  await db.put('runs', { id: 'r1', km: 5 });
  assert.equal(opens, 4);
  assert.deepEqual((await db.getAll('runs')).map(x => x.id), ['r1']);
});

test('leitura também reabre a conexão', async () => {
  failNextTx = 'throw';
  assert.equal((await db.getAll('runs')).length, 1);
  assert.equal(opens, 5);
});

test('repete só uma vez: se falhar de novo, o erro chega ao app', async () => {
  const before = opens;
  const proto = FakeDB.prototype.transaction;
  FakeDB.prototype.transaction = function () { throw domError('InvalidStateError', 'The database connection is closing.'); };
  await assert.rejects(db.put('kv', { key: 'c', v: 3 }), e => e.name === 'InvalidStateError');
  FakeDB.prototype.transaction = proto;
  assert.equal(opens, before + 1); // uma única reabertura
  await db.put('kv', { key: 'c', v: 3 }); // volta a funcionar
});

test('outros erros não são repetidos', async () => {
  const before = opens;
  const d = last();
  const orig = d.transaction.bind(d);
  d.transaction = () => { throw domError('QuotaExceededError', 'cheio'); };
  await assert.rejects(db.put('kv', { key: 'd' }), e => e.name === 'QuotaExceededError');
  d.transaction = orig;
  assert.equal(opens, before);
});

test('ao voltar do segundo plano, uma conexão fechada é reaberta', async () => {
  const before = opens;
  last().closed = true;
  listeners.visibilitychange.forEach(f => f());
  await new Promise(r => setTimeout(r, 5));
  assert.equal(opens, before + 1);
  assert.equal(last().closed, false);
  listeners.pageshow.forEach(f => f()); // conexão saudável: não reabre
  await new Promise(r => setTimeout(r, 5));
  assert.equal(opens, before + 1);
});

test('classifica erros de conexão fechada', () => {
  assert.ok(db.isClosedError(domError('InvalidStateError', 'The database connection is closing.')));
  assert.ok(db.isClosedError(domError('UnknownError', 'Connection to Indexed Database server lost')));
  assert.ok(!db.isClosedError(domError('QuotaExceededError', 'cheio')));
  assert.ok(!db.isClosedError(null));
});
