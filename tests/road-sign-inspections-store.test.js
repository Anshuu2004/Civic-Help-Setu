import { beforeEach, describe, expect, it } from 'vitest';
import {
  FIRESTORE_COLLECTIONS,
  FirestoreRoadSignInspectionStore,
  MemoryRoadSignInspectionStore,
  getProductionRoadSignInspectionStore,
  isProductionEnv,
  resetRoadSignInspectionStoreForTests,
} from '../api/_lib/roadSignInspectionStore.js';
import { decodeCursor, encodeCursor } from '../src/services/roadSignInspectionMemoryStore.js';

/** Small Firestore double: where ==, newest-first order, startAfter, limit, all-or-nothing transactions. */
class FakeFirestore {
  constructor() {
    this.collections = new Map();
    this.orderCalls = [];
    this.failNextTransaction = false;
  }

  rows(name) {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    return this.collections.get(name);
  }

  collection(name) {
    const db = this;
    const build = (filters = [], after = null, limit = 1000) => ({
      doc: (id) => ({
        collectionName: name,
        id,
        get: async () => {
          const row = db.rows(name).get(id);
          return { exists: Boolean(row), data: () => structuredClone(row) };
        },
      }),
      where: (field, op, value) => build([...filters, [field, op, value]], after, limit),
      orderBy: (field, dir) => {
        db.orderCalls.push([name, typeof field === 'string' ? field : 'documentId', dir]);
        return build(filters, after, limit);
      },
      startAfter: (updatedAt, id) => build(filters, [updatedAt, id], limit),
      limit: (n) => build(filters, after, n),
      get: async () => {
        const docs = [...db.rows(name).entries()]
          .filter(([, row]) => filters.every(([f, , v]) => row[f] === v))
          .sort(([ia, a], [ib, b]) => (a.updatedAt !== b.updatedAt ? (a.updatedAt < b.updatedAt ? 1 : -1) : ia < ib ? 1 : -1))
          .filter(([id, row]) => !after || row.updatedAt < after[0] || (row.updatedAt === after[0] && id < after[1]))
          .slice(0, limit)
          .map(([id, row]) => ({ id, data: () => structuredClone(row) }));
        return { docs };
      },
    });
    return build();
  }

  async runTransaction(work) {
    if (this.failNextTransaction) {
      this.failNextTransaction = false;
      throw new Error('injected failure');
    }
    const pending = [];
    const result = await work({
      get: async (ref) => {
        const row = this.rows(ref.collectionName).get(ref.id);
        return { exists: Boolean(row), data: () => structuredClone(row) };
      },
      create: (ref, data) => pending.push([ref, data]),
      set: (ref, data) => pending.push([ref, data]),
    });
    for (const [ref, data] of pending) this.rows(ref.collectionName).set(ref.id, structuredClone(data));
    return result;
  }
}

const doc = (id, updatedAt, extra = {}) => ({ id, version: 1, updatedAt, jurisdiction: 'IN-KA', status: 'pending_review', ...extra });

async function codeOf(promise) {
  try {
    await promise;
  } catch (err) {
    return err.code;
  }
  return 'no_error';
}

function contract(name, makeStore) {
  describe(`${name} store contract`, () => {
    let store;
    beforeEach(() => {
      store = makeStore();
    });

    it('creates, reads and refuses a second create of the same id', async () => {
      await store.create('reports', doc('rsi-1', '2026-12-01T10:00:00.000Z'));
      expect(await store.get('reports', 'rsi-1')).toMatchObject({ id: 'rsi-1', version: 1 });
      expect(await store.get('reports', 'rsi-missing')).toBeNull();
      expect(await codeOf(store.create('reports', doc('rsi-1', '2026-12-01T10:00:01.000Z')))).toBe('already_exists');
    });

    it('replaces only with the expected version and a version raised by one', async () => {
      await store.create('tasks', doc('insp-1', '2026-12-01T10:00:00.000Z'));
      await store.replace('tasks', { ...doc('insp-1', '2026-12-01T10:01:00.000Z'), version: 2 }, 1);
      expect(await codeOf(store.replace('tasks', { ...doc('insp-1', '2026-12-01T10:02:00.000Z'), version: 2 }, 1))).toBe('version_conflict');
      expect(await codeOf(store.replace('tasks', { ...doc('insp-1', '2026-12-01T10:02:00.000Z'), version: 5 }, 2))).toBe('invalid_ops');
      expect(await codeOf(store.replace('tasks', { ...doc('insp-9', '2026-12-01T10:02:00.000Z'), version: 2 }, 1))).toBe('not_found');
    });

    it('writes all operations of a commit or none', async () => {
      await store.create('reports', doc('rsi-1', '2026-12-01T10:00:00.000Z'));
      const code = await codeOf(
        store.commit([
          { op: 'create', collection: 'tasks', doc: doc('insp-2', '2026-12-01T10:00:01.000Z') },
          { op: 'replace', collection: 'reports', doc: { ...doc('rsi-1', '2026-12-01T10:00:01.000Z'), version: 8 }, expectedVersion: 7 },
        ]),
      );
      expect(code).toBe('version_conflict');
      expect(await store.get('tasks', 'insp-2')).toBeNull();
    });

    it('lists newest first with filters and cursors', async () => {
      for (let i = 1; i <= 5; i += 1) {
        await store.create('reports', doc(`rsi-${i}`, `2026-12-01T10:00:0${i}.000Z`, { jurisdiction: i % 2 ? 'IN-KA' : 'IN-MH' }));
      }
      const page1 = await store.list('reports', { where: { jurisdiction: 'IN-KA' }, limit: 2 });
      expect(page1.items.map((d) => d.id)).toEqual(['rsi-5', 'rsi-3']);
      const page2 = await store.list('reports', { where: { jurisdiction: 'IN-KA' }, limit: 2, cursor: page1.nextCursor });
      expect(page2.items.map((d) => d.id)).toEqual(['rsi-1']);
      expect(page2.nextCursor).toBeNull();
    });

    it('rejects bad input before touching storage', async () => {
      expect(await codeOf(store.get('users', 'x'))).toBe('invalid_collection');
      expect(await codeOf(store.list('reports', { where: { 'a.b': 'x' } }))).toBe('invalid_query');
      expect(await codeOf(store.list('reports', { where: { status: { $ne: 1 } } }))).toBe('invalid_query');
      expect(await codeOf(store.list('reports', { cursor: '***' }))).toBe('invalid_cursor');
      expect(await codeOf(store.commit([]))).toBe('invalid_ops');
      expect(await codeOf(store.create('reports', { id: '../etc', version: 1, updatedAt: 'x' }))).toBe('invalid_ops');
    });

    it('drops undefined values so Firestore accepts the document', async () => {
      await store.create('notifications', { ...doc('rsn-1', '2026-12-01T10:00:00.000Z'), extra: undefined });
      expect(Object.keys(await store.get('notifications', 'rsn-1'))).not.toContain('extra');
    });
  });
}

