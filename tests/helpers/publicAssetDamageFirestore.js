/**
 * Transactional Firestore test double for the public-asset damage store contract
 * tests (#2749). Supports the calls the store makes: doc get, where ('==' and '>='),
 * a single orderBy, startAfter, limit and transactions with get/create/set. Like the
 * real SDK it refuses `undefined` values. Never used as a production fallback.
 */

function assertNoUndefined(value, path = '') {
  if (value === undefined) throw new Error(`Cannot use "undefined" as a Firestore value (found in field "${path}")`);
  if (Array.isArray(value)) value.forEach((v, i) => assertNoUndefined(v, `${path}[${i}]`));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) assertNoUndefined(v, path ? `${path}.${k}` : k);
}

export class PublicAssetFirestoreFixture {
  constructor() {
    this.collections = new Map();
    this.tail = Promise.resolve();
    this.failNext = false;
    this.queries = [];
  }

  rows(name) {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    return this.collections.get(name);
  }

  collection(name) {
    const db = this;
    const makeQuery = (state) => ({
      where: (field, op, value) => makeQuery({ ...state, filters: [...state.filters, [field, op, value]] }),
      orderBy: (field, dir = 'asc') => makeQuery({ ...state, order: [field, dir] }),
      startAfter: (value) => makeQuery({ ...state, after: value }),
      limit: (n) => makeQuery({ ...state, limit: n }),
      get: async () => {
        db.queries.push({ collection: name, ...state });
        let docs = [...db.rows(name).entries()].map(([id, data]) => ({ id, data }));
        for (const [field, op, value] of state.filters) {
          docs = docs.filter((d) => (op === '==' ? d.data[field] === value : op === '>=' ? d.data[field] >= value : false));
        }
        if (state.order) {
          const [field, dir] = state.order;
          docs.sort((a, b) => (a.data[field] < b.data[field] ? -1 : a.data[field] > b.data[field] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
          if (state.after !== undefined) docs = docs.filter((d) => (dir === 'desc' ? d.data[field] < state.after : d.data[field] > state.after));
        }
        if (state.limit !== undefined) docs = docs.slice(0, state.limit);
        return { docs: docs.map((d) => ({ id: d.id, data: () => structuredClone(d.data) })) };
      },
    });
    return {
      doc: (id) => ({
        collection: name,
        id,
        get: async () => {
          const rows = db.rows(name);
          return { exists: rows.has(id), data: () => structuredClone(rows.get(id)) };
        },
      }),
      ...makeQuery({ filters: [], order: null, after: undefined, limit: undefined }),
    };
  }

  runTransaction(work) {
    const execution = this.tail.then(async () => {
      if (this.failNext) {
        this.failNext = false;
        throw new Error('injected storage failure');
      }
      const draft = new Map([...this.collections].map(([name, rows]) => [name, new Map([...rows].map(([id, row]) => [id, structuredClone(row)]))]));
      const rowsOf = (ref) => {
        if (!draft.has(ref.collection)) draft.set(ref.collection, new Map());
        return draft.get(ref.collection);
      };
      const result = await work({
        get: async (ref) => ({ exists: rowsOf(ref).has(ref.id), data: () => structuredClone(rowsOf(ref).get(ref.id)) }),
        create: (ref, data) => {
          assertNoUndefined(data);
          if (rowsOf(ref).has(ref.id)) throw new Error('ALREADY_EXISTS');
          rowsOf(ref).set(ref.id, structuredClone(data));
        },
        set: (ref, data) => {
          assertNoUndefined(data);
          rowsOf(ref).set(ref.id, structuredClone(data));
        },
      });
      this.collections = draft;
      return result;
    });
    this.tail = execution.catch(() => {});
    return execution;
  }
}
