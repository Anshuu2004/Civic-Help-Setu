import { describe, it, expect, beforeEach } from 'vitest';
import {
  createToilet,
  findPotentialDuplicates,
  listToilets,
  mergeDuplicateFacilities,
  moderateCorrectionReport,
  recordCleaning,
  reportFacilityClosure,
  submitCorrectionReport,
} from './publicToiletService.js';
import {
  getFacilityById,
  loadCorrectionReports,
  resetToiletStorage,
} from './publicToiletStorage.js';
import { CORRECTION_FIELDS } from '../data/publicToiletContract.js';

describe('Public toilet status board service (#1107)', () => {
  beforeEach(() => {
    resetToiletStorage();
  });

  it('filters by handwashing, lighting, accessible stall and maintenance condition', () => {
    const result = listToilets({
      handwashingOnly: true,
      lightingOnly: true,
      accessibleStallOnly: true,
      maintenanceOkOnly: true,
      stepFreeOnly: true,
    });
    expect(result.facilities.length).toBeGreaterThan(0);
    expect(result.facilities.every((facility) => (
      facility.features?.handwashingStation
      && facility.features?.lighting
      && facility.features?.accessibleStall
      && facility.features?.maintenanceCondition === 'good'
      && facility.accessibilityRoute?.stepFree
    ))).toBe(true);
  });

  it('filters by verification source status', () => {
    const result = listToilets({ sourceStatus: 'authority_confirmed' });
    expect(result.facilities.length).toBeGreaterThan(0);
    expect(result.facilities.every((facility) => facility.verificationSource?.sourceType === 'authority_confirmed')).toBe(true);
  });

  it('updates the essential-facility snapshot from a supervisor cleaning checklist', () => {
    recordCleaning({
      facilityId: 'pt-blr-ward150-001',
      checklist: {
        waterSupplyVerified: false,
        handwashingVerified: false,
        lightingVerified: true,
        accessibleStallVerified: false,
        maintenanceOk: false,
        floorSanitized: true,
        suppliesRestocked: true,
      },
      operatorNotes: 'Water outage observed during the cleaning run.',
    }, { role: 'operator' });

    const facility = getFacilityById('pt-blr-ward150-001');
    expect(facility.features.runningWater).toBe(false);
    expect(facility.features.handwashingStation).toBe(false);
    expect(facility.features.lighting).toBe(true);
    expect(facility.features.accessibleStall).toBe(false);
    expect(facility.features.maintenanceCondition).toBe('major_issues');
  });

  it('stores anonymous correction reports for moderation without reporter identity', () => {
    const report = submitCorrectionReport({
      facilityId: 'pt-blr-ward150-001',
      field: CORRECTION_FIELDS.FACILITIES,
      proposedValue: 'Handwashing station has no water',
      reason: 'Visited on Monday and the tap was dry.',
    });

    expect(report.moderationStatus).toBe('pending');
    expect(report.reporterIdentity).toBeUndefined();
    expect(report.userLocationHistory).toBeUndefined();

    const stored = loadCorrectionReports('pt-blr-ward150-001');
    expect(stored).toHaveLength(1);
    expect(stored[0].id).toBe(report.id);
  });

  it('blocks citizens from moderating corrections and allows reviewers', () => {
    const report = submitCorrectionReport({
      facilityId: 'pt-blr-ward150-001',
      field: CORRECTION_FIELDS.FACILITIES,
      proposedValue: 'Lighting is not working',
      reason: 'Both ceiling lights were off during an evening visit.',
    });

    expect(() => moderateCorrectionReport(report.id, 'approved', { role: 'citizen' })).toThrow(/Unauthorized/);

    const reviewed = moderateCorrectionReport(report.id, 'approved', { role: 'reviewer' });
    expect(reviewed.moderationStatus).toBe('approved');
    expect(reviewed.moderatedByRole).toBe('reviewer');
  });

  it('applies an approved community closure report as a temporary closure', () => {
    const facilityId = 'pt-blr-ward150-001';
    expect(getFacilityById(facilityId).status).toBe('verified_active');

    const report = reportFacilityClosure({
      facilityId,
      reason: 'Gate locked and a handwritten notice said closed for repairs.',
      observedClosedAt: '2026-06-01T09:00:00.000Z',
    });
    expect(report.field).toBe(CORRECTION_FIELDS.CLOSURE);
    expect(report.reportType).toBe('closure_report');

    moderateCorrectionReport(report.id, 'approved', { role: 'reviewer' });

    const facility = getFacilityById(facilityId);
    expect(facility.status).toBe('temporarily_closed');
    expect(facility.temporaryClosure.reason).toContain('Community closure report');
  });

  it('detects likely duplicate facilities and merges them into an auditable tombstone', () => {
    const first = createToilet({
      id: 'pt-dup-001',
      name: 'Indiranagar 100 Feet Road Public Toilet',
      category: 'public_convenience_complex',
      jurisdiction: { state: 'Karnataka', district: 'Bengaluru Urban', ward: '112 - Indiranagar' },
      location: { latitude: 12.9719, longitude: 77.6412, address: '100 Feet Road, Indiranagar' },
      status: 'verified_active',
      features: { runningWater: true, handwashingStation: true },
    }, { role: 'operator' });

    const second = createToilet({
      id: 'pt-dup-002',
      name: 'Indiranagar 100 Feet Road Public Toilet Complex',
      category: 'public_convenience_complex',
      jurisdiction: { state: 'Karnataka', district: 'Bengaluru Urban', ward: '112 - Indiranagar' },
      location: { latitude: 12.9720, longitude: 77.6413, address: '100 Feet Road, Indiranagar' },
      status: 'verified_active',
      features: { lighting: true, accessibleStall: true },
    }, { role: 'operator' });

    const pairs = findPotentialDuplicates();
    expect(pairs.some((pair) => (
      [pair.primary.id, pair.duplicate.id].includes(first.id)
      && [pair.primary.id, pair.duplicate.id].includes(second.id)
    ))).toBe(true);

    expect(() => mergeDuplicateFacilities(first.id, second.id, { role: 'citizen' })).toThrow(/Unauthorized/);

    const { primary, merged } = mergeDuplicateFacilities(first.id, second.id, { role: 'admin' });
    expect(primary.id).toBe(first.id);
    expect(primary.features.handwashingStation).toBe(true);
    expect(primary.features.lighting).toBe(true);
    expect(merged.status).toBe('decommissioned');
    expect(merged.mergedIntoId).toBe(first.id);
    expect(getFacilityById(second.id).status).toBe('decommissioned');
  });
});
