import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  applicationOutline,
  checkLoanAmount,
  evaluateProgrammeStatus,
  evaluateRecord,
  evaluateSupportFact,
  indicativeMatches,
  interestIllustration,
  listRecords,
  printableGuide,
} from './issue2510FisheriesKccService.js';
import { BENEFIT_TYPES, FISHERIES_KCC_RECORDS, NOT_READ, SAFETY_WARNINGS } from '../data/issue2510FisheriesKccData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => FISHERIES_KCC_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 5 records and 21 sourced facts', () => {
    expect(FISHERIES_KCC_RECORDS).toHaveLength(5);
    expect(new Set(FISHERIES_KCC_RECORDS.map((r) => r.id)).size).toBe(5);
    let n = 0;
    for (const r of FISHERIES_KCC_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(21);
  });
  it('all records are pending review, use allowed types and show no open application window', () => {
    for (const r of FISHERIES_KCC_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.status).toBe('not_announced');
      expect(r.application.selfRegistration).toBe('not_found');
      expect(r.application.route).toBe('bank_mediated');
    }
  });
  it('labels the facility as a repayable loan, not a grant', () => {
    for (const id of ['fkcc-eligibility-and-activities', 'fkcc-limits-and-collateral', 'fkcc-interest-terms']) expect(byId(id).benefitType).toBe('loan');
    expect(SAFETY_WARNINGS[0]).toMatch(/It must be repaid/);
    expect(byId('fkcc-eligibility-and-activities').facts.purpose.value).toMatch(/not money to buy a boat, pond or other long-term asset/);
  });
  it('states the printed figures only as printed and marks the 2019 terms as old', () => {
    expect(byId('fkcc-interest-terms').facts.rate.value).toMatch(/7%.*1\.5%/);
    expect(byId('fkcc-interest-terms').facts.prompt.value).toMatch(/4% a year/);
    expect(byId('fkcc-limits-and-collateral').facts.collateralFree.value).toMatch(/Rs 2\.00 lakh from 1 January 2025/);
    expect(byId('fkcc-interest-terms').facts.oldTerms2019.value).toMatch(/^OLD TERMS, do not use/);
  });
  it('flags the unsettled subvention cap instead of choosing one figure', () => {
    expect(byId('fkcc-limits-and-collateral').facts.subventionCap.value).toMatch(/NOT settled/);
  });
  it('has not-read items, anti-fraud warnings and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(NOT_READ.length).toBeGreaterThanOrEqual(4);
    const keys = new Set(FISHERIES_KCC_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
});

