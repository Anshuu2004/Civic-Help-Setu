import { describe, it, expect, beforeEach } from 'vitest';
import { CivicApplicationFeeEstimatorService } from './civicApplicationFeeEstimatorService.js';

describe('CivicApplicationFeeEstimatorService (#1530)', () => {
  let estimator;

  beforeEach(() => {
    estimator = new CivicApplicationFeeEstimatorService();
  });

  it('calculates statutory fee with BPL concessions and tatkal surcharges', () => {
    estimator.registerFeeSchedule('srv-passport-reissue', {
      serviceName: 'Passport Renewal',
      baseFeeInr: 1500,
      tatkalSurchargeInr: 2000,
      userCategoryExemptions: { BPL: 0, SENIOR_CITIZEN: 0.9 },
      statutorySourceReference: 'Passports Act 1967 Schedule IV'
    });

    const standardEstimate = estimator.estimateFee('srv-passport-reissue', {
      userCategory: 'GENERAL',
      isTatkal: false
    });
    expect(standardEstimate.totalEstimatedFeeInr).toBe(1500);

    const tatkalBplEstimate = estimator.estimateFee('srv-passport-reissue', {
      userCategory: 'BPL',
      isTatkal: true
    });
    // BPL base fee is 0, plus 2000 tatkal surcharge
    expect(tatkalBplEstimate.totalEstimatedFeeInr).toBe(2000);
    expect(tatkalBplEstimate.appliedExemption).toContain('BPL concession applied');
    expect(tatkalBplEstimate.statutorySourceReference).toContain('Passports Act');
  });

  it('rejects schedules missing official statutory citations', () => {
    expect(() => {
      estimator.registerFeeSchedule('srv-invalid', { baseFeeInr: 50 });
    }).toThrow('statutorySourceReference is mandatory');
  });
});
