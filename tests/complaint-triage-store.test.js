/**
 * Storage for the complaint triage workflow (#2752): the in-memory store, the Firestore
 * store against a small fake of the Admin SDK (transactions, equality and range
 * queries, ordering, cursors), the index file, and store selection per environment.
 * All records are SYNTHETIC.
 */
import fs from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FIRESTORE_COLLECTIONS,
  FirestoreComplaintTriageStore,
  MemoryComplaintTriageStore,
  getProductionComplaintTriageStore,
  isProductionLike,
  resetComplaintTriageStoreForTests,
} from '../api/_lib/complaintTriageStore.js';
import { createComplaintTriageWorkflow } from '../src/services/complaintTriageWorkflowService.js';

const DOC_ID = '__name__';

/** Just enough of the firebase-admin Firestore API for the store, with recorded queries. */
function createFakeFirestore() {
  const data = new Map();
  const queries = [];
  const rows = (name) => {
    if (!data.has(name)) data.set(name, new Map());
    return data.get(name);
  };
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const snapshot = (doc) => ({ exists: Boolean(doc), data: () => (doc ? clone(doc) : undefined) });

  function docRef(name, id) {
    return { name, id, get: async () => snapshot(rows(name).get(id)) };
  }

  function query(name, state = { where: [], order: [], after: null, limit: null }) {
    const next = (patch) => query(name, { ...state, ...patch });
    return {
      doc: (id) => docRef(name, id),
      where: (field, op, value) => next({ where: [...state.where, { field, op, value }] }),
      orderBy: (field, direction = 'asc') => next({ order: [...state.order, { field, direction }] }),
      startAfter: (...values) => next({ after: values }),
      limit: (n) => next({ limit: n }),
      async get() {
        queries.push({ collection: name, where: state.where.map((w) => `${w.field}${w.op}`), order: state.order.map((o) => `${o.field} ${o.direction}`) });
        const value = (doc, field) => (field === DOC_ID ? doc.id : doc[field]);
        const compare = (a, b) => {
          for (const { field, direction } of state.order) {
            const x = value(a, field);
            const y = value(b, field);
            if (x !== y) return (x < y ? -1 : 1) * (direction === 'desc' ? -1 : 1);
          }
          return 0;
        };
        let docs = [...rows(name).values()].filter((doc) => state.where.every(({ field, op, value: v }) => {
          if (op === '==') return doc[field] === v;
          if (op === '<=') return typeof doc[field] === typeof v && doc[field] <= v;
          throw new Error(`unsupported operator ${op}`);
        }));
        docs.sort(compare);
        if (state.after) {
          const cursorDoc = Object.fromEntries(state.order.map((o, i) => [o.field === DOC_ID ? 'id' : o.field, state.after[i]]));
          docs = docs.filter((doc) => compare(doc, cursorDoc) > 0);
        }
        if (state.limit !== null) docs = docs.slice(0, state.limit);
        return { docs: docs.map((doc) => ({ data: () => clone(doc) })) };
      },
    };
  }

  return {
    data,
    queries,
    failNextCommit: null,
    collection: (name) => query(name),
    async runTransaction(work) {
      const writes = [];
      let wrote = false;
      const tx = {
        async get(ref) {
          if (wrote) throw new Error('reads must come before writes');
          return ref.get();
        },
        create(ref, doc) { wrote = true; writes.push(['create', ref, doc]); },
        set(ref, doc) { wrote = true; writes.push(['set', ref, doc]); },
        delete(ref) { wrote = true; writes.push(['delete', ref]); },
      };
      const result = await work(tx);
      if (this.failNextCommit) {
        const err = this.failNextCommit;
        this.failNextCommit = null;
        throw err;
      }
      for (const [op, ref, doc] of writes) {
        if (op === 'delete') rows(ref.name).delete(ref.id);
        else rows(ref.name).set(ref.id, clone(doc));
      }
      return result;
    },
  };
}

const record = (id, over = {}) => ({ id, version: 1, updatedAt: '2026-12-01T09:00:00.000Z', listKey: 'demo-north|review', ...over });

