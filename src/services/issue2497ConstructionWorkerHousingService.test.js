import { describe, it, expect } from 'vitest';
import { compareBenefits, diffRecords, evaluateRecord, findIntegrityProblems, gujaratTimeLimit, printableGuide, recordsForState, screening } from './issue2497ConstructionWorkerHousingService.js';
import { BENEFIT_TYPES, CONSTRUCTION_HOUSING_RECORDS as R, SAFETY_NOTES, STATES_RESEARCHED } from '../data/issue2497ConstructionWorkerHousingData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const NOW = at('2026-12-08');
const rec = (id) => R.find((r) => r.id === id);

describe('researched records', () => {
  it('has 5 records, all pending review, with no open window', () => {
    expect(R).toHaveLength(5);
    for (const r of R) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(evaluateRecord(r, NOW).window.showAsOpen).toBe(false);
    }
  });
  it('passes integrity and shows every fact on 2026-12-08', () => {
    expect(findIntegrityProblems(R, NOW)).toEqual([]);
    for (const r of R) expect(evaluateRecord(r, NOW).withheld).toEqual([]);
  });
  it('withholds everything and labels the type unverified once stale (>90 days)', () => {
    const v = evaluateRecord(rec('gujarat-bocw-housing-subsidy'), at('2027-04-01'));
    expect(v.facts).toEqual([]);
    expect(v.benefitType).toBe('unverified');
    expect(v.whoPaysWhom).toBeNull();
  });
});

describe('benefit labelling', () => {
  it('labels Gujarat and Punjab as loan-linked subsidy and Assam as a refundable loan, never a free grant', () => {
    const rows = compareBenefits(R, BENEFIT_TYPES, NOW);
    expect(rows.map((r) => [r.state, r.benefitType])).toEqual([['Gujarat', 'loan_linked_subsidy'], ['Punjab', 'loan_linked_subsidy'], ['Assam', 'loan']]);
    expect(rows.every((r) => r.freeGrant === false)).toBe(true);
    expect(rows[2].whoPaysWhom).toMatch(/must repay/);
  });
  it('records the Punjab disagreement as a gap and shows neither version as current', () => {
    const v = evaluateRecord(rec('punjab-bocw-housing-interest-subsidy'), NOW);
    expect(v.gaps.some((g) => /which Punjab housing scheme version is current/.test(g.topic))).toBe(true);
  });
});

describe('State view', () => {
  it('lists researched State records plus central records', () => {
    const v = recordsForState(R, 'gujarat', STATES_RESEARCHED, NOW);
    expect(v.status).toBe('researched');
    expect(v.stateRecords.map((x) => x.id)).toEqual(['gujarat-bocw-housing-subsidy']);
    expect(v.centralRecords).toHaveLength(2);
  });
  it('says unverified, not "no scheme", for an unresearched State', () => {
    const v = recordsForState(R, 'Kerala', STATES_RESEARCHED, NOW);
    expect(v.status).toBe('unverified');
    expect(v.note).toMatch(/does not mean there is no scheme/);
  });
  it('rejects identifier-like or empty input', () => {
    expect(() => recordsForState(R, '9876543210', STATES_RESEARCHED, NOW)).toThrow();
    expect(() => recordsForState(R, '', STATES_RESEARCHED, NOW)).toThrow();
  });
});

describe('Gujarat time limit', () => {
  const g = rec('gujarat-bocw-housing-subsidy');
  it('derives one year from the house registration and never decides', () => {
    const r = gujaratTimeLimit(g, { houseRegistrationDate: '2026-06-15' }, NOW);
    expect(r).toMatchObject({ status: 'within_one_year', applyBy: '2027-06-15', decision: 'none' });
  });
  it('flags a passed limit, a house before the resolution date and Feb 29', () => {
    expect(gujaratTimeLimit(g, { houseRegistrationDate: '2024-01-10' }, NOW).status).toBe('one_year_passed');
    expect(gujaratTimeLimit(g, { houseRegistrationDate: '2020-06-29' }, NOW).status).toBe('before_scheme_resolution_date');
    expect(gujaratTimeLimit(g, { houseRegistrationDate: '2024-02-29' }, NOW).applyBy).toBe('2025-02-28');
  });
  it('rejects bad or future dates and withholds when the rule is stale', () => {
    expect(() => gujaratTimeLimit(g, { houseRegistrationDate: '2026-02-31' }, NOW)).toThrow();
    expect(() => gujaratTimeLimit(g, { houseRegistrationDate: '2030-01-01' }, NOW)).toThrow(/future/);
    expect(gujaratTimeLimit(g, { houseRegistrationDate: '2026-06-15' }, at('2027-06-01')).status).toBe('withheld');
  });
});

describe('screening', () => {
  it('gives pointers, not a decision', () => {
    const r = screening(R, STATES_RESEARCHED, { state: 'Gujarat', hasHomeLoan: false, registeredYears: 3 }, NOW);
    expect(r.decision).toBe('none');
    expect(r.hints.join(' ')).toMatch(/home loan/);
  });
  it('refuses extra keys and bad values', () => {
    expect(() => screening(R, STATES_RESEARCHED, { state: 'Assam', hasHomeLoan: true, registeredYears: 1, aadhaar: '1' }, NOW)).toThrow(/not accepted/);
    expect(() => screening(R, STATES_RESEARCHED, { state: 'Assam', hasHomeLoan: 'yes', registeredYears: 1 }, NOW)).toThrow();
    expect(() => screening(R, STATES_RESEARCHED, { state: 'Assam', hasHomeLoan: true, registeredYears: 99 }, NOW)).toThrow();
  });
});

describe('review support', () => {
  it('diffRecords flags changes', () => {
    const b = rec('assam-bocw-house-advance');
    const a = { ...b, version: 2, facts: { ...b.facts, houseAmount: { ...b.facts.houseAmount, value: 'x' } } };
    expect(diffRecords(b, a).requiresHumanReview).toBe(true);
  });
  it('printable guide carries provenance, gaps and safety, and no "open" claim', () => {
    const t = printableGuide(R, NOW, SAFETY_NOTES).join('\n');
    expect(t).toMatch(/UNVERIFIED - repayment period/);
    expect(t).toMatch(/Safety: Civic Help Setu never asks for Aadhaar/);
    expect(t).not.toMatch(/window open/);
  });
});