contract('memory', () => new MemoryRoadSignInspectionStore());
contract('firestore (fake db)', () => new FirestoreRoadSignInspectionStore(new FakeFirestore()));

describe('Firestore store specifics', () => {
  it('uses server-only collection names and orders by updatedAt then document id', async () => {
    const db = new FakeFirestore();
    const store = new FirestoreRoadSignInspectionStore(db);
    expect(store).toMatchObject({ kind: 'firestore', persistent: true });
    await store.create('changes', doc('rsc-1', '2026-12-01T10:00:00.000Z'));
    expect(db.rows(FIRESTORE_COLLECTIONS.changes).has('rsc-1')).toBe(true);
    await store.list('changes', { where: { jurisdiction: 'IN-KA' } });
    expect(db.orderCalls).toEqual([
      ['roadSignInventoryChanges', 'updatedAt', 'desc'],
      ['roadSignInventoryChanges', 'documentId', 'desc'],
    ]);
  });

  it('writes nothing when the transaction fails', async () => {
    const db = new FakeFirestore();
    const store = new FirestoreRoadSignInspectionStore(db);
    db.failNextTransaction = true;
    await expect(store.create('reports', doc('rsi-1', '2026-12-01T10:00:00.000Z'))).rejects.toThrow('injected failure');
    expect(await store.get('reports', 'rsi-1')).toBeNull();
  });

  it('memory store refuses to grow past its limit', async () => {
    const store = new MemoryRoadSignInspectionStore({ maxDocsPerCollection: 1 });
    await store.create('reports', doc('rsi-1', '2026-12-01T10:00:00.000Z'));
    expect(await codeOf(store.create('reports', doc('rsi-2', '2026-12-01T10:00:01.000Z')))).toBe('storage_full');
  });

  it('round-trips cursors', () => {
    expect(decodeCursor(encodeCursor('2026-12-01T10:00:00.000Z', 'rsi-1'))).toEqual(['2026-12-01T10:00:00.000Z', 'rsi-1']);
    expect(decodeCursor(null)).toBeNull();
  });
});

describe('store selection when Firestore is not configured', () => {
  beforeEach(() => resetRoadSignInspectionStoreForTests());

  it('uses Firestore when it is configured', async () => {
    const db = new FakeFirestore();
    const store = await getProductionRoadSignInspectionStore({ env: { NODE_ENV: 'production' }, getDb: async () => db });
    expect(store.kind).toBe('firestore');
  });

  it('fails closed in production', async () => {
    expect(await codeOf(getProductionRoadSignInspectionStore({ env: { NODE_ENV: 'production' }, getDb: async () => null }))).toBe('storage_unavailable');
    expect(await codeOf(getProductionRoadSignInspectionStore({ env: { VERCEL_ENV: 'production' }, getDb: async () => null }))).toBe('storage_unavailable');
  });

  it('allows temporary memory storage in production only when switched on', async () => {
    const store = await getProductionRoadSignInspectionStore({ env: { NODE_ENV: 'production', ROAD_SIGN_INSPECTIONS_ALLOW_MEMORY: 'true' }, getDb: async () => null });
    expect(store).toMatchObject({ kind: 'memory', persistent: false });
  });

  it('uses one memory store outside production', async () => {
    const a = await getProductionRoadSignInspectionStore({ env: { NODE_ENV: 'development' }, getDb: async () => null });
    const b = await getProductionRoadSignInspectionStore({ env: { NODE_ENV: 'test' }, getDb: async () => null });
    expect(a).toBe(b);
    expect(a.persistent).toBe(false);
    expect(isProductionEnv({ NODE_ENV: 'development' })).toBe(false);
  });
});