describe.each([
  ['memory', () => ({ store: new MemoryComplaintTriageStore(), db: null })],
  ['firestore', () => {
    const db = createFakeFirestore();
    return { store: new FirestoreComplaintTriageStore(db, { documentId: () => DOC_ID }), db };
  }],
])('%s store', (kind, make) => {
  let store;
  let db;

  beforeEach(() => {
    ({ store, db } = make());
  });

  it('creates, reads, replaces and deletes with version checks', async () => {
    await store.commit([{ op: 'create', collection: 'complaints', doc: record('CT-AAAA-AAAA-AAAA') }]);
    expect(await store.get('complaints', 'CT-AAAA-AAAA-AAAA')).toMatchObject({ version: 1 });
    await expect(store.commit([{ op: 'create', collection: 'complaints', doc: record('CT-AAAA-AAAA-AAAA') }])).rejects.toMatchObject({ code: 'already_exists' });
    await expect(store.commit([{ op: 'replace', collection: 'complaints', expectedVersion: 1, doc: record('CT-AAAA-AAAA-AAAA', { version: 3 }) }])).rejects.toMatchObject({ code: 'invalid_ops' });
    await expect(store.commit([{ op: 'replace', collection: 'complaints', expectedVersion: 5, doc: record('CT-AAAA-AAAA-AAAA', { version: 6 }) }])).rejects.toMatchObject({ code: 'version_conflict' });
    await store.commit([{ op: 'replace', collection: 'complaints', expectedVersion: 1, doc: record('CT-AAAA-AAAA-AAAA', { version: 2, status: 'routed' }) }]);
    expect(await store.get('complaints', 'CT-AAAA-AAAA-AAAA')).toMatchObject({ version: 2, status: 'routed' });
    await expect(store.commit([{ op: 'delete', collection: 'complaints', id: 'CT-AAAA-AAAA-AAAA', expectedVersion: 1 }])).rejects.toMatchObject({ code: 'version_conflict' });
    await store.commit([{ op: 'delete', collection: 'complaints', id: 'CT-AAAA-AAAA-AAAA', expectedVersion: 2 }]);
    expect(await store.get('complaints', 'CT-AAAA-AAAA-AAAA')).toBeNull();
  });

  it('writes all operations of a commit or none', async () => {
    await store.commit([{ op: 'create', collection: 'auditHeads', doc: { id: 'demo-north', version: 1, updatedAt: 'x', seq: 1 } }]);
    await expect(store.commit([
      { op: 'create', collection: 'complaints', doc: record('CT-BBBB-BBBB-BBBB') },
      { op: 'replace', collection: 'auditHeads', expectedVersion: 7, doc: { id: 'demo-north', version: 8, updatedAt: 'y', seq: 2 } },
    ])).rejects.toMatchObject({ code: 'version_conflict' });
    expect(await store.get('complaints', 'CT-BBBB-BBBB-BBBB')).toBeNull();
  });

  it('refuses unknown collections and malformed operations', async () => {
    await expect(store.get('users', 'x')).rejects.toMatchObject({ code: 'invalid_collection' });
    await expect(store.commit([{ op: 'upsert', collection: 'complaints', doc: record('CT-CCCC-CCCC-CCCC') }])).rejects.toMatchObject({ code: 'invalid_ops' });
    await expect(store.commit([])).rejects.toMatchObject({ code: 'invalid_ops' });
  });

  it('lists newest first with equality filters and a cursor', async () => {
    const ids = ['CT-AAAA-AAAA-AAA2', 'CT-AAAA-AAAA-AAA3', 'CT-AAAA-AAAA-AAA4', 'CT-AAAA-AAAA-AAA5', 'CT-AAAA-AAAA-AAA6'];
    for (const [i, id] of ids.entries()) {
      await store.commit([{ op: 'create', collection: 'complaints', doc: record(id, { updatedAt: `2026-12-0${i < 2 ? 1 : 2}T09:00:00.000Z`, listKey: i === 4 ? 'demo-south|review' : 'demo-north|review' }) }]);
    }
    const first = await store.list('complaints', { where: { listKey: 'demo-north|review' }, limit: 2 });
    expect(first.items.map((d) => d.id)).toEqual(['CT-AAAA-AAAA-AAA5', 'CT-AAAA-AAAA-AAA4']);
    const second = await store.list('complaints', { where: { listKey: 'demo-north|review' }, limit: 2, cursor: first.nextCursor });
    expect(second.items.map((d) => d.id)).toEqual(['CT-AAAA-AAAA-AAA3', 'CT-AAAA-AAAA-AAA2']);
    expect(second.nextCursor).toBeNull();
    await expect(store.list('complaints', { where: { listKey: 'x' }, cursor: 'not-a-cursor' })).rejects.toMatchObject({ code: 'invalid_cursor' });
  });

  it('lists records due for retention by a numeric field', async () => {
    await store.commit([{ op: 'create', collection: 'complaints', doc: record('CT-DDDD-DDDD-DDD2', { retentionDueAtMs: 50 }) }]);
    await store.commit([{ op: 'create', collection: 'complaints', doc: record('CT-DDDD-DDDD-DDD3', { retentionDueAtMs: 10 }) }]);
    await store.commit([{ op: 'create', collection: 'complaints', doc: record('CT-DDDD-DDDD-DDD4', { retentionDueAtMs: null }) }]);
    await store.commit([{ op: 'create', collection: 'complaints', doc: record('CT-DDDD-DDDD-DDD5', { retentionDueAtMs: 500 }) }]);
    const due = await store.listDue('complaints', { field: 'retentionDueAtMs', atOrBefore: 100 });
    expect(due.map((d) => d.id)).toEqual(['CT-DDDD-DDDD-DDD3', 'CT-DDDD-DDDD-DDD2']);
    await expect(store.listDue('complaints', { field: 'status', atOrBefore: 100 })).rejects.toMatchObject({ code: 'invalid_query' });
  });

  it('runs the whole workflow', async () => {
    let now = Date.parse('2026-12-01T09:00:00.000Z');
    const wf = createComplaintTriageWorkflow({ store, clock: () => now });
    const citizen = { type: 'human', id: 'ref-citizen-a', role: 'citizen' };
    const officer = { type: 'human', id: 'ref-officer', role: 'triage_officer', jurisdiction: 'demo-north' };
    const supervisor = { type: 'human', id: 'ref-supervisor', role: 'supervisor', jurisdiction: 'demo-north' };
    const { complaint } = await wf.submitComplaint(citizen, {
      jurisdiction: 'demo-north', wardId: 'N-01', startedWhen: 'today', clientRequestId: 'store-test-1', consent: true,
      description: 'Garbage has not been collected for a week and the waste is spreading',
    });
    now += 1000;
    await wf.reviewComplaint(officer, complaint.id, { decision: 'approve', note: 'Sanitation complaint' });
    expect((await wf.listMine(citizen)).items[0].status).toBe('routed');
    expect((await wf.listQueue(officer, { queue: 'department' })).items.map((i) => i.id)).toEqual([complaint.id]);
    expect((await wf.listNotifications(citizen)).items).toHaveLength(2);
    expect((await wf.auditLog(supervisor)).verification).toMatchObject({ ok: true, checked: 2 });
    expect((await wf.summary(supervisor)).counts.department.count).toBe(1);
    if (db) {
      const names = new Set(db.queries.map((q) => q.collection));
      expect([...names].every((n) => Object.values(FIRESTORE_COLLECTIONS).includes(n))).toBe(true);
    }
  });
});

