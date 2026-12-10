/**
 * Small in-memory IndexedDB double for the handwritten intake queue tests (#2756).
 *
 * Supports what src/services/handwrittenIntakeSecureQueue.js uses: open with an upgrade,
 * objectStoreNames.contains, createObjectStore({ keyPath: 'id' }), transactions with get,
 * getAll, put and delete, oncomplete/onerror, close, onversionchange and deleteDatabase.
 * Values are structured-cloned like a browser does (CryptoKey objects included). Writes
 * are applied when the transaction completes, all together. `failNextWrite` makes the next
 * readwrite transaction fail, like a full disk. Test use only.
 */
const later = (fn) => setTimeout(fn, 0);

export function createFakeIndexedDB() {
  const databases = new Map();

  function makeConnection(record) {
    const db = {
      closed: false,
      onversionchange: null,
      objectStoreNames: { contains: (name) => record.stores.has(name) },
      createObjectStore(name) {
        record.stores.set(name, new Map());
        return {};
      },
      close() {
        db.closed = true;
      },
      transaction(storeNames, mode = 'readonly') {
        if (db.closed) throw new Error('InvalidStateError: the connection is closed');
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        for (const name of names) if (!record.stores.has(name)) throw new Error(`NotFoundError: ${name}`);
        const staged = [];
        let pending = 0;
        let finished = false;
        const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
        const finish = () => {
          if (pending > 0 || finished) return;
          finished = true;
          later(() => {
            if (mode === 'readwrite' && factory.failNextWrite) {
              factory.failNextWrite = false;
              tx.error = new Error('QuotaExceededError');
              if (tx.onerror) tx.onerror();
              return;
            }
            for (const apply of staged) apply();
            if (tx.oncomplete) tx.oncomplete();
          });
        };
        tx.objectStore = (name) => {
          const store = record.stores.get(name);
          const request = (produce) => {
            const req = { result: undefined, error: null, onsuccess: null, onerror: null };
            pending += 1;
            later(() => {
              req.result = produce();
              pending -= 1;
              if (req.onsuccess) req.onsuccess();
              finish();
            });
            return req;
          };
          const writable = () => {
            if (mode !== 'readwrite') throw new Error('ReadOnlyError');
          };
          return {
            get: (id) => request(() => (store.has(id) ? structuredClone(store.get(id)) : undefined)),
            getAll: () => request(() => [...store.values()].map((v) => structuredClone(v))),
            put: (value) => {
              writable();
              const copy = structuredClone(value);
              staged.push(() => store.set(copy.id, copy));
              return request(() => copy.id);
            },
            delete: (id) => {
              writable();
              staged.push(() => store.delete(id));
              return request(() => undefined);
            },
          };
        };
        later(finish);
        return tx;
      },
    };
    record.connections.push(db);
    return db;
  }

  const factory = {
    failNextWrite: false,
    databases,
    open(name, version = 1) {
      const req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
      later(() => {
        let record = databases.get(name);
        if (!record) {
          record = { version: 0, stores: new Map(), connections: [] };
          databases.set(name, record);
        }
        const db = makeConnection(record);
        req.result = db;
        if (version > record.version) {
          if (req.onupgradeneeded) req.onupgradeneeded({ oldVersion: record.version, newVersion: version });
          record.version = version;
        }
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
    deleteDatabase(name) {
      const req = { result: undefined, error: null, onsuccess: null, onerror: null, onblocked: null };
      later(() => {
        const record = databases.get(name);
        if (record) {
          for (const c of record.connections) if (!c.closed && c.onversionchange) c.onversionchange();
          databases.delete(name);
        }
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
    /** Raw rows of one object store, for checks that nothing readable is stored. */
    rows(name, store) {
      const record = databases.get(name);
      return record && record.stores.has(store) ? [...record.stores.get(store).values()] : [];
    },
  };
  return factory;
}
