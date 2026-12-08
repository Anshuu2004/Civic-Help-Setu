import { describe, it, expect, beforeEach } from 'vitest';
import {
  CLAIM_STATUS,
  TRANSIT_MODES,
  TransportLostAndFoundService,
  authorizeLostFoundOperator,
  hasForbiddenLostFoundPII,
  redactContactDetails,
  redactExactLocation
} from './transportLostAndFoundService';

describe('TransportLostAndFoundService', () => {
  let service;

  beforeEach(() => {
    service = new TransportLostAndFoundService({ seed: false });
  });

  it('redacts contact details and exact seat/GPS locations from public reports and rejects Aadhaar/OTP', () => {
    expect(hasForbiddenLostFoundPII('Aadhaar 1234 5678 9012')).toBe(true);
    expect(redactContactDetails('Call 9876543210 or user@example.com')).toBe(
      'Call [redacted-phone] or [redacted-email]'
    );
    expect(redactExactLocation('Coach B2 Seat 14 near 28.5204,77.2155')).not.toContain('Seat 14');

    const rep = service.submitReport({
      reportType: 'lost',
      category: 'baggage_backpack',
      transitMode: TRANSIT_MODES.METRO,
      jurisdiction: 'Delhi NCR',
      routeLabel: 'Yellow Line',
      stopCorridor: 'Rajiv Chowk Seat 12',
      approximateTime: '2026-12-01 09:15 AM',
      itemSummary: 'Blue bag; call 9876543210 if found',
      privateContactRef: 'private-token-1'
    });

    expect(rep.itemSummary).toContain('[redacted-phone]');
    expect(rep.stopCorridor).not.toContain('Seat 12');
    expect(rep.privateContactRef).toBeUndefined();
  });

  it('enforces operator role/jurisdiction for matching and claim decisions and audits all decisions', () => {
    expect(authorizeLostFoundOperator(null, 'Delhi NCR').allowed).toBe(false);
    expect(authorizeLostFoundOperator({ userId: 'u1', role: 'citizen', jurisdiction: 'Delhi' }, 'Delhi').allowed).toBe(false);
    expect(authorizeLostFoundOperator({ userId: 'op1', role: 'depot_manager', jurisdiction: 'Mumbai' }, 'Delhi NCR').allowed).toBe(false);

    const operator = { userId: 'op2', role: 'depot_manager', jurisdiction: 'Delhi' };

    const lost = service.submitReport({
      reportType: 'lost',
      category: 'electronics',
      transitMode: TRANSIT_MODES.METRO,
      jurisdiction: 'Delhi NCR',
      routeLabel: 'Blue Line',
      stopCorridor: 'Mandi House - Noida',
      itemSummary: 'Silver tablet sleeve'
    });

    const found = service.submitReport({
      reportType: 'found',
      category: 'electronics',
      transitMode: TRANSIT_MODES.METRO,
      jurisdiction: 'Delhi NCR',
      routeLabel: 'Blue Line',
      stopCorridor: 'Mandi House - Indraprastha',
      itemSummary: 'Silver sleeve handed to station desk',
      isOfficialRecord: true,
      sourceUrl: 'https://www.delhimetrorail.com/lost-and-found',
      actor: operator
    });

    const match = service.proposeOperatorMatch({
      lostReportId: lost.reportId,
      foundReportId: found.reportId,
      rationale: 'Same line and time corridor',
      actor: operator
    });
    expect(match.status).toBe(CLAIM_STATUS.MATCHED_PENDING_PROOF);

    const decided = service.decideClaim({
      claimId: match.claimId,
      decision: CLAIM_STATUS.APPROVED,
      verificationNotes: 'Matched serial suffix at Kashmere Gate desk',
      actor: operator
    });
    expect(decided.status).toBe(CLAIM_STATUS.APPROVED);
    expect(service.getAuditLog()).toHaveLength(3);
  });
});
