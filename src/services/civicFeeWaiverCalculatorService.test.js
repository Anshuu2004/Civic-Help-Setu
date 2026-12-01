import { describe, it, expect } from 'vitest';
import { calculateCivicFeeWithWaivers } from './civicFeeWaiverCalculatorService';

describe('Civic Fee & Waiver Transparency Calculator (#1879)', () => {
  it('applies 100% waiver for BPL card holders', () => {
    const res = calculateCivicFeeWithWaivers(200, { isBplCardHolder: true });
    expect(res.payableAmount).toBe(0);
    expect(res.appliedWaivers).toContain('BPL_FULL_WAIVER');
  });

  it('applies 50% waiver for PwD and 25% for senior citizens', () => {
    expect(calculateCivicFeeWithWaivers(200, { isPersonWithDisability: true }).payableAmount).toBe(100);
    expect(calculateCivicFeeWithWaivers(200, { age: 65 }).payableAmount).toBe(150);
  });
});
