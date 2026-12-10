/**
 * Small transactional Firestore test double for the duplicate grievance store (#2753).
 * Supports the calls the store makes: collection().doc().get(), where() with ==, >=, <=,
 * in and array-contains, orderBy, limit, and runTransaction with get / set / delete.
 * Range filters only match numbers (like Firestore, which compares within one type), and
 * reads after a write inside a transaction throw. Every query is logged in `queries` so
 * tests can check the indexes. Never a production fallback.
 */
const hasUndefined = (value) => value === undefined
  || (value !== null && typeof value === 'object' && Object.values(value).some(hasUndefined));

const MATCH = {
  '==': (v, x) => v === x,
  '>=': (v, x) => typeof v === 'number' && v >= x,
  '<=': (v, x) => typeof v === 'number' && v <= x,
  in: (v, x) => Array.isArray(x) && x.includes(v),
  'array-contains': (v, x) => Array.isArray(v) && v.includes(x),
};

export class GrievanceFirestoreFixture {
  data = new Map(); // "collection/id" -> row
  tail = Promise.resolve();
  failNext = false;
  queries = [];
  transactions = 0;

  collection(name) {
    const db = this;
    const query = (filters = [], order = null, max = 10000) => ({
      where: (field, op, value) => {
        if (!MATCH[op]) throw new Error(`unsupported operator ${op}`);
        if (op === 'in' && (!Array.isArray(value) || value.length > 30)) throw new Error('in needs 1-30 values');
        return query([...filters, [field, op, value]], order, max);
      },
      orderBy: (field, dir = 'asc') => {
        if (order) throw new Error('one orderBy only in this double');
        return query(filters, [field, dir], max);
      },
      limit: (n) => query(filters, order, n),
      get: async () => {
        db.queries.push({ collection: name, filters: filters.map(([f, op]) => [f, op]), order: order ? [order[0], order[1]] : null });
        let rows = [...db.data.entries()].filter(([key]) => key.startsWith(`${name}/`)).map(([, row]) => row);
        rows = rows.filter((row) => filters.every(([f, op, v]) => MATCH[op](row[f], v)));
        if (order) {
          const [f, dir] = order;
          rows = rows.filter((row) => row[f] !== undefined && row[f] !== null);
          rows.sort((a, b) => (dir === 'desc' ? b[f] - a[f] : a[f] - b[f]));
        }
        return { docs: rows.slice(0, max).map((row) => ({ data: () => structuredClone(row) })) };
      },
    });
    return {
      ...query(),
      doc: (id) => ({
        path: `${name}/${id}`,
        get: async () => ({ exists: db.data.has(`${name}/${id}`), data: () => structuredClone(db.data.get(`${name}/${id}`)) }),
      }),
    };
  }

  runTransaction(work) {
    const execution = this.tail.then(async () => {
      this.transactions += 1;
      if (this.failNext) {
        this.failNext = false;
        throw new Error('injected storage failure');
      }
      const draft = new Map([...this.data].map(([k, v]) => [k, structuredClone(v)]));
      let wrote = false;
      const result = await work({
        get: async (ref) => {
          if (wrote) throw new Error('Firestore transactions require all reads to be executed before all writes.');
          return { exists: draft.has(ref.path), data: () => structuredClone(draft.get(ref.path)) };
        },
        set: (ref, value) => {
          wrote = true;
          if (hasUndefined(value)) throw new Error('Cannot use "undefined" as a Firestore value');
          draft.set(ref.path, structuredClone(value));
        },
        delete: (ref) => {
          wrote = true;
          draft.delete(ref.path);
        },
      });
      this.data = draft;
      return result;
    });
    this.tail = execution.catch(() => {});
    return execution;
  }

  rows(name) {
    return [...this.data.entries()].filter(([k]) => k.startsWith(`${name}/`)).map(([, v]) => v);
  }
}
