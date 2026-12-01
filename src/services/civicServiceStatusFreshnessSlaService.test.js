import { describe, it, expect } from 'vitest';
import {
  SLA_STATUS,
  evaluateServiceFreshnessSla,
  auditFreshnessSlaBatch,
} from './civicServiceStatusFreshnessSlaService';

describe('Civic Service Status Data Freshness SLA (#1899)', () => {
  const now = new Date('2026-03-15T12:00:00.000Z');

  it('marks fresh realtime service as COMPLIANT', () => {
    const res = evaluateServiceFreshnessSla(
      { serviceId: 'queue-board', slaTier: 'CRITICAL_REALTIME', lastVerifiedAt: '2026-03-15T11:55:00.000Z' },
      now
    );
    expect(res.status).toBe(SLA_STATUS.COMPLIANT);
    expect(res.ageMinutes).toBe(5);
  });

  it('marks service near threshold as WARNING and past threshold as BREACHED', () => {
    const warn = evaluateServiceFreshnessSla(
      { serviceId: 'queue-board', slaTier: 'CRITICAL_REALTIME', lastVerifiedAt: '2026-03-15T11:47:00.000Z' },
      now
    );
    expect(warn.status).toBe(SLA_STATUS.WARNING);

    const breach = evaluateServiceFreshnessSla(
      { serviceId: 'queue-board', slaTier: 'CRITICAL_REALTIME', lastVerifiedAt: '2026-03-15T11:30:00.000Z' },
      now
    );
    expect(breach.status).toBe(SLA_STATUS.BREACHED);
  });

  it('audits batch of services and computes compliance percentage', () => {
    const audit = auditFreshnessSlaBatch(
      [
        { serviceId: 's1', slaTier: 'CRITICAL_REALTIME', lastVerifiedAt: '2026-03-15T11:55:00.000Z' },
        { serviceId: 's2', slaTier: 'CRITICAL_REALTIME', lastVerifiedAt: '2026-03-15T11:00:00.000Z' },
      ],
      now
    );
    expect(audit.total).toBe(2);
    expect(audit.compliant).toBe(1);
    expect(audit.breached).toBe(1);
    expect(audit.compliancePct).toBe(50);
  });
});
