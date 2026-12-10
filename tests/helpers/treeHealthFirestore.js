/**
 * In-process Firestore double for the tree-health store contract tests (#2747). Supports what
 * FirestoreTreeHealthStore uses: collections, doc get, where ('==', '>=', 'array-contains'),
 * orderBy, startAfter, limit and serialised transactions that reject a read after a write.
 * Test-only; never a production fallback.
 */
const clone = (x) => structuredClone(x);

export class TreeHealthFirestoreFixture {
  data = new Map(); // collection name -> Map(id -> row)
  tail = Promise.resolve();
  queries = [];

  table(name) {
    if (!this.data.has(name)) this.data.set(name, new Map());
    return this.data.get(name);
  }

  collection(name) {
    const db = this;
    const build = (filters = [], orders = [], after = null, max = 10000) => ({
      where: (field, op, value) => build([...filters, [field, op, value]], orders, after, max),
      orderBy: (field, dir = 'asc') => build(filters, [...orders, [field, dir]], after, max),
      startAfter: (...values) => build(filters, orders, values, max),
      limit: (n) => build(filters, orders, after, n),
      get: async () => {
        db.queries.push({ collection: name, filters, orders });
        let rows = [...db.table(name).entries()].map(([id, row]) => ({ id, row }));
        for (const [field, op, value] of filters) {
          rows = rows.filter(({ row }) => (op === '==' ? row[field] === value
            : op === '>=' ? row[field] >= value
              : op === 'array-contains' ? Array.isArray(row[field]) && row[field].includes(value)
                : (() => { throw new Error(`unsupported op ${op}`); })()));
        }
        const cmp = (a, b) => {
          for (const [field, dir] of orders) {
            if (a.row[field] === b.row[field]) continue;
            const r = a.row[field] < b.row[field] ? -1 : 1;
            return dir === 'desc' ? -r : r;
          }
          return 0;
        };
        rows.sort(cmp);
        if (after) {
          const pivot = { row: Object.fromEntries(orders.map(([field], i) => [field, after[i]])) };
          rows = rows.filter((r) => cmp(r, pivot) > 0);
        }
        return { docs: rows.slice(0, max).map(({ id, row }) => ({ id, data: () => clone(row) })) };
      },
    });
    return {
      doc: (id) => ({
        collection: name,
        id,
        get: async () => {
          const row = db.table(name).get(id);
          return { exists: row !== undefined, data: () => clone(row) };
        },
      }),
      ...build(),
    };
  }

  runTransaction(work) {
    const execution = this.tail.then(async () => {
      const draft = new Map([...this.data].map(([name, rows]) => [name, new Map([...rows].map(([id, row]) => [id, clone(row)]))]));
      const tableOf = (ref) => {
        if (!draft.has(ref.collection)) draft.set(ref.collection, new Map());
        return draft.get(ref.collection);
      };
      let wrote = false;
      const result = await work({
        get: async (ref) => {
          if (wrote) throw new Error('Firestore transactions require all reads to be executed before all writes.');
          const row = tableOf(ref).get(ref.id);
          return { exists: row !== undefined, data: () => clone(row) };
        },
        set: (ref, row) => { wrote = true; tableOf(ref).set(ref.id, clone(row)); },
        create: (ref, row) => {
          wrote = true;
          if (tableOf(ref).has(ref.id)) throw new Error('ALREADY_EXISTS');
          tableOf(ref).set(ref.id, clone(row));
        },
      });
      this.data = draft;
      return result;
    });
    this.tail = execution.catch(() => {});
    return execution;
  }
}
