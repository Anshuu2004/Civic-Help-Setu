/**
 * Minimal in-process Firestore stand-in for unit tests: collections, documents, where('=='|'in'),
 * orderBy, limit, and runTransaction with read-before-write and create() conflicts. Not a full
 * emulator; it only covers what api/_lib/illegalDumpingHotspotStore.js uses.
 */
const copy = (v) => JSON.parse(JSON.stringify(v));

class FakeQuery {
  constructor(db, name, filters = [], order = null, max = null) {
    Object.assign(this, { db, name, filters, order, max });
  }

  doc(id) {
    const path = `${this.name}/${id}`;
    const db = this.db;
    return {
      id, path,
      get: async () => ({ exists: db.data.has(path), id, data: () => (db.data.has(path) ? copy(db.data.get(path)) : undefined) }),
    };
  }

  where(field, op, value) {
    if (!['==', 'in'].includes(op)) throw new Error(`fake firestore: unsupported op ${op}`);
    return new FakeQuery(this.db, this.name, [...this.filters, { field, op, value }], this.order, this.max);
  }

  orderBy(field, dir = 'asc') {
    return new FakeQuery(this.db, this.name, this.filters, { field, dir }, this.max);
  }

  limit(n) {
    return new FakeQuery(this.db, this.name, this.filters, this.order, n);
  }

  async get() {
    this.db.queries.push({ collection: this.name, filters: this.filters, order: this.order, limit: this.max });
    let rows = [...this.db.data.entries()]
      .filter(([path]) => path.startsWith(`${this.name}/`))
      .map(([path, value]) => ({ id: path.slice(this.name.length + 1), value }));
    for (const f of this.filters) {
      rows = rows.filter((r) => (f.op === '==' ? r.value[f.field] === f.value : f.value.includes(r.value[f.field])));
    }
    if (this.order) {
      const { field, dir } = this.order;
      rows.sort((a, b) => {
        const x = a.value[field]; const y = b.value[field];
        const c = x < y ? -1 : x > y ? 1 : (a.id < b.id ? -1 : 1);
        return dir === 'desc' ? -c : c;
      });
    }
    if (this.max !== null) rows = rows.slice(0, this.max);
    return { docs: rows.map((r) => ({ id: r.id, data: () => copy(r.value) })) };
  }
}

export class FakeFirestore {
  constructor() {
    this.data = new Map();
    this.queries = [];
    this.transactions = 0;
  }

  collection(name) {
    return new FakeQuery(this, name);
  }

  async runTransaction(fn) {
    this.transactions += 1;
    const writes = [];
    const tx = {
      get: async (ref) => ref.get(),
      set: (ref, value) => { writes.push({ kind: 'set', ref, value }); },
      create: (ref, value) => { writes.push({ kind: 'create', ref, value }); },
    };
    const result = await fn(tx);
    for (const w of writes) {
      if (w.kind === 'create' && this.data.has(w.ref.path)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 });
    }
    for (const w of writes) this.data.set(w.ref.path, copy(w.value));
    return result;
  }
}
