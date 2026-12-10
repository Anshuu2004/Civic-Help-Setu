import { describe, it, expect } from 'vitest';
import {
  FirestorePublicAssetDamageStore,
  InMemoryPublicAssetDamageStore,
  PublicAssetStoreError,
  decodeCursor,
  encodeCursor,
  getProductionPublicAssetDamageStore,
  resetMemoryPublicAssetDamageStoreForTests,
} from './publicAssetDamageStore.js';
import { PublicAssetFirestoreFixture } from '../../tests/helpers/publicAssetDamageFirestore.js';
import {
  applyStaffAction,
  createIntakeRecord,
  globalAuditEntry,
  normaliseCitizenSubmission,
  reporterHashFor,
  staffPseudonym,
  submissionFingerprint,
} from '../../src/services/publicAssetDamageWorkflow.js';
import { getDefaultPublicAssetRegistry } from '../../src/services/publicAssetRegistry.js';

// Synthetic accounts and assets only.
const NOW = Date.parse('2026-12-09T10:00:00.000Z');
const SALT = 'store-test-salt-0123';
const registry = getDefaultPublicAssetRegistry();
const reviewer = { type: 'human', id: staffPseudonym('user_staff', SALT), role: 'reviewer' };

function build(i, { assetId = 'SYN-BLR-BEN-001', actor = 'user_citizen', at = NOW + i * 1000, clientRequestId = `req-${String(i).padStart(6, '0')}` } = {}) {
  const asset = registry.get(assetId);
  const checked = normaliseCitizenSubmission(
    { clientRequestId, assetClass: asset.assetClass, defects: asset.assetClass === 'bench' ? ['broken_slat'] : ['corrosion'], assetId, capturedAt: new Date(at - 60000).toISOString() },
    { now: at, registry }
  );
  const { record, notifications } = createIntakeRecord(checked.value, { reportId: `PAD-${String(i).padStart(4, '0')}`, reporterRef: actor, registry, now: at, salt: SALT });
  return {
    record,
    clientRequestId,
    fingerprint: submissionFingerprint(checked.value),
    notifications,
    auditEntries: [globalAuditEntry(record, { action: 'report.submitted', actorRole: 'citizen', actorRef: 'citizen', atMs: at })],
  };
}

const factories = [
  ['memory', () => ({ store: new InMemoryPublicAssetDamageStore(), db: null })],
  [
    'firestore',
    () => {
      const db = new PublicAssetFirestoreFixture();
      return { store: new FirestorePublicAssetDamageStore(db), db };
    },
  ],
];

