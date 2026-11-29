import { describe, it, expect } from 'vitest';
import {
  exportServiceCatalog,
  getCatalogExportAuditLog,
  hasForbiddenPII,
} from './serviceCatalogExportService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const SAMPLE_SERVICES = [
  {
    id: 'svc-1',
    name: '=cmd|calc',
    category: 'Certificates',
    jurisdiction: 'Delhi',
    fees: 'Rs. 50',
    officialUrl: 'https://edistrict.delhigovt.nic.in/',
    lastVerifiedAt: '2026-02-01',
    internalNotes: 'Admin internal note',
    archived: false,
  },
  {
    id: 'svc-2',
    name: 'Archived Service',
    category: 'Certificates',
    archived: true,
  },
];

describe('serviceCatalogExportService', () => {
  it('exports projected fields in JSON and formula-safe CSV', () => {
    const storage = makeMemoryStorage();
    const jsonRes = exportServiceCatalog({
      actorId: 'citizen-1',
      role: 'citizen',
      selectedFields: ['id', 'name', 'verificationStatus'],
      servicesOverride: SAMPLE_SERVICES,
      format: 'json',
      storage,
    });
    expect(jsonRes.ok).toBe(true);
    expect(jsonRes.recordCount).toBe(1);
    expect(Object.keys(jsonRes.records[0])).toEqual(['id', 'name', 'verificationStatus']);
    expect(jsonRes.records[0].verificationStatus).toBe('VERIFIED');

    const csvRes = exportServiceCatalog({
      actorId: 'citizen-1',
      role: 'citizen',
      selectedFields: ['id', 'name'],
      servicesOverride: SAMPLE_SERVICES,
      format: 'csv',
      storage,
    });
    expect(csvRes.ok).toBe(true);
    expect(csvRes.content).toContain(`"'=cmd|calc"`);
  });

  it('enforces role authorization for admin-only/archived fields and rejects invalid fields or PII', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const unknownField = exportServiceCatalog({
      selectedFields: ['id', 'secretPassword'],
      servicesOverride: SAMPLE_SERVICES,
      storage,
    });
    expect(unknownField.ok).toBe(false);
    expect(unknownField.code).toBe(400);

    const citizenRestricted = exportServiceCatalog({
      actorId: 'citizen-1',
      role: 'citizen',
      selectedFields: ['id', 'internalNotes'],
      servicesOverride: SAMPLE_SERVICES,
      storage,
    });
    expect(citizenRestricted.ok).toBe(false);
    expect(citizenRestricted.code).toBe(403);

    const adminAllowed = exportServiceCatalog({
      actorId: 'admin-1',
      role: 'admin',
      selectedFields: ['id', 'internalNotes', 'archived'],
      includeArchived: true,
      servicesOverride: SAMPLE_SERVICES,
      storage,
    });
    expect(adminAllowed.ok).toBe(true);
    expect(adminAllowed.recordCount).toBe(2);

    const audit = getCatalogExportAuditLog({ actorId: 'admin-1', role: 'admin', storage });
    expect(audit.ok).toBe(true);
    expect(audit.entries.length).toBeGreaterThanOrEqual(2);
  });
});
