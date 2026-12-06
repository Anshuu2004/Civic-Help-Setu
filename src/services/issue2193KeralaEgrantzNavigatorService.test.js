import { describe, expect, it } from 'vitest';
import {
  KERALA_SCHOLARSHIP_PORTALS,
  DOCUMENT_CHECKLIST,
  COMMON_ISSUES_TROUBLESHOOTING,
  BILINGUAL_GUIDANCE,
  INFORMATIONAL_DISCLAIMER,
  PRIVACY_NOTICE,
  evaluateSourceFreshness,
  getKeralaScholarshipPortals,
} from './issue2193KeralaEgrantzNavigatorService';

describe('issue2193KeralaEgrantzNavigatorService', () => {
  it('distinguishes e-Grantz workflows from other Kerala and Central scholarship portals', () => {
    const egrantz = getKeralaScholarshipPortals('egrantz');
    const others = getKeralaScholarshipPortals('other_kerala_or_central');

    expect(egrantz).toHaveLength(1);
    expect(egrantz[0].officialPortalUrl).toBe('https://egrantz.kerala.gov.in');

    expect(others).toHaveLength(2);
    expect(others.map((p) => p.officialPortalUrl)).toEqual([
      'https://dcescholarship.kerala.gov.in',
      'https://scholarships.gov.in',
    ]);
  });

  it('includes source URL, academic year, administering department, and lastVerified for every portal', () => {
    for (const portal of KERALA_SCHOLARSHIP_PORTALS) {
      expect(portal.officialPortalUrl).toMatch(/^https:\/\//);
      expect(portal.academicYear).toBeTruthy();
      expect(portal.administeringDepartment).toBeTruthy();
      expect(portal.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('attaches freshness metadata and flags stale or invalid dates', () => {
    const all = getKeralaScholarshipPortals(null, new Date('2026-04-01T00:00:00Z'));
    expect(all).toHaveLength(3);
    expect(all[0].freshness.isStale).toBe(false);
    expect(all[0].disclaimer).toBe(INFORMATIONAL_DISCLAIMER);
    expect(all[0].privacyNotice).toBe(PRIVACY_NOTICE);

    expect(evaluateSourceFreshness('2025-01-01', new Date('2026-04-01T00:00:00Z')).isStale).toBe(true);
    expect(evaluateSourceFreshness('', new Date()).status).toBe('unverified');
    expect(evaluateSourceFreshness('invalid', new Date()).status).toBe('invalid-date');
  });

  it('provides Malayalam/English guidance, document checklist, and troubleshooting', () => {
    expect(DOCUMENT_CHECKLIST.length).toBeGreaterThanOrEqual(4);
    expect(COMMON_ISSUES_TROUBLESHOOTING.length).toBeGreaterThanOrEqual(2);
    expect(BILINGUAL_GUIDANCE.length).toBeGreaterThanOrEqual(1);
    expect(BILINGUAL_GUIDANCE[0].titleMl).toBeTruthy();
    expect(BILINGUAL_GUIDANCE[0].bodyMl).toBeTruthy();
  });
});
