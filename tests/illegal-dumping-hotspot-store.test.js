import { describe, it, expect, beforeEach } from 'vitest';
import {
  COLLECTIONS,
  FirestoreIllegalDumpingStore,
  InMemoryIllegalDumpingStore,
  getProductionIllegalDumpingStore,
  resetIllegalDumpingStoresForTests,
} from '../api/_lib/illegalDumpingHotspotStore.js';
import { verifyAuditChain } from '../src/services/dumpingHotspotService.js';
import { buildService, buildSyntheticDemoState, collectChanges, reportIdFor } from '../src/services/illegalDumpingWorkflowService.js';
import { FakeFirestore } from './helpers/fakeFirestore.js';

// All records are SYNTHETIC.
const NOW = Date.parse('2026-12-09T10:00:00Z');
const iso = new Date(NOW).toISOString();
const SITE = { lat: 12.9784, lon: 77.6408 };

/** One submitted report as store changes, built through the real service. */
async function submitChanges(store, n, bucket) {
  const state = await store.loadState();
  const svc = buildService(state, { now: () => iso, nowMs: () => NOW });
  const out = svc.submitCitizenReport({
    reportId: reportIdFor(bucket, `submission-${n}`), wardId: 'ward-101', location: SITE, observedOn: '2026-12-08',
    wasteType: 'bulk', description: `Synthetic store test report number ${n}.`,
  }, { reporterBucket: bucket });
  expect(out.ok).toBe(true);
  return { state, changes: collectChanges(state, svc.exportState(), { nowIso: iso }) };
}

const notification = (id, seq, recipient, audience, wardId) => ({ id, seq, recipient, audience, wardId, kind: 'k', text: 't', subjectId: 's', createdAt: iso });

function storeContract(name, makeStore) {
  describe(`${name} store`, () => {
    it('commits changes, bumps the version and keeps one linear audit chain', async () => {
      const store = makeStore();
      for (const [n, b] of [[1, 'rb-alpha'], [2, 'rb-bravo']]) {
        const { state, changes } = await submitChanges(store, n, b);
        await store.commit({ ...changes, expectedVersion: state.version });
      }
      const state = await store.loadState();
      expect(state.version).toBe(2);
      expect(state.reports).toHaveLength(2);
      expect(state.reports.every((r) => r.submittedAt === iso)).toBe(true);
      const audit = await store.listAudit({ limit: 100 });
      expect(audit[0].seq).toBeGreaterThan(audit[audit.length - 1].seq); // newest first
      expect(verifyAuditChain([...audit].reverse()).ok).toBe(true);
      expect(state.auditHead).toEqual({ seq: audit[0].seq, hash: audit[0].hash });
    });

    it('refuses a stale write so a concurrent request can retry', async () => {
      const store = makeStore();
      const a = await submitChanges(store, 1, 'rb-alpha');
      const b = await submitChanges(store, 2, 'rb-bravo');
      await store.commit({ ...a.changes, expectedVersion: a.state.version });
      await expect(store.commit({ ...b.changes, expectedVersion: b.state.version })).rejects.toMatchObject({ code: 'version_conflict' });
      expect((await store.loadState()).reports).toHaveLength(1);
      const retry = await submitChanges(store, 2, 'rb-bravo');
      await store.commit({ ...retry.changes, expectedVersion: retry.state.version });
      expect((await store.loadState()).reports).toHaveLength(2);
      expect(verifyAuditChain([...(await store.listAudit({ limit: 100 }))].reverse()).ok).toBe(true);
    });

    it('refuses audit entries that do not continue the stored chain, and oversized commits', async () => {
      const store = makeStore();
      const { state, changes } = await submitChanges(store, 1, 'rb-alpha');
      const broken = { ...changes, auditEntries: changes.auditEntries.map((e, i) => (i === 0 ? { ...e, seq: 7 } : e)), expectedVersion: state.version };
      await expect(store.commit(broken)).rejects.toMatchObject({ code: 'audit_chain_mismatch' });
      const huge = { ...changes, expectedVersion: state.version, notifications: Array.from({ length: 500 }, (_, i) => notification(`nt-${i}`, 1, 'rb-alpha', 'reporter', 'ward-101')) };
      await expect(store.commit(huge)).rejects.toMatchObject({ code: 'commit_too_large' });
      await expect(store.commit({ ...changes })).rejects.toMatchObject({ code: 'invalid_commit' });
      expect((await store.loadState()).version).toBe(0);
    });

    it('lists notifications for a reporter and for staff ward feeds, newest first', async () => {
      const store = makeStore();
      const { state, changes } = await submitChanges(store, 1, 'rb-alpha');
      await store.commit({
        ...changes, expectedVersion: state.version,
        notifications: [
          notification('nt-a', 1, 'rb-alpha', 'reporter', 'ward-101'),
          notification('nt-b', 2, 'staff:ward-101', 'staff', 'ward-101'),
          notification('nt-c', 3, 'staff:ward-102', 'staff', 'ward-102'),
          notification('nt-d', 4, 'rb-bravo', 'reporter', 'ward-101'),
        ],
      });
      expect((await store.listNotifications({ reporter: 'rb-alpha' })).map((n) => n.id)).toEqual(['nt-a']);
      expect((await store.listNotifications({ reporter: 'rb-alpha', staffWards: ['ward-101'] })).map((n) => n.id)).toEqual(['nt-b', 'nt-a']);
      expect((await store.listNotifications({ staffWards: ['*'] })).map((n) => n.id)).toEqual(['nt-c', 'nt-b']);
      expect((await store.listNotifications({ staffWards: ['*'], limit: 1 })).map((n) => n.id)).toEqual(['nt-c']);
      expect(await store.listNotifications({})).toEqual([]);
    });

    it('loads copies, so a caller cannot change stored records by accident', async () => {
      const store = makeStore();
      const { state, changes } = await submitChanges(store, 1, 'rb-alpha');
      await store.commit({ ...changes, expectedVersion: state.version });
      const loaded = await store.loadState();
      loaded.reports[0].humanLabel = 'dumping';
      expect((await store.loadState()).reports[0].humanLabel).toBeNull();
    });
  });
}

