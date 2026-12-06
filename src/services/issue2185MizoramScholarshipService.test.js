import { describe, expect, it } from 'vitest';
import {
  MIZORAM_JURISDICTION,
  MIZORAM_SCHOLARSHIP_SCHEMES,
  BILINGUAL_SUMMARIES,
  INFORMATIONAL_DISCLAIMER,
  PRIVACY_NOTICE,
  evaluateSourceFreshness,
  getMizoramScholarshipSchemes,
  formatPrintableChecklist,
} from './issue2185MizoramScholarshipService';

describe('issue2185MizoramScholarshipService', () => {
  it('distinguishes state-funded and centrally sponsored Mizoram schemes', () => {
    const central = getMizoramScholarshipSchemes('centrally_sponsored');
    const state = getMizoramScholarshipSchemes('state_funded');

    expect(central).toHaveLength(1);
    expect(central[0].officialPortalUrl).toBe('https://scholarships.gov.in');
    expect(central[0].jurisdiction).toBe(MIZORAM_JURISDICTION);

    expect(state).toHaveLength(1);
    expect(state[0].officialPortalUrl).toBe('https://msb.mizoram.gov.in');
    expect(state[0].isPendingReview).toBe(true);
  });

  it('includes source URL, academic year, administering department, and lastVerified for every scheme', () => {
    for (const scheme of MIZORAM_SCHOLARSHIP_SCHEMES) {
      expect(scheme.officialPortalUrl).toMatch(/^https:\/\//);
      expect(scheme.statePortalUrl).toMatch(/^https:\/\//);
      expect(scheme.academicYear).toBeTruthy();
      expect(scheme.administeringDepartment).toBeTruthy();
      expect(scheme.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('attaches freshness metadata and flags stale or invalid dates', () => {
    const all = getMizoramScholarshipSchemes(null, new Date('2026-04-01T00:00:00Z'));
    expect(all).toHaveLength(2);
    expect(all[0].freshness.isStale).toBe(false);
    expect(all[0].disclaimer).toBe(INFORMATIONAL_DISCLAIMER);
    expect(all[0].privacyNotice).toBe(PRIVACY_NOTICE);

    expect(evaluateSourceFreshness('2025-01-01', new Date('2026-04-01T00:00:00Z')).isStale).toBe(true);
    expect(evaluateSourceFreshness('', new Date()).status).toBe('unverified');
    expect(evaluateSourceFreshness('invalid', new Date()).status).toBe('invalid-date');
  });

  it('provides Mizo/English summaries and a printable checklist', () => {
    expect(BILINGUAL_SUMMARIES.length).toBeGreaterThanOrEqual(1);
    expect(BILINGUAL_SUMMARIES[0].titleMizo).toBeTruthy();
    expect(BILINGUAL_SUMMARIES[0].bodyMizo).toBeTruthy();

    const checklist = formatPrintableChecklist('mz-nsp-st-post-matric');
    expect(checklist).toContain(MIZORAM_JURISDICTION);
    expect(checklist).toContain('https://scholarships.gov.in');
    expect(checklist).toContain(PRIVACY_NOTICE);
    expect(formatPrintableChecklist('unknown')).toBeNull();
  });
});
