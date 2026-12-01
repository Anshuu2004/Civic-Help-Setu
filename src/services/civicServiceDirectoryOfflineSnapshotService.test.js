import { describe, it, expect } from 'vitest';
import {
  SNAPSHOT_SCHEMA_VERSION,
  SNAPSHOT_STATUS,
  computeSnapshotChecksum,
  sanitizeServiceForSnapshot,
  createOfflineDirectorySnapshot,
  verifyOfflineSnapshot,
  queryOfflineSnapshot,
} from './civicServiceDirectoryOfflineSnapshotService';

const SAMPLE_SERVICES = [
  {
    id: 'svc-ration-01',
    title: 'Ration Card Address Update',
    department: 'Food & Civil Supplies',
    jurisdiction: 'Delhi',
    category: 'Food Security',
    officialUrl: 'https://nfs.delhi.gov.in',
    helpline: '1967',
    requiredDocuments: ['Aadhaar Card', 'Electricity Bill'],
    lastVerifiedAt: '2026-03-01',
    internalUserToken: 'should-be-stripped',
  },
  {
    id: 'svc-birth-02',
    title: 'Birth Certificate Registration',
    department: 'Municipal Corporation',
    jurisdiction: 'Maharashtra',
    category: 'Civil Registration',
    officialUrl: 'https://crsorgi.gov.in',
    helpline: '1800-22-0011',
    requiredDocuments: ['Hospital Discharge Slip'],
    lastVerifiedAt: '2026-03-05',
  },
];

describe('Civic Service Directory Offline Snapshot Service (#1906)', () => {
  it('sanitizes service records and strips non-public fields', () => {
    const clean = sanitizeServiceForSnapshot(SAMPLE_SERVICES[0]);
    expect(clean.id).toBe('svc-ration-01');
    expect(clean.title).toBe('Ration Card Address Update');
    expect(clean.internalUserToken).toBeUndefined();
  });

  it('throws on invalid service record', () => {
    expect(() => sanitizeServiceForSnapshot(null)).toThrow(/Invalid service record/);
  });

  it('creates a checksummed offline snapshot bundle', () => {
    const snapshot = createOfflineDirectorySnapshot(SAMPLE_SERVICES, {
      generatedAt: '2026-03-10T00:00:00.000Z',
      jurisdictionScope: 'INDIA',
    });

    expect(snapshot.schemaVersion).toBe(SNAPSHOT_SCHEMA_VERSION);
    expect(snapshot.snapshotId).toMatch(/^SNAP-/);
    expect(snapshot.totalRecords).toBe(2);
    expect(snapshot.checksum).toMatch(/^fnv1a-[0-9a-f]{8}$/);
  });

  it('throws when creating snapshot with empty services list', () => {
    expect(() => createOfflineDirectorySnapshot([])).toThrow(/At least one civic service record/);
  });

  it('verifies fresh, stale, expired, and corrupted snapshots', () => {
    const snapshot = createOfflineDirectorySnapshot(SAMPLE_SERVICES, {
      generatedAt: '2026-03-01T00:00:00.000Z',
    });

    const fresh = verifyOfflineSnapshot(snapshot, new Date('2026-03-05T00:00:00.000Z'));
    expect(fresh.isValid).toBe(true);
    expect(fresh.status).toBe(SNAPSHOT_STATUS.FRESH);

    const stale = verifyOfflineSnapshot(snapshot, new Date('2026-03-25T00:00:00.000Z'));
    expect(stale.isValid).toBe(true);
    expect(stale.status).toBe(SNAPSHOT_STATUS.STALE);

    const expired = verifyOfflineSnapshot(snapshot, new Date('2026-05-01T00:00:00.000Z'));
    expect(expired.isValid).toBe(false);
    expect(expired.status).toBe(SNAPSHOT_STATUS.EXPIRED);

    const tampered = { ...snapshot, totalRecords: 999 };
    const corrupted = verifyOfflineSnapshot(tampered, new Date('2026-03-05T00:00:00.000Z'));
    expect(corrupted.isValid).toBe(false);
    expect(corrupted.status).toBe(SNAPSHOT_STATUS.CORRUPTED);
  });

  it('queries valid offline snapshots by keyword and jurisdiction', () => {
    const snapshot = createOfflineDirectorySnapshot(SAMPLE_SERVICES, {
      generatedAt: '2026-03-10T00:00:00.000Z',
    });

    const res = queryOfflineSnapshot(snapshot, {
      keyword: 'ration',
      jurisdiction: 'Delhi',
      referenceDate: new Date('2026-03-12T00:00:00.000Z'),
    });

    expect(res.totalMatches).toBe(1);
    expect(res.results[0].id).toBe('svc-ration-01');
    expect(res.status).toBe(SNAPSHOT_STATUS.FRESH);
  });

  it('computes deterministic checksums', () => {
    const c1 = computeSnapshotChecksum({ a: 1, b: 2 });
    const c2 = computeSnapshotChecksum({ a: 1, b: 2 });
    expect(c1).toBe(c2);
  });

  it('rejects querying corrupted or expired snapshots', () => {
    const snapshot = createOfflineDirectorySnapshot(SAMPLE_SERVICES, {
      generatedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(() =>
      queryOfflineSnapshot(snapshot, {
        keyword: 'ration',
        referenceDate: new Date('2026-03-15T00:00:00.000Z'),
      })
    ).toThrow(/Cannot query invalid snapshot \(EXPIRED\)/);

    const corrupted = { ...snapshot, checksum: 'fnv1a-00000000' };
    expect(() =>
      queryOfflineSnapshot(corrupted, {
        keyword: 'ration',
        referenceDate: new Date('2026-01-05T00:00:00.000Z'),
      })
    ).toThrow(/Cannot query invalid snapshot \(CORRUPTED\)/);
  });

  it('filters by category and handles zero-match queries gracefully', () => {
    const snapshot = createOfflineDirectorySnapshot(SAMPLE_SERVICES, {
      generatedAt: '2026-03-10T00:00:00.000Z',
    });

    const catRes = queryOfflineSnapshot(snapshot, {
      category: 'Civil Registration',
      referenceDate: new Date('2026-03-12T00:00:00.000Z'),
    });
    expect(catRes.totalMatches).toBe(1);
    expect(catRes.results[0].id).toBe('svc-birth-02');

    const emptyRes = queryOfflineSnapshot(snapshot, {
      keyword: 'nonexistent-service-xyz',
      referenceDate: new Date('2026-03-12T00:00:00.000Z'),
    });
    expect(emptyRes.totalMatches).toBe(0);
    expect(emptyRes.results).toEqual([]);
  });

  it('detects invalid generatedAt timestamps and missing services arrays', () => {
    const missingServices = verifyOfflineSnapshot({ checksum: 'fnv1a-12345678' });
    expect(missingServices.isValid).toBe(false);
    expect(missingServices.status).toBe(SNAPSHOT_STATUS.CORRUPTED);

    const badDateBody = {
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
      snapshotId: 'SNAP-BAD',
      generatedAt: 'not-a-valid-date',
      jurisdictionScope: 'ALL',
      totalRecords: 0,
      services: [],
    };
    const badDate = verifyOfflineSnapshot({
      ...badDateBody,
      checksum: computeSnapshotChecksum(badDateBody),
    });
    expect(badDate.isValid).toBe(false);
    expect(badDate.status).toBe(SNAPSHOT_STATUS.CORRUPTED);
  });
});
