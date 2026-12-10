import { describe, it, expect, beforeEach } from 'vitest';
import {
  MemoryDocumentDb,
  SignalOutageStore,
  SignalOutageStoreError,
  createMemorySignalOutageStore,
  getProductionSignalOutageStore,
  resetSignalOutageStoresForTests,
} from '../api/_lib/signalOutageStore.js';
import { createAuditLog, verifyAuditChain } from '../src/services/signalCrossingMonitorService.js';

// SYNTHETIC records only.
const incident = (id, over = {}) => ({ id, jurisdiction: 'IN-DL', status: 'open_unverified', tier: 'urgent', priorityScore: 130, reports: [], history: [], review: null, ...over });

function auditFrom(head, types) {
  const log = createAuditLog({ now: () => '2026-12-08T12:00:00.000Z', head });
  for (const t of types) log.append(t, { subjectId: 'inc-A' });
  return log.entries();
}

let store;
beforeEach(() => {
  store = createMemorySignalOutageStore();
  resetSignalOutageStoresForTests();
});

describe('signal outage store (#2743)', () => {
  it('reports what kind of storage it is', () => {
    expect(store.info()).toEqual({ kind: 'memory', persistent: false });
    expect(new SignalOutageStore(new MemoryDocumentDb()).info()).toEqual({ kind: 'firestore', persistent: true });
    expect(() => new SignalOutageStore(null)).toThrow(SignalOutageStoreError);
  });

  it('writes incidents, reports, notifications and audit entries in one transaction', async () => {
    const result = await store.transact('IN-DL', { loadOpen: true, reportId: 'r1' }, async (state) => {
      expect(state).toEqual({ jurisdiction: 'IN-DL', auditHead: null, incidents: [], existingReport: null });
      return {
        result: { ok: true },
        writes: {
          incidents: [incident('inc-A')],
          reports: [{ reportId: 'r1', reporterBucket: 'b1', incidentId: 'inc-A', submittedAt: '2026-12-08T12:00:00.000Z' }],
          notifications: [{ id: 'n1', createdAt: '2026-12-08T12:00:00.000Z', to: 'review_lead' }],
          audit: auditFrom(null, ['incident.created', 'review.enqueued']),
        },
      };
    });
    expect(result).toEqual({ ok: true });
    expect((await store.getIncident('inc-A')).status).toBe('open_unverified');
    expect(await store.getIncident('inc-A')).not.toHaveProperty('queueKey');
    expect(await store.listReportsByReporter('b1')).toHaveLength(1);
    expect(await store.listNotifications('IN-DL')).toHaveLength(1);
    expect(await store.getAuditHead('IN-DL')).toMatchObject({ seq: 2 });
  });

  it('continues the audit chain across transactions and lists it newest first', async () => {
    await store.transact('IN-DL', {}, async (s) => ({ result: 1, writes: { audit: auditFrom(s.auditHead, ['a.one', 'a.two']) } }));
    await store.transact('IN-DL', {}, async (s) => {
      expect(s.auditHead.seq).toBe(2);
      return { result: 2, writes: { audit: auditFrom(s.auditHead, ['a.three']) } };
    });
    const entries = await store.listAudit('IN-DL');
    expect(entries.map((e) => e.seq)).toEqual([3, 2, 1]);
    expect(verifyAuditChain([...entries].reverse()).ok).toBe(true);
    expect(await store.listAudit('IN-KA')).toEqual([]);
    expect(await store.getAuditHead('IN-KA')).toBeNull();
  });

  it('keeps open and closed queues apart and loads only what a step needs', async () => {
    await store.transact('IN-DL', {}, async () => ({
      result: null,
      writes: { incidents: [incident('inc-A'), incident('inc-B', { status: 'verified' }), incident('inc-C', { status: 'resolved' }), incident('inc-D', { status: 'dismissed' })] },
    }));
    await store.transact('IN-KA', {}, async () => ({ result: null, writes: { incidents: [incident('inc-K', { jurisdiction: 'IN-KA' })] } }));
    expect((await store.listIncidents('IN-DL', { view: 'open' })).map((d) => d.id).sort()).toEqual(['inc-A', 'inc-B']);
    expect((await store.listIncidents('IN-DL', { view: 'closed' })).map((d) => d.id).sort()).toEqual(['inc-C', 'inc-D']);
    expect(await store.listIncidents('IN-DL', { view: 'all' })).toHaveLength(4);
    await store.transact('IN-DL', { loadOpen: true }, async (s) => {
      expect(s.incidents.map((d) => d.id).sort()).toEqual(['inc-A', 'inc-B']);
      return { result: null, writes: null };
    });
    await store.transact('IN-DL', { incidentId: 'inc-C' }, async (s) => {
      expect(s.incidents.map((d) => d.id)).toEqual(['inc-C']);
      return { result: null, writes: null };
    });
    expect((await store.getIncidents(['inc-A', 'inc-K', 'inc-A', 'nope'])).map((d) => d.id)).toEqual(['inc-A', 'inc-K']);
  });

  it('refuses to write an incident into another jurisdiction and leaves nothing behind on failure', async () => {
    await expect(store.transact('IN-DL', {}, async () => ({ result: null, writes: { incidents: [incident('inc-X', { jurisdiction: 'IN-KA' })] } })))
      .rejects.toMatchObject({ code: 'jurisdiction_mismatch' });
    await expect(store.transact('IN-DL', {}, async () => { throw new Error('work failed'); })).rejects.toThrow('work failed');
    expect(await store.listIncidents('IN-DL', { view: 'all' })).toEqual([]);
    expect(await store.listIncidents('IN-KA', { view: 'all' })).toEqual([]);
  });

  it('serialises concurrent transactions so the second sees the first', async () => {
    const step = (name) => store.transact('IN-DL', {}, async (s) => {
      await new Promise((r) => setTimeout(r, 5));
      return { result: s.auditHead ? s.auditHead.seq : 0, writes: { audit: auditFrom(s.auditHead, [name]) } };
    });
    const results = await Promise.all([step('c.one'), step('c.two'), step('c.three')]);
    expect(results).toEqual([0, 1, 2]);
    expect(verifyAuditChain([...(await store.listAudit('IN-DL'))].reverse()).ok).toBe(true);
  });

  it('behaves like Firestore: no read after a write, bounded size', async () => {
    const db = new MemoryDocumentDb({ maxDocs: 1 });
    await expect(db.runTransaction(async (tx) => {
      tx.set(db.collection('x').doc('a'), { v: 1 });
      await tx.get(db.collection('x').doc('a'));
    })).rejects.toThrow(/reads to be executed before all writes/);
    await expect(db.runTransaction(async (tx) => {
      tx.set(db.collection('x').doc('a'), { v: 1 });
      tx.set(db.collection('x').doc('b'), { v: 2 });
    })).rejects.toMatchObject({ code: 'store_full' });
    expect(() => db.collection('x').doc('a/b')).toThrow(SignalOutageStoreError);
    expect(() => db.collection('x').where('v', '>', 1)).toThrow(SignalOutageStoreError);
  });

  it('uses Firestore when configured, memory in development, and refuses memory in production', async () => {
    const fakeFirestore = new MemoryDocumentDb();
    const fs = await getProductionSignalOutageStore({ env: { NODE_ENV: 'production' }, getDb: async () => fakeFirestore });
    expect(fs.info()).toEqual({ kind: 'firestore', persistent: true });

    await expect(getProductionSignalOutageStore({ env: { NODE_ENV: 'production' }, getDb: async () => null })).rejects.toMatchObject({ code: 'storage_unavailable' });
    await expect(getProductionSignalOutageStore({ env: { VERCEL_ENV: 'preview' }, getDb: async () => { throw new Error('bad key'); } })).rejects.toMatchObject({ code: 'storage_unavailable' });
    const demo = await getProductionSignalOutageStore({ env: { NODE_ENV: 'production', SIGNAL_OUTAGE_ALLOW_MEMORY_STORE: 'true' }, getDb: async () => null });
    expect(demo.info()).toEqual({ kind: 'memory', persistent: false });
    const dev = await getProductionSignalOutageStore({ env: { NODE_ENV: 'development' }, getDb: async () => null });
    expect(dev).toBe(demo);
  });
});
