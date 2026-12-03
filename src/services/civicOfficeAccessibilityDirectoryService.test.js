import { describe, it, expect, beforeEach } from 'vitest';
import {
  ACCOMMODATION_STATUS,
  AccessibilityAccommodationDirectoryStore,
  CivicOfficeAccessibilityDirectoryService,
  authorizeAccommodationReviewer,
  evaluateEvidenceFreshness,
  hasForbiddenAccommodationData
} from './civicOfficeAccessibilityDirectoryService.js';

describe('CivicOfficeAccessibilityDirectoryService (#1533)', () => {
  let directory;

  beforeEach(() => {
    directory = new CivicOfficeAccessibilityDirectoryService();
  });

  it('registers and filters offices based on wheelchair ramps and accessible facilities', () => {
    directory.registerOffice({
      officeId: 'sdm-alipur',
      name: 'SDM Office Alipur',
      district: 'North Delhi',
      accessibilityFeatures: {
        hasWheelchairRamp: true,
        hasElevator: false,
        hasAccessibleRestroom: true
      }
    });

    directory.registerOffice({
      officeId: 'bdo-kalyan',
      name: 'Block Development Office Kalyan',
      district: 'Rural',
      accessibilityFeatures: {
        hasWheelchairRamp: false,
        hasElevator: false,
        hasAccessibleRestroom: false
      }
    });

    const rampOffices = directory.filterOfficesByAccessibility({ requiresRamp: true });
    expect(rampOffices.length).toBe(1);
    expect(rampOffices[0].officeId).toBe('sdm-alipur');
  });

  it('tracks stale evidence, distinguishes verified vs unknown, rejects disability data, and audits human review', () => {
    expect(evaluateEvidenceFreshness('2025-01-01', 180).isStale).toBe(true);
    expect(evaluateEvidenceFreshness(null, 180).freshnessStatus).toBe('unknown');

    expect(hasForbiddenAccommodationData('Applicant diagnosis: locomotor 60%')).toBe(true);
    expect(hasForbiddenAccommodationData('Aadhaar 1234 5678 9012')).toBe(true);
    expect(hasForbiddenAccommodationData('Ramp installed at main gate')).toBe(false);

    const store = new AccessibilityAccommodationDirectoryStore();
    const records = store.listRecords();
    expect(records.length).toBeGreaterThan(0);
    expect(records.some((r) => r.freshness.isStale)).toBe(true);
    expect(Object.values(records[0].accommodationChannels)).toContain(ACCOMMODATION_STATUS.UNKNOWN);

    const correction = store.submitCorrection({
      officeId: records[0].officeId,
      channelKey: 'tactilePaving',
      observedStatus: ACCOMMODATION_STATUS.VERIFIED,
      notes: 'Tactile tiles installed at entry'
    });
    expect(correction.moderationStatus).toBe('pending_human_review');

    expect(authorizeAccommodationReviewer(null, records[0].jurisdiction).allowed).toBe(false);
    expect(authorizeAccommodationReviewer({ userId: 'u1', role: 'citizen', jurisdiction: 'Delhi' }, records[0].jurisdiction).allowed).toBe(false);
    expect(authorizeAccommodationReviewer({ userId: 'r1', role: 'accessibility_reviewer', jurisdiction: 'Mumbai' }, records[0].jurisdiction).allowed).toBe(false);

    const reviewed = store.reviewCorrection({
      correctionId: correction.correctionId,
      decision: 'approve',
      sourceUrl: 'https://edistrict.delhigovt.nic.in/audit',
      reviewNotes: 'Confirmed during ground inspection',
      actor: { userId: 'r2', role: 'accessibility_reviewer', jurisdiction: 'Delhi' }
    });
    expect(reviewed.correction.moderationStatus).toBe('approved');
    expect(reviewed.record.accommodationChannels.tactilePaving).toBe(ACCOMMODATION_STATUS.VERIFIED);
    expect(store.getAuditLog()).toHaveLength(1);
  });
});