describe.each(factories)('%s public-asset damage store contract (#2749)', (kind, make) => {
  it('creates a report once and replays the same record for a retried request', async () => {
    const { store } = make();
    expect(store.kind).toBe(kind);
    const first = build(1);
    const created = await store.createReport(first);
    expect(created).toMatchObject({ replayed: false, record: { reportId: 'PAD-0001', version: 1 } });
    const retry = build(1);
    retry.record = { ...retry.record, reportId: 'PAD-9999' };
    const replay = await store.createReport(retry);
    expect(replay.replayed).toBe(true);
    expect(replay.record.reportId).toBe('PAD-0001');
    expect(replay.record).not.toHaveProperty('sortKey');
    expect(await store.getReport('PAD-9999')).toBeNull();
  });

  it('refuses a reused request id with a different report', async () => {
    const { store } = make();
    await store.createReport(build(1));
    const changed = build(2, { clientRequestId: 'req-000001' });
    await expect(store.createReport(changed)).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('keeps request ids separate per reporter', async () => {
    const { store } = make();
    await store.createReport(build(1));
    const other = await store.createReport(build(2, { actor: 'user_other', clientRequestId: 'req-000001' }));
    expect(other.replayed).toBe(false);
  });

  it('updates with optimistic versions and writes notifications and audit entries in the same step', async () => {
    const { store } = make();
    await store.createReport(build(1));
    const mutate = (current) => {
      const out = applyStaffAction(current, { type: 'approve', note: 'confirmed' }, { actor: reviewer, now: NOW + 5000, registry });
      return { record: out.record, notifications: out.notifications, auditEntries: [globalAuditEntry(out.record, { action: 'staff.approve', actorRole: 'reviewer', actorRef: reviewer.id, atMs: NOW + 5000 })] };
    };
    await expect(store.updateReport('PAD-0001', 7, mutate)).rejects.toMatchObject({ code: 'version_conflict' });
    const updated = await store.updateReport('PAD-0001', 1, mutate);
    expect(updated).toMatchObject({ status: 'validated', version: 2 });
    expect((await store.getReport('PAD-0001')).status).toBe('validated');
    await expect(store.updateReport('PAD-0001', 1, mutate)).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(store.updateReport('PAD-0404', 1, mutate)).rejects.toMatchObject({ code: 'not_found' });
    const reporterKey = `reporter:${reporterHashFor('user_citizen', SALT)}`;
    const notes = await store.listNotifications({ recipientKey: reporterKey });
    expect(notes.map((n) => n.type)).toEqual(['status_changed', 'report_received']);
    const audit = await store.listAuditLog({ limit: 10 });
    expect(audit.map((a) => a.action)).toEqual(['staff.approve', 'report.submitted']);
    expect(JSON.stringify(audit)).not.toContain('user_citizen');
    expect(JSON.stringify(audit)).not.toContain('user_staff');
  });

  it('leaves the record unchanged when the mutation throws', async () => {
    const { store } = make();
    await store.createReport(build(1));
    await expect(store.updateReport('PAD-0001', 1, () => { throw new Error('rule failed'); })).rejects.toThrow('rule failed');
    expect((await store.getReport('PAD-0001')).version).toBe(1);
    await expect(store.updateReport('PAD-0001', 1, (c) => ({ record: c }))).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('pages the queue newest first with a cursor, filtered by jurisdiction and status', async () => {
    const { store } = make();
    for (let i = 1; i <= 5; i += 1) await store.createReport(build(i));
    await store.createReport(build(6, { assetId: 'SYN-DEL-BEN-001' }));
    const first = await store.listReports({ jurisdiction: 'Bengaluru, Karnataka', limit: 2 });
    expect(first.items.map((r) => r.reportId)).toEqual(['PAD-0005', 'PAD-0004']);
    const second = await store.listReports({ jurisdiction: 'bengaluru, karnataka', limit: 2, cursor: first.nextCursor });
    expect(second.items.map((r) => r.reportId)).toEqual(['PAD-0003', 'PAD-0002']);
    const third = await store.listReports({ jurisdiction: 'Bengaluru, Karnataka', limit: 2, cursor: second.nextCursor });
    expect(third.items.map((r) => r.reportId)).toEqual(['PAD-0001']);
    expect(third.nextCursor).toBeNull();
    expect((await store.listReports({ jurisdiction: '*', limit: 50 })).items).toHaveLength(6);
    expect((await store.listReports({ jurisdiction: 'Delhi' })).items.map((r) => r.reportId)).toEqual(['PAD-0006']);
    expect((await store.listReports({ jurisdiction: '*', status: 'validated' })).items).toEqual([]);
    await expect(store.listReports({ cursor: 'not a cursor!' })).rejects.toMatchObject({ code: 'invalid_cursor' });
  });

  it('lists recent reports for duplicate checks and a reporter\'s own reports', async () => {
    const { store } = make();
    await store.createReport(build(1));
    await store.createReport(build(2, { actor: 'user_other' }));
    await store.createReport(build(3, { assetId: 'SYN-DEL-BEN-001' }));
    const recent = await store.listRecentReports({ jurisdiction: 'Bengaluru, Karnataka', sinceMs: NOW + 1500 });
    expect(recent.map((r) => r.reportId)).toEqual(['PAD-0002']);
    const mine = await store.listReportsByReporter(reporterHashFor('user_citizen', SALT));
    expect(mine.map((r) => r.reportId)).toEqual(['PAD-0003', 'PAD-0001']);
    expect(await store.listReportsByReporter(null)).toEqual([]);
    const staffNotes = await store.listNotifications({ audience: 'staff' });
    expect(staffNotes).toHaveLength(3);
    expect(await store.listNotifications({ recipientKey: 'staff:delhi' })).toHaveLength(1);
    expect(await store.listNotifications({})).toEqual([]);
  });

  it('merges two reports in one step with both versions checked', async () => {
    const { store } = make();
    await store.createReport(build(1));
    await store.createReport(build(2, { actor: 'user_other' }));
    const mutate = (p, d) => ({
      primary: { ...p, version: p.version + 1, mergedNote: 'x' },
      duplicate: { ...d, version: d.version + 1, status: 'duplicate_merged' },
      notifications: [],
      auditEntries: [],
    });
    await expect(store.mergeReports('PAD-0001', 'PAD-0002', { primary: 1, duplicate: 9 }, mutate)).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(store.mergeReports('PAD-0001', 'PAD-0404', { primary: 1, duplicate: 1 }, mutate)).rejects.toMatchObject({ code: 'not_found' });
    const out = await store.mergeReports('PAD-0001', 'PAD-0002', { primary: 1, duplicate: 1 }, mutate);
    expect(out.duplicate.status).toBe('duplicate_merged');
    expect((await store.getReport('PAD-0002')).status).toBe('duplicate_merged');
  });

  it('drops undefined values before writing', async () => {
    const { store } = make();
    const input = build(1);
    input.record = { ...input.record, report: { ...input.record.report, closedAt: undefined } };
    await expect(store.createReport(input)).resolves.toMatchObject({ replayed: false });
    expect(await store.getReport('PAD-0001')).not.toHaveProperty('report.closedAt');
  });
});

describe('Firestore store failures', () => {
  it('does not acknowledge a failed transaction and can be retried', async () => {
    const db = new PublicAssetFirestoreFixture();
    const store = new FirestorePublicAssetDamageStore(db);
    db.failNext = true;
    await expect(store.createReport(build(1))).rejects.toThrow('injected storage failure');
    expect(await store.getReport('PAD-0001')).toBeNull();
    await expect(store.createReport(build(1))).resolves.toMatchObject({ replayed: false });
  });

  it('queries by the indexed fields declared in firestore.indexes.json', async () => {
    const db = new PublicAssetFirestoreFixture();
    const store = new FirestorePublicAssetDamageStore(db);
    await store.listReports({ jurisdiction: 'Delhi', status: 'triage' });
    await store.listReportsByReporter('abc');
    await store.listNotifications({ recipientKey: 'staff:delhi' });
    expect(db.queries.map((q) => [q.collection, q.filters.map((f) => f[0]).join('+'), q.order[0]])).toEqual([
      ['publicAssetDamageReports', 'jurisdictionKey+status', 'sortKey'],
      ['publicAssetDamageReports', 'reporterHash', 'sortKey'],
      ['publicAssetDamageNotifications', 'recipientKey', 'atMs'],
    ]);
  });
});

describe('store selection', () => {
  it('uses Firestore when configured', async () => {
    const store = await getProductionPublicAssetDamageStore({ env: { NODE_ENV: 'production' }, getDb: async () => new PublicAssetFirestoreFixture() });
    expect(store.kind).toBe('firestore');
  });

  it('falls back to memory only outside production', async () => {
    resetMemoryPublicAssetDamageStoreForTests();
    const dev = await getProductionPublicAssetDamageStore({ env: { NODE_ENV: 'development' }, getDb: async () => null });
    expect(dev.kind).toBe('memory');
    expect(await getProductionPublicAssetDamageStore({ env: {}, getDb: async () => null })).toBe(dev);
    await expect(getProductionPublicAssetDamageStore({ env: { NODE_ENV: 'production' }, getDb: async () => null })).rejects.toBeInstanceOf(PublicAssetStoreError);
    await expect(getProductionPublicAssetDamageStore({ env: { VERCEL_ENV: 'production' }, getDb: async () => null })).rejects.toMatchObject({ code: 'storage_unavailable' });
    const demo = await getProductionPublicAssetDamageStore({ env: { NODE_ENV: 'production', PUBLIC_ASSET_DAMAGE_ALLOW_MEMORY_STORE: 'true' }, getDb: async () => null });
    expect(demo.kind).toBe('memory');
  });

  it('encodes and checks cursors strictly', () => {
    const cursor = encodeCursor('001796810400000|PAD-0001');
    expect(decodeCursor(cursor)).toBe('001796810400000|PAD-0001');
    expect(() => decodeCursor(encodeCursor('000001796810400000|PAD-0001'))).toThrow(PublicAssetStoreError);
    expect(decodeCursor(undefined)).toBeNull();
    expect(() => decodeCursor(encodeCursor('nonsense'))).toThrow(PublicAssetStoreError);
    expect(() => decodeCursor('a'.repeat(300))).toThrow(PublicAssetStoreError);
  });
});