storeContract('in-memory', () => new InMemoryIllegalDumpingStore());
storeContract('Firestore', () => new FirestoreIllegalDumpingStore(new FakeFirestore()));

describe('Firestore layout', () => {
  it('uses server-only collections, padded audit ids and one transaction per commit', async () => {
    const db = new FakeFirestore();
    const store = new FirestoreIllegalDumpingStore(db);
    const { state, changes } = await submitChanges(store, 1, 'rb-alpha');
    await store.commit({ ...changes, expectedVersion: state.version });
    expect(db.transactions).toBe(1);
    expect(db.data.get(`${COLLECTIONS.meta}/state`)).toMatchObject({ version: 1, auditSeq: changes.auditEntries.length });
    expect(db.data.has(`${COLLECTIONS.audit}/000000000001`)).toBe(true);
    expect(db.data.has(`${COLLECTIONS.reports}/${changes.reports[0].reportId}`)).toBe(true);
    // A second instance (another serverless invocation) sees the same state.
    const again = await new FirestoreIllegalDumpingStore(db).loadState();
    expect(again.version).toBe(1);
    expect(again.reports).toHaveLength(1);
    expect(db.queries.find((q) => q.collection === COLLECTIONS.reports)).toMatchObject({ order: { field: 'submittedAt', dir: 'desc' } });
  });

  it('staff ward feeds use an "in" query on the ward recipients', async () => {
    const db = new FakeFirestore();
    const store = new FirestoreIllegalDumpingStore(db);
    await store.listNotifications({ staffWards: ['ward-101', 'ward-102'] });
    expect(db.queries.at(-1).filters).toEqual([{ field: 'recipient', op: 'in', value: ['staff:ward-101', 'staff:ward-102'] }]);
  });
});

describe('store selection', () => {
  beforeEach(() => resetIllegalDumpingStoresForTests());

  it('uses Firestore when Firebase Admin is configured', async () => {
    const store = await getProductionIllegalDumpingStore({ env: { VERCEL_ENV: 'production' }, getDb: async () => new FakeFirestore() });
    expect(store.kind).toBe('firestore');
  });

  it('refuses the in-memory fallback in production unless explicitly allowed', async () => {
    await expect(getProductionIllegalDumpingStore({ env: { VERCEL_ENV: 'production' }, getDb: async () => null })).rejects.toMatchObject({ code: 'storage_unavailable' });
    const allowed = await getProductionIllegalDumpingStore({ env: { VERCEL_ENV: 'production', ILLEGAL_DUMPING_ALLOW_MEMORY_STORE: 'true' }, getDb: async () => null });
    expect(allowed.kind).toBe('memory');
  });

  it('falls back to a synthetic in-memory store in development and preview', async () => {
    const store = await getProductionIllegalDumpingStore({ env: { VERCEL_ENV: 'preview' }, getDb: async () => null });
    expect(store.kind).toBe('memory');
    const state = await store.loadState();
    expect(state.reports.length).toBe(buildSyntheticDemoState(NOW).reports.length);
    expect(state.reports.every((r) => r.description.startsWith('Synthetic demo'))).toBe(true);
    expect(await getProductionIllegalDumpingStore({ env: {}, getDb: async () => null })).toBe(store);
  });
});
