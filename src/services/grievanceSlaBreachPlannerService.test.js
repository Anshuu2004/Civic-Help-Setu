import { describe, it, expect, beforeEach } from 'vitest';
import {
  createGrievanceSlaPlan,
  confirmGrievanceResolution,
  updateOfficialSlaRule,
  getGrievanceSlaAuditLog,
  clearGrievanceSlaForTesting,
} from './grievanceSlaBreachPlannerService.js';

describe('grievanceSlaBreachPlannerService', () => {
  beforeEach(() => {
    clearGrievanceSlaForTesting();
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('computes net SLA clock with pause rules, detects breach, and requires user confirmation to resolve', () => {
    const plan = createGrievanceSlaPlan({
      grievanceId: 'grv-mh-100',
      jurisdiction: 'Maharashtra (Aaple Sarkar)',
      filingDate: '2026-10-01',
      acknowledgementDate: '2026-10-02',
      pausedDays: 5,
      pauseReason: 'Incomplete supporting documents requested',
      citizenNotes: 'Submitted missing bill on Oct 7.',
      nowMs: Date.parse('2026-10-25T00:00:00Z'), // 24 total - 5 paused = 19 net > 15 SLA
    });

    expect(plan.officialRuleSection.isOfficial).toBe(true);
    expect(plan.citizenSection.isOfficialClaim).toBe(false);
    expect(plan.clock.netElapsedDays).toBe(19);
    expect(plan.clock.breached).toBe(true);
    expect(plan.clock.daysOverdue).toBe(4);
    expect(plan.escalationSteps.some((s) => s.includes('First Appellate Authority'))).toBe(true);

    expect(() =>
      confirmGrievanceResolution({ grievanceId: 'grv-mh-100', userConfirmed: false })
    ).toThrow(/user confirmation/i);

    const resolved = confirmGrievanceResolution({
      grievanceId: 'grv-mh-100',
      userConfirmed: true,
      resolutionNote: 'Received final order copy.',
    });
    expect(resolved.status).toBe('resolved');
    expect(resolved.userConfirmedResolved).toBe(true);
  });

  it('marks unknown jurisdictions unverified, rejects PII, and enforces admin auth on rule updates', () => {
    const unk = createGrievanceSlaPlan({
      grievanceId: 'grv-unk-1',
      jurisdiction: 'Custom Local Board',
      filingDate: '2026-11-25',
      nowMs: Date.parse('2026-11-28T00:00:00Z'),
    });
    expect(unk.officialRuleSection.verified).toBe(false);
    expect(unk.officialRuleSection.effectiveDate).toContain('Unverified');

    expect(() =>
      createGrievanceSlaPlan({
        grievanceId: 'grv-pii',
        filingDate: '2026-11-01',
        citizenNotes: 'Aadhaar 1234 5678 9012',
      })
    ).toThrow(/Aadhaar/i);

    expect(() =>
      updateOfficialSlaRule({
        jurisdiction: 'Delhi (PGMS)',
        slaDays: 14,
        escalationAuthority: 'Appellate Officer',
        actor: { role: 'citizen' },
      })
    ).toThrow(/not permitted/i);

    const rule = updateOfficialSlaRule({
      jurisdiction: 'Delhi (PGMS)',
      slaDays: 14,
      escalationAuthority: 'Divisional Commissioner',
      officialSourceUrl: 'https://pgms.delhi.gov.in',
      actor: { role: 'admin' },
    });
    expect(rule.slaDays).toBe(14);
    expect(getGrievanceSlaAuditLog({ actor: { role: 'admin' } }).length).toBe(1);
  });
});
