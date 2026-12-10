import { describe, it, expect } from 'vitest';
import {
  FirestoreTreeHealthStore, InMemoryTreeHealthStore, TREE_HEALTH_COLLECTIONS, decodeCursor, encodeCursor,
  getProductionTreeHealthStore,
} from '../api/_lib/treeHealthReportStore.js';
import { applyCaseAction, buildTreeRegistry, resolveWorkflowActor, submitCitizenReport } from '../src/services/treeHealthReportWorkflow.js';
import { TreeHealthFirestoreFixture } from './helpers/treeHealthFirestore.js';

// SYNTHETIC records built through the workflow from the demo tree register.
const NOW = Date.parse('2026-12-09T08:00:00Z');
const TREES = buildTreeRegistry().filter((t) => t.jurisdictionId === 'blr');
const citizen = resolveWorkflowActor({ actorId: 'user_store_citizen', role: 'citizen' }, { salt: 's' });
const other = resolveWorkflowActor({ actorId: 'user_store_other', role: 'citizen' }, { salt: 's' });
const arborist = resolveWorkflowActor({ actorId: 'user_store_arb', role: 'admin', treeRole: 'arborist', jurisdictionId: 'blr' }, { salt: 's' });

const report = (n, over = {}, who = citizen, nowMs = NOW) => submitCitizenReport({
  body: { reportId: `rep-store-${'abcdefghij'[n]}`, jurisdictionId: 'blr', declaredIssue: 'fallen_branch', exposure: 'footpath', safetyAcknowledged: true, location: { lat: 12.9 + n * 0.01, lon: 77.5 }, ...over },
  actor: who, nowMs, trees: TREES,
});

const stores = [
  ['in-memory', () => new InMemoryTreeHealthStore()],
  ['firestore (test double)', () => new FirestoreTreeHealthStore(new TreeHealthFirestoreFixture())],
];

describe.each(stores)('tree-health store contract: %s', (_name, make) => {
  it('creates, refuses duplicates and updates with an optimistic version check', async () => {
    const store = make();
    const r = report(1);
    const saved = await store.commitCase({ record: r.record, auditEntries: r.auditEntries });
    expect(saved.version).toBe(1);
    await expect(store.commitCase({ record: r.record })).rejects.toMatchObject({ code: 'exists' });
    const claimed = applyCaseAction({ record: saved, action: 'claim', actor: arborist, nowMs: NOW + 1000, trees: TREES });
    await expect(store.commitCase({ record: claimed.record, expectedVersion: 7 })).rejects.toMatchObject({ code: 'conflict' });
    await store.commitCase({ record: claimed.record, expectedVersion: claimed.expectedVersion, auditEntries: claimed.auditEntries });
    expect((await store.getCase(saved.id)).review.status).toBe('in_review');
    await expect(store.commitCase({ record: { ...claimed.record, id: 'tc-pppppppppppppppppppppppp' }, expectedVersion: 1 })).rejects.toMatchObject({ code: 'not_found' });
    await expect(store.commitCase({ record: { id: 'bad id' } })).rejects.toMatchObject({ code: 'invalid_record' });
    expect(await store.getCase('tc-oooooooooooooooooooooooo')).toBeNull();
  });

  it('keeps one verifiable audit chain across commits and lists entries per case', async () => {
    const store = make();
    const a = report(1);
    const b = report(2);
    await store.commitCase({ record: a.record, auditEntries: a.auditEntries });
    await store.commitCase({ record: b.record, auditEntries: b.auditEntries });
    await store.appendAudit([{ at: '2026-12-09T08:00:01.000Z', type: 'access.denied', actorId: other.ref, actorRole: 'reporter', subjectId: a.record.id, data: { action: 'view_cases' } }]);
    const chain = await store.verifyAudit();
    expect(chain.ok).toBe(true);
    expect(chain.length).toBe(7);
    const forA = await store.listAudit({ subjectId: a.record.id });
    expect(forA.map((e) => e.type)).toEqual(['access.denied', 'review.enqueued', 'case.created']);
    expect(forA[0].seq).toBeGreaterThan(forA[1].seq);
    expect((await store.listAudit({ limit: 2 })).map((e) => e.seq)).toEqual([7, 6]);
  });

  it('lists by priority with cursor pages, jurisdiction and open filters', async () => {
    const store = make();
    const issues = ['fallen_branch', 'hanging_branch', 'trunk_damage', 'canopy_stress', 'leaning_tree'];
    for (let i = 0; i < 5; i += 1) {
      const r = report(i, { declaredIssue: issues[i] });
      await store.commitCase({ record: r.record, auditEntries: r.auditEntries });
    }
    const first = await store.listCases({ jurisdictionId: 'blr', open: true, limit: 2 });
    expect(first.items.map((c) => c.effectiveIssue)).toEqual(['trunk_damage', 'hanging_branch']);
    expect(first.nextCursor).toBeTruthy();
    const second = await store.listCases({ jurisdictionId: 'blr', open: true, limit: 2, cursor: first.nextCursor });
    expect(second.items.map((c) => c.effectiveIssue)).toEqual(['leaning_tree', 'fallen_branch']);
    const third = await store.listCases({ jurisdictionId: 'blr', open: true, limit: 2, cursor: second.nextCursor });
    expect(third.items.map((c) => c.effectiveIssue)).toEqual(['canopy_stress']);
    expect(third.nextCursor).toBeNull();
    expect((await store.listCases({ jurisdictionId: 'del', open: true })).items).toEqual([]);
    expect((await store.listCases({ jurisdictionId: 'blr', open: false })).items).toEqual([]);
    await expect(store.listCases({ jurisdictionId: 'blr', cursor: 'not a cursor' })).rejects.toMatchObject({ code: 'invalid_cursor' });
  });

  it('finds recent open cases for merging and a reporter\'s own cases', async () => {
    const store = make();
    const old = report(1, {}, citizen, NOW - 30 * 3600000);
    const fresh = report(2, {}, other);
    await store.commitCase({ record: old.record });
    await store.commitCase({ record: fresh.record });
    const recent = await store.listRecentOpenCases({ jurisdictionId: 'blr', sinceIso: new Date(NOW - 24 * 3600000).toISOString() });
    expect(recent.map((c) => c.id)).toEqual([fresh.record.id]);
    expect((await store.listCasesByReporter(citizen.ref)).map((c) => c.id)).toEqual([old.record.id]);
    expect(await store.listCasesByReporter('a_nobody')).toEqual([]);
  });

  it('stores manual weather alerts once per id', async () => {
    const store = make();
    const alert = { id: 'wx-abcdefabcdefabcdefab', jurisdictionId: 'blr', type: 'strong_wind', severity: 'watch', startsAt: '2026-12-09T06:00:00Z', endsAt: '2026-12-09T20:00:00Z', source: 'manual' };
    expect((await store.saveWeatherAlert(alert)).created).toBe(true);
    expect((await store.saveWeatherAlert(alert)).created).toBe(false);
    expect(await store.listWeatherAlerts({ jurisdictionId: 'blr' })).toHaveLength(1);
    expect(await store.listWeatherAlerts({ jurisdictionId: 'del' })).toHaveLength(0);
  });
});

