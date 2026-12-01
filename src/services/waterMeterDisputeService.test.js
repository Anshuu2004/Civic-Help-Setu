import { describe, it, expect, beforeEach } from 'vitest';
import {
  DISPUTE_STATUS,
  WaterMeterDisputeService,
  authorizeWaterInspector,
  compareBillingPeriods,
  hasForbiddenWaterDisputePII,
  redactAccountAndAddress
} from './waterMeterDisputeService';

describe('WaterMeterDisputeService', () => {
  let service;

  beforeEach(() => {
    service = new WaterMeterDisputeService({ seed: false });
  });

  it('preserves reading chronology, detects anomalous consumption spikes without asserting fraud, and redacts identifiers', () => {
    expect(hasForbiddenWaterDisputePII('Aadhaar 1234 5678 9012')).toBe(true);
    const redacted = redactAccountAndAddress('Consumer No: KNO998877 at House No 42B');
    expect(redacted).not.toContain('KNO998877');
    expect(redacted).not.toContain('42B');
    expect(redacted).toContain('[redacted-address]');

    service.addReading({
      boardKey: 'DJB_DELHI',
      readingDate: '2026-10-01',
      readingType: 'billed_actual',
      meterValueKl: 100,
      consumptionKl: 15,
      billedAmountInr: 350
    });
    service.addReading({
      boardKey: 'DJB_DELHI',
      readingDate: '2026-11-01',
      readingType: 'billed_estimated',
      meterValueKl: 145,
      consumptionKl: 45,
      billedAmountInr: 1400
    });

    const comparison = compareBillingPeriods(service.readings);
    expect(comparison.hasComparison).toBe(true);
    expect(comparison.anomalies.some((a) => a.code === 'anomalous_consumption_spike')).toBe(true);
    expect(comparison.anomalies.some((a) => a.code === 'estimated_reading_billed')).toBe(true);
    expect(comparison.summary.toLowerCase()).not.toContain('fraud');
  });

  it('exports complaint packet and enforces inspector role/jurisdiction for dispute reviews', () => {
    service.addReading({
      boardKey: 'PMC_PUNE',
      readingDate: '2026-10-01',
      readingType: 'billed_actual',
      meterValueKl: 50,
      consumptionKl: 12,
      billedAmountInr: 300
    });

    const dispute = service.submitDispute({
      boardKey: 'PMC_PUNE',
      disputeReason: 'Estimated bill issued for closed premises.',
      maskedConsumerRef: 'XXXX-9012'
    });
    expect(dispute.packet.authority.boardKey).toBe('PMC_PUNE');
    expect(dispute.packet.authority.isVerifiedRule).toBe(true);

    expect(authorizeWaterInspector(null, 'Pune, Maharashtra').allowed).toBe(false);
    expect(authorizeWaterInspector({ userId: 'u1', role: 'citizen', jurisdiction: 'Pune' }, 'Pune').allowed).toBe(false);
    expect(authorizeWaterInspector({ userId: 'i1', role: 'water_inspector', jurisdiction: 'Delhi' }, 'Pune, Maharashtra').allowed).toBe(false);

    const reviewed = service.reviewDispute({
      disputeId: dispute.disputeId,
      decision: DISPUTE_STATUS.INSPECTION_SCHEDULED,
      inspectorNotes: 'Physical meter re-read scheduled.',
      actor: { userId: 'i2', role: 'water_inspector', jurisdiction: 'Pune' }
    });
    expect(reviewed.status).toBe(DISPUTE_STATUS.INSPECTION_SCHEDULED);
    expect(service.getAuditLog()).toHaveLength(1);
  });
});