describe('Firestore indexes and transactions', () => {
  it('has a composite index for every list query the workflow runs', async () => {
    const db = createFakeFirestore();
    const store = new FirestoreComplaintTriageStore(db, { documentId: () => DOC_ID });
    let now = Date.parse('2026-12-01T09:00:00.000Z');
    const wf = createComplaintTriageWorkflow({ store, clock: () => now });
    const citizen = { type: 'human', id: 'ref-citizen-a', role: 'citizen' };
    const supervisor = { type: 'human', id: 'ref-supervisor', role: 'supervisor', jurisdiction: 'demo-north' };
    const { complaint } = await wf.submitComplaint(citizen, { jurisdiction: 'demo-north', startedWhen: 'today', clientRequestId: 'index-test-1', consent: true, description: 'Streetlight is not working on the lane for days' });
    await wf.requestCorrection(citizen, complaint.id, { field: 'ward', proposedWardId: 'N-01' });
    await wf.listMine(citizen);
    await wf.listNotifications(supervisor);
    for (const queue of ['review', 'corrections']) await wf.listQueue(supervisor, { queue });
    await wf.summary(supervisor);
    await wf.auditLog(supervisor);
    now += 400 * 24 * 60 * 60 * 1000;
    await wf.runRetention(supervisor);

    const indexes = JSON.parse(fs.readFileSync(new URL('../firebase/firestore.indexes.json', import.meta.url), 'utf8')).indexes;
    const listQueries = db.queries.filter((q) => q.order.length === 2);
    expect(listQueries.length).toBeGreaterThan(5);
    for (const q of listQueries) {
      expect(q.where).toHaveLength(1);
      expect(q.order).toEqual(['updatedAt desc', `${DOC_ID} desc`]);
      const field = q.where[0].replace('==', '');
      const found = indexes.some((i) => i.collectionGroup === q.collection && JSON.stringify(i.fields) === JSON.stringify([
        { fieldPath: field, order: 'ASCENDING' },
        { fieldPath: 'updatedAt', order: 'DESCENDING' },
        { fieldPath: '__name__', order: 'DESCENDING' },
      ]));
      expect(found, `index for ${q.collection} ${field}`).toBe(true);
    }
    // Retention queries use one range filter ordered by the same field: single-field indexes suffice.
    const dueQueries = db.queries.filter((q) => q.where.some((w) => w.endsWith('<=')));
    expect(dueQueries.map((q) => q.order)).toEqual([['retentionDueAtMs asc'], ['expiresAtMs asc']]);
  });

  it('passes a failed transaction through as an error and writes nothing', async () => {
    const db = createFakeFirestore();
    const store = new FirestoreComplaintTriageStore(db, { documentId: () => DOC_ID });
    db.failNextCommit = Object.assign(new Error('aborted'), { code: 'aborted' });
    await expect(store.commit([{ op: 'create', collection: 'complaints', doc: record('CT-EEEE-EEEE-EEEE') }])).rejects.toThrow('aborted');
    expect(await store.get('complaints', 'CT-EEEE-EEEE-EEEE')).toBeNull();
  });
});

