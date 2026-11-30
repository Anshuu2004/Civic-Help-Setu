import { describe, it, expect } from 'vitest';
import {
  CORRECTION_FIELDS,
  SOURCE_STATUS,
  describeAccessibleRoute,
  getVerificationStatus,
  maskPublicFacility,
  validateCorrectionReport,
  validateFeedbackReport,
} from './publicToiletContract.js';

describe('Public toilet status board contract (#1107)', () => {
  const referenceDate = new Date('2026-06-01T00:00:00Z');

  const facility = {
    id: 'pt-test-001',
    name: 'Test Sanitation Complex',
    features: { wheelchairAccessible: true, handwashingStation: true },
    accessibilityRoute: {
      stepFree: true,
      entrance: 'Ramp beside the main gate',
      path: 'Tactile paving to the accessible stall',
      distanceM: 30,
    },
    verificationSource: {
      auditingBody: 'Municipal Health Wing',
      sourceType: 'authority_confirmed',
      lastVerifiedAt: '2026-05-01',
      verificationMethod: 'field_audit',
    },
  };

  it('marks a recent field audit as authority-confirmed with high confidence', () => {
    const status = getVerificationStatus(facility, referenceDate);
    expect(status.status).toBe(SOURCE_STATUS.AUTHORITY_CONFIRMED);
    expect(status.confidence).toBe('high');
    expect(status.lastVerifiedAt).toBe('2026-05-01');
  });

  it('flags old authority records for re-verification instead of presenting them as current', () => {
    const stale = {
      ...facility,
      verificationSource: { ...facility.verificationSource, lastVerifiedAt: '2024-01-01' },
    };
    const status = getVerificationStatus(stale, referenceDate);
    expect(status.status).toBe(SOURCE_STATUS.NEEDS_REVERIFICATION);
    expect(status.confidence).toBe('low');
  });

  it('keeps community-sourced verification separate', () => {
    const community = {
      ...facility,
      verificationSource: {
        lastVerifiedAt: '2026-05-20',
        sourceType: 'community_reported',
        verificationMethod: 'community_report',
      },
    };
    const status = getVerificationStatus(community, referenceDate);
    expect(status.status).toBe(SOURCE_STATUS.COMMUNITY_REPORTED);
    expect(status.confidence).toBe('low');
  });

  it('returns an unverified state when no verification source exists', () => {
    const status = getVerificationStatus({ id: 'pt-x' }, referenceDate);
    expect(status.status).toBe(SOURCE_STATUS.UNVERIFIED);
    expect(status.lastVerifiedAt).toBeNull();
  });

  it('describes facility-level accessible routes', () => {
    const route = describeAccessibleRoute(facility);
    expect(route.available).toBe(true);
    expect(route.stepFree).toBe(true);
    expect(route.summary).toContain('Step-free route');
    expect(route.summary).toContain('30 m');
    expect(route.entrance).toBe('Ramp beside the main gate');
  });

  it('validates anonymous correction reports and rejects reporter identity', () => {
    const valid = {
      id: 'corr-1',
      facilityId: 'pt-test-001',
      field: CORRECTION_FIELDS.FACILITIES,
      proposedValue: 'Handwashing tap is not working',
      reason: 'Visited today and the tap was dry.',
    };
    expect(validateCorrectionReport(valid).valid).toBe(true);

    const withIdentity = { ...valid, reporterName: 'Asha' };
    expect(validateCorrectionReport(withIdentity).valid).toBe(false);

    const withHistory = { ...valid, userLocationHistory: [{ lat: 12.9, lng: 77.6 }] };
    expect(validateCorrectionReport(withHistory).valid).toBe(false);

    const withPii = { ...valid, reason: 'Call me on 9876543210 to confirm' };
    expect(validateCorrectionReport(withPii).valid).toBe(false);
  });

  it('accepts boolean community observations and rejects malformed ones', () => {
    const valid = {
      id: 'fb-observed-1',
      facilityId: 'pt-test-001',
      rating: 4,
      cleanlinessLevel: 'clean',
      observedWater: true,
      observedHandwashing: false,
      observedLighting: true,
      observedAccessibleStall: true,
      observedMaintenanceOk: true,
    };
    expect(validateFeedbackReport(valid).valid).toBe(true);

    const invalid = { ...valid, observedWater: 'yes' };
    expect(validateFeedbackReport(invalid).valid).toBe(false);
  });

  it('strips reporter identity and user location history from public projections', () => {
    const masked = maskPublicFacility({
      ...facility,
      reporterIdentity: 'anonymous-user-123',
      reporterLocationHistory: [{ lat: 12.9, lng: 77.6 }],
      userLocationHistory: [{ lat: 12.9, lng: 77.6 }],
      location: { address: 'Test road', visitHistory: [{ at: '2026-01-01' }] },
    });
    expect(masked.reporterIdentity).toBeUndefined();
    expect(masked.reporterLocationHistory).toBeUndefined();
    expect(masked.userLocationHistory).toBeUndefined();
    expect(masked.location.visitHistory).toBeUndefined();
    expect(masked.name).toBe('Test Sanitation Complex');
  });
});