describe('Firestore store specifics', () => {
  it('writes cases and padded audit documents in one transaction and uses the indexed queries', async () => {
    const db = new TreeHealthFirestoreFixture();
    const store = new FirestoreTreeHealthStore(db);
    const r = report(1);
    await store.commitCase({ record: r.record, auditEntries: r.auditEntries });
    expect([...db.table(TREE_HEALTH_COLLECTIONS.audit).keys()]).toEqual(['000000000001', '000000000002', '000000000003']);
    expect(db.table(TREE_HEALTH_COLLECTIONS.auditHead).get('head').seq).toBe(3);
    await store.listCases({ jurisdictionId: 'blr', open: true });
    expect(db.queries.at(-1)).toMatchObject({
      collection: TREE_HEALTH_COLLECTIONS.cases,
      filters: [['jurisdictionId', '==', 'blr'], ['open', '==', true]],
      orders: [['urgencyScore', 'desc'], ['id', 'asc']],
    });
    expect(store).toMatchObject({ kind: 'firestore', persistent: true });
  });

  it('rejects a commit whose version changed in between and leaves the audit chain untouched', async () => {
    const db = new TreeHealthFirestoreFixture();
    const store = new FirestoreTreeHealthStore(db);
    const r = report(1);
    await store.commitCase({ record: r.record, auditEntries: r.auditEntries });
    const claim = applyCaseAction({ record: r.record, action: 'claim', actor: arborist, nowMs: NOW + 1, trees: TREES });
    await store.commitCase({ record: claim.record, expectedVersion: 1, auditEntries: claim.auditEntries });
    await expect(store.commitCase({ record: claim.record, expectedVersion: 1, auditEntries: claim.auditEntries })).rejects.toMatchObject({ code: 'conflict' });
    expect((await store.verifyAudit()).length).toBe(4);
  });
});

describe('store selection and cursors', () => {
  it('uses Firestore when configured, refuses memory in Vercel production, and falls back to memory elsewhere', async () => {
    const db = new TreeHealthFirestoreFixture();
    expect((await getProductionTreeHealthStore({ getDb: async () => db, env: {} })).kind).toBe('firestore');
    await expect(getProductionTreeHealthStore({ getDb: async () => null, env: { VERCEL_ENV: 'production' } })).rejects.toMatchObject({ code: 'storage_unavailable' });
    const memory = await getProductionTreeHealthStore({ getDb: async () => null, env: { VERCEL_ENV: 'preview' } });
    expect(memory).toMatchObject({ kind: 'memory', persistent: false });
  });

  it('round-trips cursors and rejects tampered ones', () => {
    const c = encodeCursor(112, 'tc-abcdefghijklmnopabcdefgh');
    expect(decodeCursor(c)).toEqual([112, 'tc-abcdefghijklmnopabcdefgh']);
    expect(decodeCursor('')).toBeNull();
    expect(() => decodeCursor(encodeCursor('x', 'tc-abc'))).toThrow('invalid_cursor');
    expect(() => decodeCursor('a'.repeat(300))).toThrow('invalid_cursor');
  });
});
