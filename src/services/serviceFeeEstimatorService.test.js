import { describe, it, expect } from 'vitest';
import {
  CONCESSION_CATEGORIES,
  parseBaseFeeAmount,
  describePublishedFee,
  calculateEstimatedCost,
} from './serviceFeeEstimatorService';

describe('serviceFeeEstimatorService', () => {
  it('parses numeric amounts from diverse fee strings', () => {
    expect(parseBaseFeeAmount('₹50 (Free for BPL)')).toBe(50);
    expect(parseBaseFeeAmount('1,500 INR')).toBe(1500);
    expect(parseBaseFeeAmount('Free')).toBe(0);
    expect(parseBaseFeeAmount('Nil statutory charges')).toBe(0);
    expect(parseBaseFeeAmount('')).toBe(0);
  });

  it('calculates standard cost with default options', () => {
    const service = { name: 'Driving License', fees: '₹200' };
    const cost = calculateEstimatedCost(service, {
      isTatkal: false,
      needsPostalDelivery: true,
      needsNotaryAffidavit: false,
      needsKioskAssistance: false,
      concessionId: 'NONE',
    });

    expect(cost.baseFee).toBe(200);
    expect(cost.postalFee).toBe(50);
    expect(cost.grossTotal).toBe(250);
    expect(cost.netPayable).toBe(250);
    expect(cost.waiverDiscount).toBe(0);
  });

  it('applies 100% base fee waiver for BPL concession', () => {
    const service = { name: 'Income Certificate', fees: '₹60' };
    const cost = calculateEstimatedCost(service, {
      isTatkal: false,
      needsPostalDelivery: false,
      needsNotaryAffidavit: false,
      needsKioskAssistance: false,
      concessionId: 'BPL',
    });

    expect(cost.baseFee).toBe(60);
    expect(cost.waiverDiscount).toBe(60);
    expect(cost.netPayable).toBe(0);
    expect(cost.isFullyExempt).toBe(true);
  });

  it('computes tatkal, notary, and kiosk surcharges correctly', () => {
    const service = { name: 'Passport Renewal', fees: '₹1500' };
    const cost = calculateEstimatedCost(service, {
      isTatkal: true,
      needsPostalDelivery: true,
      needsNotaryAffidavit: true,
      needsKioskAssistance: true,
      concessionId: 'NONE',
    });

    expect(cost.baseFee).toBe(1500);
    expect(cost.tatkalFee).toBe(2250); // 1.5x of 1500
    expect(cost.postalFee).toBe(50);
    expect(cost.notaryFee).toBe(150);
    expect(cost.kioskFee).toBe(60);
    expect(cost.netPayable).toBe(1500 + 2250 + 50 + 150 + 60);
  });
});

describe('published fee reading', () => {
  it('does not read a day count as a fee', () => {
    const fee = describePublishedFee('Registration within 21 days: free. After that a late fee of ₹100 applies.');
    expect(fee.min).toBe(100);
    expect(fee.kind).toBe('range');
  });

  it('tells an unpublished fee apart from a free one', () => {
    expect(describePublishedFee('Varies by state and municipality').kind).toBe('unknown');
    expect(describePublishedFee('Free').kind).toBe('free');
    expect(describePublishedFee('').kind).toBe('unknown');
  });

  it('keeps both ends of a range', () => {
    expect(describePublishedFee('Approx ₹200 - ₹1000 depending on vehicle class')).toMatchObject({
      kind: 'range',
      min: 200,
      max: 1000,
    });
    expect(describePublishedFee('₹15 - ₹30')).toMatchObject({ kind: 'range', min: 15, max: 30 });
  });

  it('never marks an unknown fee as exempt', () => {
    const cost = calculateEstimatedCost(
      { name: 'Voter ID', fees: 'Varies by state' },
      { needsPostalDelivery: false },
    );
    expect(cost.netPayable).toBe(0);
    expect(cost.isFullyExempt).toBe(false);
  });

  it('passes the official source and verification date through', () => {
    const cost = calculateEstimatedCost({
      fees: '₹107',
      officialSources: [{ name: 'Income Tax Department', url: 'https://www.incometax.gov.in' }],
      lastVerified: '2024-01-10',
    });
    expect(cost.officialSource.name).toBe('Income Tax Department');
    expect(cost.lastVerified).toBe('2024-01-10');
  });
});
