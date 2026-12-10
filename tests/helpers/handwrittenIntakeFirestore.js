/**
 * Transactional Firestore test double for the handwritten intake store (#2756). Test use
 * only, never a production fallback.
 *
 * Supports what api/_lib/handwrittenIntakeStore.js uses: collection().doc(id).get(),
 * where('==' | '<='), orderBy, limit, get, and runTransaction with get and set. It also
 * checks a few Firestore rules that an in-memory store would not catch:
 *  - in a transaction, every read must come before the first write;
 *  - `undefined` values are refused (Firestore rejects them by default);
 *  - an inequality filter must be on the first orderBy field.
 * Documents come back with their keys in reverse order, so code that hashes stored data
 * must not depend on key order. Every query shape is recorded in `queries`, so a test can
 * check that firebase/firestore.indexes.json has the composite indexes they need.
 * `failNext` makes the next transaction fail before it commits.
 */
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

function reversedKeys(value) {
  if (Array.isArray(value)) return value.map(reversedKeys);
  if (!isPlain(value)) return value;
  return Object.fromEntries(Object.keys(value).reverse().map((k) => [k, reversedKeys(value[k])]));
}

function assertNoUndefined(value, path = 'data') {
  if (value === undefined) throw new Error(`Cannot use "undefined" as a Firestore value (found in field "${path}")`);
  if (Array.isArray(value)) value.forEach((v, i) => assertNoUndefined(v, `${path}.${i}`));
  else if (isPlain(value)) for (const [k, v] of Object.entries(value)) assertNoUndefined(v, `${path}.${k}`);
}

const comparable = (v) => (v instanceof Date ? v.getTime() : v);

export class HandwrittenIntakeFirestoreFixture {
  collections = new Map();
  queries = [];
  failNext = false;
  tail = Promise.resolve();

  rows(name) {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    return this.collections.get(name);
  }

  snapshot(id, row) {
    return { id, exists: row !== undefined, data: () => (row === undefined ? undefined : reversedKeys(structuredClone(row))) };
  }

  collection(name) {
    const db = this;
    const build = (filters = [], orders = [], max = null) => ({
      where: (field, op, value) => build([...filters, { field, op, value }], orders, max),
      orderBy: (field, dir = 'asc') => build(filters, [...orders, { field, dir }], max),
      limit: (n) => build(filters, orders, n),
      get: async () => {
        const inequality = filters.find((f) => f.op !== '==');
        if (inequality && orders.length && orders[0].field !== inequality.field) {
          throw new Error('The first orderBy must be on the field of the inequality filter');
        }
        db.queries.push({ collection: name, filters: filters.map((f) => ({ field: f.field, op: f.op })), orders: orders.map((o) => ({ ...o })) });
        let list = [...db.rows(name).entries()].filter(([, row]) => filters.every((f) => {
          const v = comparable(row[f.field]);
          if (f.op === '==') return v === f.value;
          if (f.op === '<=') return v <= f.value;
          throw new Error(`operator ${f.op} not supported by the fixture`);
        }));
        for (const o of [...orders].reverse()) {
          list = list.sort(([, a], [, b]) => {
            const x = comparable(a[o.field]);
            const y = comparable(b[o.field]);
            if (x === y) return 0;
            return (x < y ? -1 : 1) * (o.dir === 'desc' ? -1 : 1);
          });
        }
        if (max !== null) list = list.slice(0, max);
        return { docs: list.map(([id, row]) => db.snapshot(id, row)) };
      },
    });
    return {
      ...build(),
      doc: (id) => ({ collectionName: name, id, get: async () => db.snapshot(id, db.rows(name).get(id)) }),
    };
  }

  runTransaction(work) {
    const run = this.tail.then(async () => {
      const draft = new Map([...this.collections].map(([name, rows]) => [name, new Map([...rows].map(([id, row]) => [id, structuredClone(row)]))]));
      const draftRows = (name) => {
        if (!draft.has(name)) draft.set(name, new Map());
        return draft.get(name);
      };
      let wrote = false;
      const result = await work({
        get: async (ref) => {
          if (wrote) throw new Error('Firestore transactions require all reads to be executed before all writes');
          return this.snapshot(ref.id, draftRows(ref.collectionName).get(ref.id));
        },
        set: (ref, data) => {
          assertNoUndefined(data);
          wrote = true;
          draftRows(ref.collectionName).set(ref.id, structuredClone(data));
        },
      });
      if (this.failNext) {
        this.failNext = false;
        throw new Error('injected storage failure');
      }
      this.collections = draft;
      return result;
    });
    this.tail = run.catch(() => {});
    return run;
  }
}
