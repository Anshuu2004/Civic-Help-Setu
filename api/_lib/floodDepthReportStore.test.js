/* global Buffer */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FirestoreFloodDepthStore,
  FloodStoreError,
  InMemoryFloodDepthStore,
  getProductionFloodDepthStore,
  resetFloodDepthStoreForTests,
} from './floodDepthReportStore.js';
import { verifyAuditChain } from '../../src/services/floodReportWorkflowService.js';

/**
 * Minimal transactional Firestore double for contract tests: collections, doc get/create,
 * where (==, in, >=), orderBy, startAfter on the first order field, limit, and
 * serialised transactions with get/create/set/update. Never a production fallback.
 */
class FakeFirestore {
  constructor() {
    this.rows = new Map();
    this.tail = Promise.resolve();
  }

  collection(name) {
    return new FakeQuery(this, name);
  }

  runTransaction(work) {
    const run = this.tail.then(async () => {
      const writes = [];
      const tx = {
        get: async (target) => (target instanceof FakeQuery ? target.get() : target.get()),
        create: (ref, data) => writes.push(['create', ref, data]),
        set: (ref, data) => writes.push(['set', ref, data]),
        update: (ref, data) => writes.push(['update', ref, data]),
      };
      const result = await work(tx);
      for (const [op, ref, data] of writes) {
        const key = `${ref.col}/${ref.id}`;
        if (op === 'create' && this.rows.has(key)) throw new Error('already exists');
        const next = op === 'update' ? { ...this.rows.get(key), ...data } : data;
        this.rows.set(key, structuredClone(next));
      }
      return result;
    });
    this.tail = run.catch(() => {});
    return run;
  }
}

class FakeQuery {
  constructor(db, col, filters = [], orders = [], after = null, max = null) {
    Object.assign(this, { db, col, filters, orders, after, max });
  }

  doc(id) {
    const { db, col } = this;
    const key = `${col}/${id}`;
    return {
      id,
      col,
      get: async () => ({ exists: db.rows.has(key), data: () => structuredClone(db.rows.get(key)) }),
      create: async (data) => {
        if (db.rows.has(key)) throw new Error('already exists');
        db.rows.set(key, structuredClone(data));
      },
    };
  }

  where(field, op, value) {
    return new FakeQuery(this.db, this.col, [...this.filters, [field, op, value]], this.orders, this.after, this.max);
  }

  orderBy(field, dir = 'asc') {
    return new FakeQuery(this.db, this.col, this.filters, [...this.orders, [field, dir]], this.after, this.max);
  }

  startAfter(value) {
    return new FakeQuery(this.db, this.col, this.filters, this.orders, value, this.max);
  }

  limit(n) {
    return new FakeQuery(this.db, this.col, this.filters, this.orders, this.after, n);
  }

  async get() {
    const prefix = `${this.col}/`;
    let docs = [...this.db.rows.entries()]
      .filter(([k]) => k.startsWith(prefix))
      .map(([k, v]) => ({ id: k.slice(prefix.length), v }))
      .filter(({ v }) => this.filters.every(([f, op, val]) => (op === '==' ? v[f] === val : op === 'in' ? val.includes(v[f]) : v[f] >= val)));
    const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    docs.sort((a, b) => {
      for (const [f, dir] of this.orders) {
        const c = cmp(a.v[f], b.v[f]) * (dir === 'desc' ? -1 : 1);
        if (c) return c;
      }
      return 0;
    });
    if (this.after !== null && this.orders.length) {
      const [f, dir] = this.orders[0];
      docs = docs.filter(({ v }) => (dir === 'desc' ? v[f] < this.after : v[f] > this.after));
    }
    if (this.max !== null) docs = docs.slice(0, this.max);
    return { docs: docs.map(({ id, v }) => ({ id, exists: true, data: () => structuredClone(v) })) };
  }
}

// Synthetic records only.
const NOW = Date.parse('2026-12-08T10:00:00.000Z');
const at = (m) => new Date(NOW - m * 60000).toISOString();
const reportRec = (id, over = {}) => ({
  id, areaId: 'demo-ward-01', jurisdiction: 'demo-city-north', siteId: null, landmark: null,
  observedAt: at(10), receivedAt: at(9), measurement: { type: 'visual', band: 'knee' }, assessmentId: null, schemaVersion: 1, ...over,
});
const assessmentRec = (id, over = {}) => ({
  id, areaId: 'demo-ward-01', jurisdiction: 'demo-city-north', status: 'pending_review', version: 1,
  createdAt: at(5), updatedAt: at(5), reportIds: [], advisory: { level: 'watch', validUntil: at(-25) }, history: [], ...over,
});