describe('store selection', () => {
  beforeEach(() => resetComplaintTriageStoreForTests());

  it('treats production and preview deployments as production', () => {
    expect(isProductionLike({ NODE_ENV: 'production' })).toBe(true);
    expect(isProductionLike({ VERCEL_ENV: 'preview' })).toBe(true);
    expect(isProductionLike({ VERCEL_ENV: 'development', NODE_ENV: 'test' })).toBe(false);
  });

  it('uses Firestore when configured', async () => {
    const db = createFakeFirestore();
    const store = await getProductionComplaintTriageStore({ env: { NODE_ENV: 'production' }, getDb: async () => db });
    expect(store).toBeInstanceOf(FirestoreComplaintTriageStore);
    expect(store.persistent).toBe(true);
  });

  it('fails closed in production and preview without Firestore', async () => {
    await expect(getProductionComplaintTriageStore({ env: { VERCEL_ENV: 'preview' }, getDb: async () => null })).rejects.toMatchObject({ code: 'storage_unavailable' });
    await expect(getProductionComplaintTriageStore({ env: { NODE_ENV: 'production' }, getDb: async () => { throw new Error('no credentials'); } })).rejects.toMatchObject({ code: 'storage_unavailable' });
  });

  it('uses one temporary memory store in development', async () => {
    const a = await getProductionComplaintTriageStore({ env: { NODE_ENV: 'development' }, getDb: async () => null });
    const b = await getProductionComplaintTriageStore({ env: { NODE_ENV: 'development' }, getDb: async () => null });
    expect(a).toBeInstanceOf(MemoryComplaintTriageStore);
    expect(a).toBe(b);
    expect(a.persistent).toBe(false);
  });
});
