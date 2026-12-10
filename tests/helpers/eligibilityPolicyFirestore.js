/**
 * Small transactional Firestore test double for the eligibility policy store (#2754).
 * Supports what the store calls: collection().doc().get(), where('==' | '<=') /
 * orderBy / limit queries, and runTransaction with get (document or query), set and
 * delete. Like Firestore it refuses reads after writes inside a transaction and
 * `undefined` values, and it returns map keys in sorted order (Firestore does not keep
 * insertion order), so code that hashes stored objects is tested against that.
 * Never a production fallback.
 */
const hasUndefined = (value) => value === undefined
  || (value !== null && typeof value === 'object' && Object.values(value).some(hasUndefined));

const sortKeys = (value) => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortKeys(value[k])]));
  return value;
};

export class PolicyFirestoreFixture {
  data = new Map(); // "collection/id" -> row
  tail = Promise.resolve();
  failNext = false;
  queries = [];

  collection(name) {
    const db = this;
    const query = (filters = [], order = null, max = 10000) => ({
      isQuery: true,
      where: (field, op, value) => {
        if (op !== '==' && op !== '<=') throw new Error(`unsupported operator ${op}`);
        return query([...filters, [field, op, value]], order, max);
      },
      orderBy: (field, dir = 'asc') => query(filters, [field, dir], max),
      limit: (n) => query(filters, order, n),
      run: (source) => {
        db.queries.push({ collection: name, filters: filters.map(([f, op]) => `${f}${op}`), order: order ? `${order[0]}:${order[1]}` : null });
        let rows = [...source.entries()].filter(([key]) => key.startsWith(`${name}/`)).map(([, row]) => row);
        rows = rows.filter((row) => filters.every(([f, op, v]) => (op === '==' ? row[f] === v : row[f] <= v)));
        if (order) {
          const [f, dir] = order;
          rows.sort((a, b) => (dir === 'desc' ? b[f] - a[f] : a[f] - b[f]));
        }
        return { docs: rows.slice(0, max).map((row) => ({ data: () => sortKeys(structuredClone(row)) })) };
      },
      get: async () => query(filters, order, max).run(db.data),
    });
    return {
      ...query(),
      doc: (id) => ({
        path: `${name}/${id}`,
        get: async () => ({ exists: db.data.has(`${name}/${id}`), data: () => sortKeys(structuredClone(db.data.get(`${name}/${id}`))) }),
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
        get: async (target) => {
          if (wrote) throw new Error('Firestore transactions require all reads to be executed before all writes.');
          if (target.isQuery) return target.run(draft);
          return { exists: draft.has(target.path), data: () => sortKeys(structuredClone(draft.get(target.path))) };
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