describe('programme status on 2026-12-07', () => {
  it('records whose rates are tied to 2025-26 are not shown as current', () => {
    for (const id of ['fkcc-limits-and-collateral', 'fkcc-interest-terms']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
      expect(v.showAsCurrent).toBe(false);
    }
  });
  it('records with no stated period are shown without a period claim', () => {
    for (const id of ['fkcc-eligibility-and-activities', 'fkcc-application-route', 'fkcc-grievance-and-reach']) {
      expect(evaluateProgrammeStatus(byId(id), TODAY).status).toBe(PROGRAMME_STATUS.NO_PERIOD);
    }
    const g = listRecords(FISHERIES_KCC_RECORDS, TODAY);
    expect(g.current).toHaveLength(3);
    expect(g.endedUnconfirmed).toHaveLength(2);
  });
  it('shows stale and withholds facts after the 90-day limit', () => {
    const v = evaluateRecord(byId('fkcc-application-route'), at('2027-03-08'));
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(evaluateRecord(byId('fkcc-application-route'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
});

describe('loan amount bands', () => {
  it('places amounts against the printed ceilings', () => {
    expect(checkLoanAmount({ amountRupees: 200000 }).band).toBe('within_collateral_free_limit');
    expect(checkLoanAmount({ amountRupees: 200001 }).band).toBe('within_budget_limit_subvention_unsettled');
    expect(checkLoanAmount({ amountRupees: 500000 }).band).toBe('within_budget_limit_subvention_unsettled');
    expect(checkLoanAmount({ amountRupees: 500000.5 }).band).toBe('above_printed_limit');
  });
  it('never says the bank will sanction', () => {
    expect(checkLoanAmount({ amountRupees: 50000 }).note).toMatch(/bank still decides/);
  });
  it('rejects bad input', () => {
    expect(() => checkLoanAmount({ amountRupees: 0 })).toThrow();
    expect(() => checkLoanAmount({ amountRupees: -1 })).toThrow();
    expect(() => checkLoanAmount({ amountRupees: 'abc' })).toThrow();
    expect(() => checkLoanAmount({ amountRupees: 1e12 })).toThrow();
  });
});

describe('interest illustration', () => {
  it('prices 7% and 4% for up to Rs 2 lakh and says the principal is repayable', () => {
    expect(interestIllustration({ principalRupees: 100000 })).toMatchObject({ priced: true, oneYearInterestAt7Percent: 7000, oneYearInterestAt4PercentIfRepaidOnTime: 4000, principalIsRepayable: true });
  });
  it('does not price an amount above Rs 2 lakh', () => {
    const r = interestIllustration({ principalRupees: 300000 });
    expect(r.priced).toBe(false);
    expect(r.reason).toMatch(/ask the bank/);
    expect(r.oneYearInterestAt7Percent).toBeUndefined();
  });
  it('keeps whole paise and labels the figure as rough', () => {
    expect(interestIllustration({ principalRupees: 33.33 }).oneYearInterestAt7Percent).toBe(2.33);
    expect(interestIllustration({ principalRupees: 1000 }).disclaimer).toMatch(/2026-27 terms were not confirmed/);
  });
  it('rejects bad input', () => {
    expect(() => interestIllustration({ principalRupees: 0 })).toThrow();
    expect(() => interestIllustration({ principalRupees: 'x' })).toThrow();
  });
});

describe('application outline', () => {
  it('is numbered, bank-led and admits what was not read', () => {
    const steps = applicationOutline();
    expect(steps.map((s) => s.step)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(steps[3].basis).toBe('not_read');
    expect(steps.filter((s) => s.basis !== 'not_read').every((s) => FISHERIES_KCC_RECORDS.some((r) => r.id === s.basis))).toBe(true);
    expect(steps.map((s) => s.text).join(' ')).not.toMatch(/guarantee|will be sanctioned/);
  });
});

describe('indicative flow', () => {
  it('treats equipment purchase as not working capital', () => {
    const out = indicativeMatches(FISHERIES_KCC_RECORDS, { activity: 'buy-boat-pond-or-equipment' });
    expect(out.filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id)).toEqual(['fkcc-application-route']);
    expect(out[0].note).toMatch(/working capital/);
  });
  it('shows all records for a working-capital activity and never decides eligibility', () => {
    const out = indicativeMatches(FISHERIES_KCC_RECORDS, { activity: 'marine-capture' });
    expect(out.every((o) => o.relevance === 'may_be_relevant')).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/eligible"/);
  });
  it('rejects extra fields, free text and identifiers', () => {
    expect(() => indicativeMatches([], { activity: 'group', aadhaar: '123412341234' })).toThrow(/not accepted: aadhaar/);
    expect(() => indicativeMatches([], { activity: '9876543210' })).toThrow(/activity must be one of/);
    expect(() => indicativeMatches([], undefined)).toThrow();
  });
});

describe('printable guide', () => {
  it('carries sources and dates and does not call the 2025-26 terms current', () => {
    const lines = printableGuide(FISHERIES_KCC_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    const terms = lines.find((l) => l.startsWith('- Fisheries KCC: interest rate'));
    expect(terms).toMatch(/no official source read confirms it continues/);
    expect(lines.some((l) => l.includes('pib.gov.in') && l.includes('published 2025-03-25') && l.includes('verified 2026-12-07'))).toBe(true);
    expect(lines.some((l) => l.includes('dof.gov.in') && l.includes('published not printed'))).toBe(true);
    expect(lines.filter((l) => l.startsWith('Not read:'))).toHaveLength(NOT_READ.length);
  });
});
