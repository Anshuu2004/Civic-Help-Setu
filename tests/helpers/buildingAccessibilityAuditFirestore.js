/**
 * Small transactional Firestore test double for the building accessibility audit store
 * contract tests (#2751). Supports the calls the store makes: collection().doc().get(),
 * where('==') / orderBy / limit queries and runTransaction with get / set. It refuses reads
 * after writes inside a transaction and undefined values, like Firestore. Never a
 * production fallback.
 */
const hasUndefined = (value) => value === undefined
  || (value !== null && typeof value === 'object' && Object.values(value).some(hasUndefined));

export class AuditFirestoreFixture {
  data = new Map(); // "collection/id" -> row
  tail = Promise.resolve();
  failNext = false;
  queries = [];

  collection(name) {
    const db = this;
    const query = (filters = [], order = null, max = 1000) => ({
      where: (field, op, value) => {
        if (op !== '==') throw new Error(`unsupported operator ${op}`);
        return query([...filters, [field, value]], order, max);
      },
      orderBy: (field, dir = 'asc') => query(filters, [field, dir], max),
      limit: (n) => query(filters, order, n),
      get: async () => {
        db.queries.push({ collection: name, filters: filters.map(([f]) => f), order: order && order[0], direction: order && order[1] });
        let rows = [...db.data.entries()].filter(([key]) => key.startsWith(`${name}/`)).map(([, row]) => row);
        rows = rows.filter((row) => filters.every(([f, v]) => row[f] === v));
        if (order) {
          const [f, dir] = order;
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
