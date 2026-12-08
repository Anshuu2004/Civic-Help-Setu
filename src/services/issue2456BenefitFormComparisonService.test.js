import { describe, it, expect } from 'vitest';
import { byLabel, compare, diffRecords, evaluateRecord, explainLabel, findIntegrityProblems, freeCheck, printableComparison, programmeStatus } from './issue2456BenefitFormComparisonService.js';
import { BENEFIT_LABELS as L, COMPARISON_RECORDS as R, SAFETY_NOTES } from '../data/issue2456BenefitFormComparisonData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const NOW = at('2026-12-08');
const rec = (id) => R.find((r) => r.id === id);

describe('researched profiles', () => {
  it('has 7 profiles, all pending review, with standard labels', () => {
    expect(R).toHaveLength(7);
    for (const r of R) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(L)).toContain(r.label);
    }
  });
  it('passes integrity and shows every fact on 2026-12-08', () => {
    expect(findIntegrityProblems(R, NOW)).toEqual([]);
    expect(R.flatMap((r) => evaluateRecord(r, L, NOW).withheld)).toEqual([]);
  });
  it('withholds the label and answers once stale (>90 days)', () => {
    const v = evaluateRecord(rec('pm-vishwakarma-credit'), L, at('2027-04-01'));
    expect(v.label).toBe('unverified');
    expect(v.facts).toEqual([]);
    expect(Object.values(v.dimensions).every((d) => d.status !== 'stated')).toBe(true);
  });
});

describe('who pays whom, repayment and vendor questions', () => {
  it('shows ISS as a loan-linked subsidy that is still repaid', () => {
    const v = evaluateRecord(rec('pmay-u2-iss'), L, NOW);
    expect(v.label).toBe('loan_linked_subsidy');
    expect(v.dimensions.whoPaysWhom.value).toMatch(/credited upfront into the home loan account/);
    expect(v.dimensions.repayment.value).toMatch(/still repaid/);
    expect(v.dimensions.vendor.status).toBe('not_stated');
  });
  it('shows Vishwakarma credit: the beneficiary pays 5% and the Government pays banks', () => {
    const v = evaluateRecord(rec('pm-vishwakarma-credit'), L, NOW);
    expect(v.dimensions.contribution.value).toMatch(/5%/);
    expect(v.dimensions.whoPaysWhom.value).toMatch(/pays the banks/);
  });
  it('shows the Surya Ghar registered-vendor restriction and ADIP agency restriction', () => {
    expect(evaluateRecord(rec('pm-surya-ghar-rooftop-solar'), L, NOW).dimensions.vendor.value).toMatch(/registered vendors/);
    expect(evaluateRecord(rec('adip-assistive-devices'), L, NOW).dimensions.vendor.value).toMatch(/Implementing Agencies/);
  });
  it('says "not stated" instead of guessing for the Vishwakarma toolkit vendor rule', () => {
    const v = evaluateRecord(rec('pm-vishwakarma-toolkit'), L, NOW);
    expect(v.dimensions.vendor.status).toBe('not_stated');
    expect(v.gaps.some((g) => /vendor restriction/.test(g.topic))).toBe(true);
  });
});

describe('free check', () => {
  it('never answers free', () => {
    for (const r of R) expect(freeCheck(r, L, NOW).free).toBe(false);
  });
  it('classifies loans, subsidies and grants differently', () => {
    expect(freeCheck(rec('pm-vishwakarma-credit'), L, NOW).answer).toBe('repayable');
    expect(freeCheck(rec('pmay-u2-iss'), L, NOW).answer).toBe('repayable');
    expect(freeCheck(rec('pm-surya-ghar-rooftop-solar'), L, NOW).answer).toBe('partly_paid_by_you');
    expect(freeCheck(rec('pmay-u2-blc'), L, NOW).answer).toBe('partly_paid_by_you');
    expect(freeCheck(rec('pm-vishwakarma-toolkit'), L, NOW).answer).toBe('not_confirmed_free');
  });
  it('is unverified when the label fact is stale', () => {
    expect(freeCheck(rec('pmay-u2-iss'), L, at('2027-04-01')).answer).toBe('unverified');
  });
});

describe('programme period', () => {
  it('does not show the NHDP profile as current after its printed period ended', () => {
    expect(programmeStatus(rec('nhdp-handicraft-interest-subvention-margin-money'), NOW)).toMatchObject({ status: 'period_ended', showAsCurrent: false });
    const c = compare(R, L, null, NOW);
    expect(c.notCurrent.map((r) => r.id)).toEqual(['nhdp-handicraft-interest-subvention-margin-money']);
    expect(c.current).toHaveLength(6);
  });
  it('shows it within the period earlier', () => {
    expect(programmeStatus(rec('nhdp-handicraft-interest-subvention-margin-money'), at('2026-01-10')).status).toBe('within_printed_period');
  });
  it('a recorded continuation is flagged for confirmation, not current', () => {
    const r = { ...rec('nhdp-handicraft-interest-subvention-margin-money'), programme: { endsOn: '2026-03-31', continuation: 'x' } };
    expect(programmeStatus(r, NOW).showAsCurrent).toBe(false);
  });
});

describe('labels and lookups', () => {
  it('byLabel and explainLabel work and reject unknown labels', () => {
    expect(byLabel(R, L, 'grant', NOW).map((v) => v.id)).toEqual(['pmay-u2-blc', 'pm-vishwakarma-toolkit']);
    expect(() => byLabel(R, L, 'gift', NOW)).toThrow();
    expect(explainLabel(R, L, 'loan', NOW).freeOfRepayment).toBe(false);
  });
  it('says no citizen reimbursement profile exists', () => {
    expect(explainLabel(R, L, 'reimbursement', NOW).note).toMatch(/payments to banks/);
  });
  it('compare rejects an unknown id', () => {
    expect(() => compare(R, L, ['nope'], NOW)).toThrow(/Unknown profile/);
  });
  it('diffRecords flags changes', () => {
    const b = rec('adip-assistive-devices');
    const a = { ...b, version: 2, facts: { ...b.facts, assistance: { ...b.facts.assistance, value: 'x' } } };
    expect(diffRecords(b, a).requiresHumanReview).toBe(true);
  });
  it('printable comparison has provenance, "not stated" and safety notes', () => {
    const t = printableComparison(R, L, NOW, SAFETY_NOTES).join('\n');
    expect(t).toMatch(/not stated in the sources read/);
    expect(t).toMatch(/period ended/);
    expect(t).toMatch(/Safety: Civic Help Setu never asks for Aadhaar/);
  });
});
