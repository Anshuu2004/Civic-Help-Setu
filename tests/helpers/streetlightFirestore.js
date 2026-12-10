/**
 * Minimal transactional Firestore double for the streetlight outage store contract tests.
 * Supports what FirestoreStreetlightOutageStore uses: collections and subcollections,
 * doc get, where('==') / orderBy / limit queries, and runTransaction with get, create,
 * set, delete. Like Firestore it refuses a read after a write inside a transaction and
 * applies a transaction's writes only if the whole callback succeeds. Test use only.
 */
const clone = (value) => structuredClone(value);

function snapshotOf(docs, path) {
  const exists = docs.has(path);
  return { exists, id: path.split('/').pop(), data: () => (exists ? clone(docs.get(path)) : undefined) };
}

class Query {
  constructor(db, path, filters = [], order = null, max = null) {
    Object.assign(this, { db, path, filters, order, max });
  }

  where(field, op, value) {
    if (op !== '==') throw new Error(`fixture supports == only, got ${op}`);
    return new Query(this.db, this.path, [...this.filters, [field, value]], this.order, this.max);
  }

  orderBy(field, direction = 'asc') {
    return new Query(this.db, this.path, this.filters, { field, direction }, this.max);
  }

  limit(n) {
    return new Query(this.db, this.path, this.filters, this.order, n);
  }

  run(docs) {
    const prefix = `${this.path}/`;
    let rows = [...docs.entries()]
      .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
      .filter(([, row]) => this.filters.every(([f, v]) => row[f] === v));
    if (this.order) {
      const { field, direction } = this.order;
      const sign = direction === 'desc' ? -1 : 1;
      rows.sort(([pa, a], [pb, b]) => (a[field] < b[field] ? -sign : a[field] > b[field] ? sign : pa < pb ? -1 : 1));
    } else {
      rows.sort(([pa], [pb]) => (pa < pb ? -1 : 1));
    }
    if (this.max !== null) rows = rows.slice(0, this.max);
    this.db.queryLog.push({ path: this.path, filters: this.filters.map(([f]) => f), order: this.order && this.order.field });
    return { size: rows.length, docs: rows.map(([p]) => snapshotOf(docs, p)) };
  }

  async get() {
    return this.run(this.db.docs);
  }
}

class CollectionRef extends Query {
  doc(id) {
    return new DocRef(this.db, `${this.path}/${id}`);
  }
}

class DocRef {
  constructor(db, path) {
    Object.assign(this, { db, path, id: path.split('/').pop() });
  }

  collection(name) {
    return new CollectionRef(this.db, `${this.path}/${name}`);
  }

  async get() {
    return snapshotOf(this.db.docs, this.path);
  }
}

export class StreetlightFirestoreFixture {
  docs = new Map();
  tail = Promise.resolve();
  failNext = false;
  queryLog = [];

  collection(name) {
    return new CollectionRef(this, name);
  }

  runTransaction(work) {
    const execution = this.tail.then(async () => {
      if (this.failNext) {
        this.failNext = false;
        throw new Error('injected storage failure');
      }
      const draft = new Map([...this.docs].map(([p, row]) => [p, clone(row)]));
      let wrote = false;
      const write = (fn) => { wrote = true; fn(); };
      const tx = {
        get: async (target) => {
          if (wrote) throw new Error('Firestore transactions require all reads before writes');
          return target instanceof DocRef ? snapshotOf(draft, target.path) : target.run(draft);
        },
        create: (ref, data) => write(() => {
          if (draft.has(ref.path)) throw new Error(`document already exists: ${ref.path}`);
          draft.set(ref.path, clone(data));
        }),
        set: (ref, data) => write(() => draft.set(ref.path, clone(data))),
        update: (ref, data) => write(() => {
          if (!draft.has(ref.path)) throw new Error(`no document to update: ${ref.path}`);
          draft.set(ref.path, { ...draft.get(ref.path), ...clone(data) });
        }),
        delete: (ref) => write(() => draft.delete(ref.path)),
      };
      const result = await work(tx);
      this.docs = draft;
      return result;
    });
    this.tail = execution.catch(() => {});
    return execution;
  }

  count(collection) {
    return [...this.docs.keys()].filter((p) => p.startsWith(`${collection}/`) && !p.slice(collection.length + 1).includes('/')).length;
  }
}
