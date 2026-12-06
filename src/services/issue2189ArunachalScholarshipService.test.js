import { describe, expect, it } from 'vitest';
import {
  ARUNACHAL_JURISDICTION,
  ARUNACHAL_SCHOLARSHIP_SCHEMES,
  REMOTE_CONNECTIVITY_GUIDANCE,
  INFORMATIONAL_DISCLAIMER,
  PRIVACY_NOTICE,
  evaluateSourceFreshness,
  getArunachalScholarshipSchemes,
} from './issue2189ArunachalScholarshipService';

describe('issue2189ArunachalScholarshipService', () => {
  it('separates centrally sponsored (NSP) and state-administered Arunachal Pradesh schemes', () => {
    const central = getArunachalScholarshipSchemes('centrally_sponsored');
    const state = getArunachalScholarshipSchemes('state_administered');

    expect(central).toHaveLength(1);
    expect(central[0].officialPortalUrl).toBe('https://scholarships.gov.in');
    expect(central[0].jurisdiction).toBe(ARUNACHAL_JURISDICTION);

    expect(state).toHaveLength(1);
    expect(state[0].officialPortalUrl).toBe('https://dhtearunachal.gov.in');
    expect(state[0].jurisdiction).toBe(ARUNACHAL_JURISDICTION);
  });

  it('includes source URL, academic year, administering department, and lastVerified for every scheme', () => {
    for (const scheme of ARUNACHAL_SCHOLARSHIP_SCHEMES) {
      expect(scheme.officialPortalUrl).toMatch(/^https:\/\//);
      expect(scheme.statePortalUrl).toMatch(/^https:\/\//);
      expect(scheme.academicYear).toBeTruthy();
      expect(scheme.administeringDepartment).toBeTruthy();
      expect(scheme.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('attaches freshness metadata and flags stale or invalid dates', () => {
    const all = getArunachalScholarshipSchemes(null, new Date('2026-04-01T00:00:00Z'));
    expect(all).toHaveLength(2);
    expect(all[0].freshness.isStale).toBe(false);
    expect(all[0].disclaimer).toBe(INFORMATIONAL_DISCLAIMER);
    expect(all[0].privacyNotice).toBe(PRIVACY_NOTICE);

    expect(evaluateSourceFreshness('2025-01-01', new Date('2026-04-01T00:00:00Z')).isStale).toBe(true);
    expect(evaluateSourceFreshness('', new Date()).status).toBe('unverified');
    expect(evaluateSourceFreshness('invalid', new Date()).status).toBe('invalid-date');
  });

  it('provides remote-area and low-connectivity guidance', () => {
    expect(REMOTE_CONNECTIVITY_GUIDANCE.length).toBeGreaterThanOrEqual(3);
  });
});
