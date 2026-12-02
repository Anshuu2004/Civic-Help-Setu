import { describe, it, expect, beforeEach } from 'vitest';
import {
  URGENCY_LEVEL,
  UtilityOutageAssistanceService,
  authorizeUtilityReviewer,
  evaluateContactFreshness,
  hasForbiddenOutagePII
} from './utilityOutageAssistanceService';

describe('UtilityOutageAssistanceService', () => {
  let service;

  beforeEach(() => {
    service = new UtilityOutageAssistanceService();
  });

  it('separates emergency hazards from routine support and detects stale contacts', () => {
    const emergency = service.getOutagePathway({
      utilityType: 'piped_gas',
      jurisdictionId: 'IN-DL',
      urgency: URGENCY_LEVEL.EMERGENCY_HAZARD
    });
    expect(emergency.isEmergency).toBe(true);
    expect(emergency.emergencyGuidance.emergencyNumber).toContain('1906');
    expect(emergency.officialChannels[0].freshness.isStale).toBe(false);

    // UP electricity seed contact is intentionally older than 90 days
    const stalePathway = service.getOutagePathway({
      utilityType: 'electricity',
      jurisdictionId: 'IN-UP',
      urgency: URGENCY_LEVEL.ROUTINE_OUTAGE
    });
    expect(stalePathway.isEmergency).toBe(false);
    expect(stalePathway.officialChannels[0].freshness.isStale).toBe(true);
    expect(evaluateContactFreshness(null, 90).freshnessStatus).toBe('unknown');

    const unknown = service.getOutagePathway({
      utilityType: 'piped_gas',
      jurisdictionId: 'IN-UNVERIFIED'
    });
    expect(unknown.hasVerifiedChannels).toBe(false);
    expect(unknown.unverifiedNotice).toContain('112');
  });

  it('rejects PII, requires human review for outage reports, and enforces least-privilege permissions', () => {
    expect(hasForbiddenOutagePII('Aadhaar 1234 5678 9012')).toBe(true);
    expect(() =>
      service.submitOutageReport({
        localityCorridor: 'Saket Block J',
        notes: 'Call 9876543210'
      })
    ).toThrow(/Rejected/);

    const report = service.submitOutageReport({
      utilityType: 'electricity',
      jurisdictionId: 'IN-DL',
      urgency: URGENCY_LEVEL.ROUTINE_OUTAGE,
      localityCorridor: 'Saket Block J Feeder',
      notes: 'Power outage since morning'
    });
    expect(report.moderationStatus).toBe('pending_human_review');

    expect(authorizeUtilityReviewer(null, 'IN-DL').allowed).toBe(false);
    expect(authorizeUtilityReviewer({ userId: 'u1', role: 'citizen', jurisdiction: 'IN-DL' }, 'IN-DL').allowed).toBe(false);
    expect(authorizeUtilityReviewer({ userId: 'r1', role: 'utility_operator', jurisdiction: 'IN-KA' }, 'IN-DL').allowed).toBe(false);

    const reviewer = { userId: 'r2', role: 'utility_operator', jurisdiction: 'IN-DL' };
    const verified = service.reviewOutageReport({
      reportId: report.reportId,
      decision: 'verify',
      officialNoticeUrl: 'https://www.bsesdelhi.com',
      reviewNotes: 'Confirmed feeder maintenance',
      actor: reviewer
    });
    expect(verified.moderationStatus).toBe('verified_outage');
    expect(verified.isOfficialNotice).toBe(true);
    expect(service.getAuditLog()).toHaveLength(1);
  });
});
