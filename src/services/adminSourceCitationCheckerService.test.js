import { describe, it, expect } from 'vitest';
import {
  isOfficialGovDomain,
  runAdminCitationAudit,
  reviewServiceCitation,
  getCitationAuditLog,
  hasForbiddenPII,
} from './adminSourceCitationCheckerService.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('adminSourceCitationCheckerService', () => {
  it('validates official gov domains, flags missing/non-gov citations, and updates after admin review', () => {
    const storage = makeMemoryStorage();
    expect(isOfficialGovDomain('https://pmkisan.gov.in/')).toBe(true);
    expect(isOfficialGovDomain('https://example.com/blog')).toBe(false);

    const recentDate = new Date().toISOString().slice(0, 10);
    const records = [
      {
        id: 'svc-valid',
        name: 'Valid Service',
        sourceUrl: 'https://services.india.gov.in/',
        jurisdiction: 'India',
        effectiveDate: '2026-01-01',
        lastVerifiedAt: recentDate,
      },
      {
        id: 'svc-nongov',
        name: 'Non-Gov Blog',
        sourceUrl: 'http://unofficial-blog.com/guide',
        jurisdiction: 'India',
        effectiveDate: '2026-01-01',
        lastVerifiedAt: recentDate,
      },
      {
        id: 'svc-missing',
        name: 'Missing Citation',
      },
    ];

    const audit1 = runAdminCitationAudit({ actorId: 'admin-1', role: 'admin', records, storage });
    expect(audit1.ok).toBe(true);
    expect(audit1.validCount).toBe(1);
    expect(audit1.needsReviewCount).toBe(1);
    expect(audit1.criticalCount).toBe(1);

    const rev = reviewServiceCitation({
      actorId: 'admin-1',
      role: 'admin',
      serviceId: 'svc-missing',
      sourceUrl: 'https://edistrict.nic.in/',
      jurisdiction: 'Delhi',
      effectiveDate: '2026-01-01',
      lastVerifiedAt: recentDate,
      storage,
    });
    expect(rev.ok).toBe(true);

    const audit2 = runAdminCitationAudit({ actorId: 'admin-1', role: 'admin', records, storage });
    expect(audit2.validCount).toBe(2);
    expect(audit2.criticalCount).toBe(0);
  });

  it('enforces admin/reviewer authorization and rejects forbidden PII', () => {
    const storage = makeMemoryStorage();
    expect(hasForbiddenPII('1234 5678 9012')).toBe(true);

    const citizenAudit = runAdminCitationAudit({ actorId: 'citizen-1', role: 'citizen', records: [], storage });
    expect(citizenAudit.ok).toBe(false);
    expect(citizenAudit.code).toBe(403);

    const citizenReview = reviewServiceCitation({
      actorId: 'citizen-1',
      role: 'citizen',
      serviceId: 'svc-1',
      sourceUrl: 'https://india.gov.in/',
      storage,
    });
    expect(citizenReview.ok).toBe(false);
    expect(citizenReview.code).toBe(403);

    const citizenLog = getCitationAuditLog({ actorId: 'citizen-1', role: 'citizen', storage });
    expect(citizenLog.ok).toBe(false);
    expect(citizenLog.code).toBe(403);
  });
});