const stores = [
  ['in-memory', () => new InMemoryFloodDepthStore()],
  ['firestore (test double)', () => new FirestoreFloodDepthStore(new FakeFirestore())],
];

describe.each(stores)('%s flood depth store', (_name, make) => {
  it('creates reports idempotently and refuses a reused key with a different payload', async () => {
    const store = make();
    const first = await store.createReport(reportRec('FDR-1'), { idempotencyKey: 'k1', fingerprint: 'f1' });
    expect(first.replayed).toBe(false);
    const again = await store.createReport(reportRec('FDR-2'), { idempotencyKey: 'k1', fingerprint: 'f1' });
    expect(again).toEqual({ report: expect.objectContaining({ id: 'FDR-1' }), replayed: true });
    await expect(store.createReport(reportRec('FDR-3'), { idempotencyKey: 'k1', fingerprint: 'f2' })).rejects.toMatchObject({ code: 'idempotency_conflict' });
    await store.createReport(reportRec('FDR-4'));
    expect(await store.getReport('FDR-2')).toBeNull();
    expect((await store.getReport('FDR-4')).id).toBe('FDR-4');
  });

  it('lists reports by area and time window, newest first', async () => {
    const store = make();
    await store.createReport(reportRec('FDR-a', { observedAt: at(30) }));
    await store.createReport(reportRec('FDR-b', { observedAt: at(5) }));
    await store.createReport(reportRec('FDR-c', { observedAt: at(400) }));
    await store.createReport(reportRec('FDR-d', { areaId: 'demo-ward-02', observedAt: at(1) }));
    const rows = await store.listReports({ areaId: 'demo-ward-01', sinceMs: NOW - 360 * 60000 });
    expect(rows.map((r) => r.id)).toEqual(['FDR-b', 'FDR-a']);
    expect((await store.listReports({ sinceMs: NOW - 360 * 60000 })).map((r) => r.id)).toEqual(['FDR-d', 'FDR-b', 'FDR-a']);
  });

  it('supersedes older open assessments of the same area and links reports', async () => {
    const store = make();
    await store.createReport(reportRec('FDR-1'));
    await store.createAssessment(assessmentRec('FDA-old', { createdAt: at(20) }));
    await store.createAssessment(assessmentRec('FDA-other', { areaId: 'demo-ward-02', createdAt: at(20) }));
    const { superseded } = await store.createAssessment(assessmentRec('FDA-new', { reportIds: ['FDR-1', 'FDR-missing'] }));
    expect(superseded).toEqual(['FDA-old']);
    expect(await store.getAssessment('FDA-old')).toMatchObject({ status: 'superseded', supersededBy: 'FDA-new', version: 2 });
    expect((await store.getAssessment('FDA-other')).status).toBe('pending_review');
    expect((await store.getReport('FDR-1')).assessmentId).toBe('FDA-new');
  });

  it('uses optimistic concurrency on decisions and supersedes an older published advisory', async () => {
    const store = make();
    await store.createAssessment(assessmentRec('FDA-pub', { status: 'published', createdAt: at(40) }));
    await store.createAssessment(assessmentRec('FDA-p', { createdAt: at(5) }));
    const current = await store.getAssessment('FDA-p');
    await expect(store.updateAssessment({ ...current, status: 'published', version: 2 }, 7)).rejects.toMatchObject({ code: 'version_conflict' });
    const { superseded } = await store.updateAssessment({ ...current, status: 'published', version: 2, updatedAt: at(1) }, 1);
    expect(superseded).toEqual(['FDA-pub']);
    expect((await store.getAssessment('FDA-pub')).status).toBe('superseded');
    await expect(store.updateAssessment({ ...current, id: 'FDA-none' }, 1)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('scopes and pages assessments, and refuses a forged cursor', async () => {
    const store = make();
    for (let i = 0; i < 5; i += 1) {
      await store.createAssessment(assessmentRec(`FDA-n${i}`, { status: 'no_advisory', createdAt: at(50 - i) }));
    }
    await store.createAssessment(assessmentRec('FDA-s1', { areaId: 'demo-ward-07', jurisdiction: 'demo-city-south', status: 'no_advisory', createdAt: at(1) }));
    expect((await store.listAssessments({ jurisdictions: '' })).items).toEqual([]);
    expect((await store.listAssessments({ jurisdictions: 'demo-city-south' })).items.map((r) => r.id)).toEqual(['FDA-s1']);
    expect((await store.listAssessments({ jurisdictions: '*' })).items).toHaveLength(6);
    const page1 = await store.listAssessments({ jurisdictions: 'demo-city-north', limit: 2 });
    expect(page1.items.map((r) => r.id)).toEqual(['FDA-n4', 'FDA-n3']);
    const page2 = await store.listAssessments({ jurisdictions: 'demo-city-north', limit: 2, cursor: page1.nextCursor });
    expect(page2.items.map((r) => r.id)).toEqual(['FDA-n2', 'FDA-n1']);
    const page3 = await store.listAssessments({ jurisdictions: 'demo-city-north', limit: 2, cursor: page2.nextCursor });
    expect(page3).toEqual({ items: [expect.objectContaining({ id: 'FDA-n0' })], nextCursor: null });
    await expect(store.listAssessments({ cursor: 'not a cursor!' })).rejects.toBeInstanceOf(FloodStoreError);
    await expect(store.listAssessments({ cursor: Buffer.from('../../etc').toString('base64url') })).rejects.toMatchObject({ code: 'invalid_cursor' });
  });

  it('keeps a verifiable audit hash chain and filters it by jurisdiction', async () => {
    const store = make();
    for (const [i, j] of [[1, 'demo-city-north'], [2, 'demo-city-south'], [3, 'demo-city-north']]) {
      await store.appendAudit({ at: at(10 - i), type: 'flood.report_received', actorRef: `u-${i}`, subjectId: `FDR-${i}`, detail: { areaId: 'x' }, role: 'citizen', jurisdiction: j });
    }
    const all = await store.listAudit({ jurisdictions: '*', limit: 10 });
    expect(all.map((e) => e.seq)).toEqual([3, 2, 1]);
    expect(verifyAuditChain([...all].reverse())).toEqual({ ok: true, brokenAt: null });
    expect((await store.listAudit({ jurisdictions: 'demo-city-south' })).map((e) => e.seq)).toEqual([2]);
  });

  it('filters notifications by audience, area and scope, and lists readings newest first', async () => {
    const store = make();
    await store.appendNotification({ id: 'FDN-1', at: at(3), audience: 'public', kind: 'advisory_published', areaId: 'demo-ward-01', jurisdiction: 'demo-city-north' });
    await store.appendNotification({ id: 'FDN-2', at: at(2), audience: 'officers', kind: 'review_needed', areaId: 'demo-ward-07', jurisdiction: 'demo-city-south' });
    await store.appendNotification({ id: 'FDN-3', at: at(1), audience: 'public', kind: 'advisory_published', areaId: 'demo-ward-07', jurisdiction: 'demo-city-south' });
    expect((await store.listNotifications({ audience: 'public' })).map((n) => n.id)).toEqual(['FDN-3', 'FDN-1']);
    expect((await store.listNotifications({ audience: 'public', areaId: 'demo-ward-01' })).map((n) => n.id)).toEqual(['FDN-1']);
    expect(await store.listNotifications({ audience: 'officers', jurisdictions: 'demo-city-north' })).toEqual([]);
    await store.addReading({ id: 'FDO-1', kind: 'rainfall', areaId: 'demo-ward-07', jurisdiction: 'demo-city-south', mmPerHour: 3, observedAt: at(30) });
    await store.addReading({ id: 'FDO-2', kind: 'rainfall', areaId: 'demo-ward-07', jurisdiction: 'demo-city-south', mmPerHour: 9, observedAt: at(2) });
    expect((await store.listReadings({ areaId: 'demo-ward-07' })).map((r) => r.id)).toEqual(['FDO-2', 'FDO-1']);
    expect(await store.listReadings({ jurisdictions: 'demo-city-north' })).toEqual([]);
  });
});

describe('production store selection', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetFloodDepthStoreForTests();
  });

  it('falls back to one non-persistent in-memory store when Firestore is not configured', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
    const a = await getProductionFloodDepthStore();
    const b = await getProductionFloodDepthStore();
    expect(a).toBe(b);
    expect(a).toMatchObject({ kind: 'memory', persistent: false });
  });

  it('refuses to run without Firestore when FLOOD_DEPTH_REQUIRE_FIRESTORE=true', async () => {
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
    vi.stubEnv('FLOOD_DEPTH_REQUIRE_FIRESTORE', 'true');
    await expect(getProductionFloodDepthStore()).rejects.toMatchObject({ code: 'storage_unavailable' });
  });
});
