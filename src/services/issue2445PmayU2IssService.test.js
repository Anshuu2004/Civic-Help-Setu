import { describe, it, expect } from 'vitest';
import {
  buildGuide,
  buildJourney,
  checkIssConditions,
  claimDueBy,
  guideStatus,
  listGaps,
  printableGuide,
  supersessionNotes,
  verifyRules,
} from './issue2445PmayU2IssService.js';
import { checkSourceUrl } from './issue2441PmayU2OverviewService.js';
import { PMAY_U2_RECORDS } from '../data/issue2441PmayU2OverviewData.js';
import { PMAY_U2_ISS_RECORDS, ISS_RULES, ISS_JOURNEY, CROSS_REFERENCES, FRAUD_WARNING, VERIFIED_ON } from '../data/issue2445PmayU2IssData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const NOW = at('2026-12-07');
const ALL = [...PMAY_U2_RECORDS, ...PMAY_U2_ISS_RECORDS];
const allFacts = PMAY_U2_ISS_RECORDS.flatMap((r) => Object.entries(r.facts).map(([k, f]) => ({ rec: r, key: k, f })));

// TEST DATA ONLY: made-up household figures, not a real person.
const good = () => ({
  annualIncomeRupees: 500000,
  loanSanctionDate: '2025-02-01',
  loanDisbursalDate: '2025-02-10',
  loanAmountRupees: 800000,
  propertyValueRupees: 2000000,
  carpetAreaSqm: 60,
  tenureYears: 12,
  ownsOtherPuccaHouse: 'no',
  housingBenefitLast20Years: 'no',
  purpose: 'purchase',
  lenderHasMoU: 'yes',
});
const check = (over = {}, now = NOW) => checkIssConditions({ ...good(), ...over }, ISS_RULES, ALL, now);
const status = (res, id) => res.conditions.find((c) => c.id === id).status;

describe('researched records', () => {
  it('has four records and at least 30 sourced facts', () => {
    expect(PMAY_U2_ISS_RECORDS).toHaveLength(4);
    expect(allFacts.length).toBeGreaterThanOrEqual(30);
  });
  it('gives every fact provenance on an official host', () => {
    for (const { rec, key, f } of allFacts) {
      const label = `${rec.id}.${key}`;
      expect(checkSourceUrl(f.sourceUrl).ok, label).toBe(true);
      expect(f.quote.trim().split(/\s+/).length, label).toBeLessThanOrEqual(25);
      expect(f.locator, label).toBeTruthy();
      expect(f.lastVerifiedOn, label).toBe(VERIFIED_ON);
      expect(f.publishedOn === null ? Boolean(f.publicationBasis) : /^\d{4}-\d{2}(-\d{2})?$/.test(f.publishedOn), label).toBe(true);
    }
  });
  it('is pending review with no window announced', () => {
    for (const r of PMAY_U2_ISS_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.opensOn).toBeNull();
      expect(r.vertical).toBe('ISS');
    }
  });
  it('does not repeat overview text and cross-references existing ids', () => {
    const iss = PMAY_U2_RECORDS.find((r) => r.id === 'pmay-u2-iss').facts;
    const values = new Set(Object.values(iss).map((f) => f.value));
    expect(allFacts.every((x) => !values.has(x.f.value))).toBe(true);
    const ids = new Set(PMAY_U2_RECORDS.map((r) => r.id));
    for (const ref of CROSS_REFERENCES.filter((c) => c.file.includes('issue2441'))) for (const id of ref.recordIds) expect(ids.has(id), id).toBe(true);
  });
  it('keeps differing official texts as caveats and lists unstated topics as gaps', () => {
    expect(supersessionNotes(PMAY_U2_ISS_RECORDS).map((n) => n.field).sort()).toEqual(['inputLimits', 'loanAbove8Lakh', 'ownLandConstruction', 'tenureLimits']);
    expect(listGaps(PMAY_U2_ISS_RECORDS).map((g) => g.topic).join('|')).toMatch(/which banks and housing finance companies/);
    expect(listGaps(PMAY_U2_ISS_RECORDS).every((g) => g.status === 'unverified')).toBe(true);
  });
});

describe('rules are tied to sourced facts, not hard-coded', () => {
  it('every rule matches the text of the fact it points to', () => {
    expect(verifyRules(ISS_RULES, ALL)).toEqual([]);
  });
  it('detects drift when the source fact text changes or goes missing', () => {
    const altered = ALL.map((r) => (r.id === 'pmay-u2-iss' ? { ...r, facts: { ...r.facts, subsidyLimits: { ...r.facts.subsidyLimits, value: 'maximum loan Rs 30 lakh' } } } : r));
    const drift = verifyRules(ISS_RULES, altered);
    expect(drift.map((d) => d.id)).toContain('loanCap');
    expect(verifyRules(ISS_RULES, PMAY_U2_ISS_RECORDS).some((d) => d.problem === 'source_fact_missing')).toBe(true);
  });
  it('changing a rule value changes the result (the engine holds no figure)', () => {
    const loose = ISS_RULES.map((r) => (r.id === 'loanCap' ? { ...r, value: 9000000 } : r));
    const res = checkIssConditions({ ...good(), loanAmountRupees: 3000000 }, loose, ALL, NOW);
    expect(res.conditions.find((c) => c.id === 'loanCap').status).toBe('matches');
    expect(check({ loanAmountRupees: 3000000 }).conditions.find((c) => c.id === 'loanCap').status).toBe('conflicts');
  });
});

describe('status and guide', () => {
  it('never shows open', () => {
    const s = guideStatus(ALL, NOW);
    expect(s.showAsOpen).toBe(false);
    expect(s.label).toBe('institution_mediated_no_window_announced');
  });
  it('builds the guide with gaps and withholds stale facts', () => {
    const g = buildGuide(ALL, NOW);
    expect(g.records.map((r) => r.id)).toEqual(['pmay-u2-iss-eligibility-extra', 'pmay-u2-iss-lender-route', 'pmay-u2-iss-after-subsidy', 'pmay-u2-iss-calculator']);
    expect(g.records[0].gaps).toHaveLength(3);
    expect(buildGuide(ALL, at('2027-06-01')).records.every((r) => r.facts.length === 0)).toBe(true);
  });
  it('resolves an eight-step journey across both record sets, withheld when stale, throws on a missing reference', () => {
    const steps = buildJourney(ALL, ISS_JOURNEY, NOW);
    expect(steps.map((s) => s.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(steps.every((s) => s.state === 'shown')).toBe(true);
    expect(buildJourney(ALL, ISS_JOURNEY, at('2027-06-01')).every((s) => s.state === 'withheld')).toBe(true);
    expect(() => buildJourney(ALL, [{ order: 1, id: 'x', title: 'x', where: 'x', refs: [['pmay-u2-iss', 'nope']] }], NOW)).toThrow(/missing fact/);
  });
});

describe('checkIssConditions', () => {
  it('shows no conflicts for consistent answers and never says eligible or computes a subsidy', () => {
    const r = check();
    expect(r.summary).toBe('no_conflicts_with_stated_answers');
    expect(r.subsidyComputed).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/"eligible"/);
    expect(r.calculatorUrl).toMatch(/Subsidy-Calculator/);
    expect(r.conditions.every((c) => c.source && c.source.sourceUrl)).toBe(true);
    expect(r.conditions.find((c) => c.id === 'incomeBands').band).toBe('LIG');
  });
  it('flags a loan sanctioned or disbursed before the cut-off', () => {
    expect(status(check({ loanSanctionDate: '2024-08-31' }), 'loanCutoff')).toBe('conflicts');
    expect(status(check({ loanDisbursalDate: '2024-08-31' }), 'loanCutoff')).toBe('conflicts');
    expect(status(check({ loanSanctionDate: '2024-09-01', loanDisbursalDate: '2024-09-01' }), 'loanCutoff')).toBe('matches');
    expect(status(check({ loanDisbursalDate: null }), 'loanCutoff')).toBe('check_with_lender');
  });
  it('applies the income bands and the highest band', () => {
    expect(check({ annualIncomeRupees: 300000 }).conditions.find((c) => c.id === 'incomeBands').band).toBe('EWS');
    expect(check({ annualIncomeRupees: 900000 }).conditions.find((c) => c.id === 'incomeBands').band).toBe('MIG');
    expect(status(check({ annualIncomeRupees: 900001 }), 'incomeBands')).toBe('conflicts');
  });
  it('applies loan, house value, carpet area and tenure limits', () => {
    expect(status(check({ loanAmountRupees: 2500001 }), 'loanCap')).toBe('conflicts');
    expect(status(check({ propertyValueRupees: 3500001 }), 'propertyCap')).toBe('conflicts');
    expect(status(check({ carpetAreaSqm: 121 }), 'carpetCap')).toBe('conflicts');
    expect(status(check({ carpetAreaSqm: 120, purpose: 'construction' }), 'carpetCap')).toBe('check_with_lender');
    expect(status(check({ carpetAreaSqm: 120, purpose: 'purchase' }), 'carpetCap')).toBe('matches');
    expect(status(check({ tenureYears: 4 }), 'minTenure')).toBe('conflicts');
    expect(status(check({ tenureYears: 5 }), 'minTenure')).toBe('check_with_lender');
    expect(status(check({ tenureYears: 6 }), 'minTenure')).toBe('matches');
  });
  it('explains that only the first part of a larger loan earns subsidy', () => {
    const r = check({ loanAmountRupees: 1500000 });
    expect(r.conditions.find((c) => c.id === 'subsidisedLoanPortion').detail).toMatch(/first Rs 8,00,000/);
  });
  it('handles house ownership, prior benefit, purpose and lender answers', () => {
    expect(status(check({ ownsOtherPuccaHouse: 'yes' }), 'noPuccaElsewhere')).toBe('conflicts');
    expect(status(check({ ownsOtherPuccaHouse: 'unsure' }), 'noPuccaElsewhere')).toBe('check_with_lender');
    expect(status(check({ housingBenefitLast20Years: 'yes' }), 'noPriorBenefit')).toBe('conflicts');
    expect(status(check({ purpose: 'land_only' }), 'landOnlyExcluded')).toBe('conflicts');
    expect(status(check({ purpose: 'repair_extension' }), 'repairExcluded')).toBe('conflicts');
    expect(status(check({ purpose: 'land_plus_construction' }), 'landOnlyExcluded')).toBe('matches');
    expect(status(check({ lenderHasMoU: 'no' }), 'lenderMoU')).toBe('conflicts');
    expect(status(check({ lenderHasMoU: 'unsure' }), 'lenderMoU')).toBe('check_with_lender');
  });
  it('summarises conflicts, items to confirm and an empty form', () => {
    expect(check({ annualIncomeRupees: 1000000 }).summary).toBe('conflicts_found');
    expect(check({ tenureYears: 5 }).summary).toBe('some_to_confirm');
    expect(checkIssConditions({}, ISS_RULES, ALL, NOW).summary).toBe('nothing_answered');
  });
  it('withholds every condition when the source facts are stale and never decides from them', () => {
    const r = check({ annualIncomeRupees: 5000000 }, at('2027-06-01'));
    expect(r.conditions.every((c) => c.status === 'withheld')).toBe(true);
    expect(r.summary).toBe('rules_withheld_stale');
  });
  it('rejects extra keys, bad values and identifiers', () => {
    expect(() => checkIssConditions({ aadhaar: '1234 5678 9012' }, ISS_RULES, ALL, NOW)).toThrow(/not accepted/);
    expect(() => check({ annualIncomeRupees: -1 })).toThrow();
    expect(() => check({ annualIncomeRupees: '500000' })).toThrow();
    expect(() => check({ loanSanctionDate: '2025-02-30' })).toThrow(/calendar day/);
    expect(() => check({ ownsOtherPuccaHouse: 'maybe' })).toThrow();
    expect(() => check({ purpose: 'party' })).toThrow();
    expect(() => checkIssConditions({}, ISS_RULES.filter((r) => r.id !== 'loanCap'), ALL, NOW)).toThrow(/Rule loanCap is missing/);
  });
});

describe('claimDueBy', () => {
  it('adds the sourced window to the disbursal date, in calendar days', () => {
    const r = claimDueBy('2026-12-01', ISS_RULES, ALL, NOW);
    expect(r.claimDueBy).toBe('2026-12-31');
    expect(r.status).toBe('claim_window_open');
    expect(r.daysLeft).toBe(24);
    expect(r.notice).toMatch(/lender/);
  });
  it('reports a passed window, withholds when stale and rejects a bad date', () => {
    expect(claimDueBy('2026-10-01', ISS_RULES, ALL, NOW).status).toBe('claim_window_passed');
    expect(claimDueBy('2026-12-01', ISS_RULES, ALL, at('2027-06-01')).status).toBe('withheld');
    expect(() => claimDueBy('01-12-2026', ISS_RULES, ALL, NOW)).toThrow();
  });
});

describe('printable sheet', () => {
  it('prints locators, caveats, gaps and the fraud warning', () => {
    const text = printableGuide(ALL, NOW, FRAUD_WARNING).join('\n');
    expect(text).toMatch(/not an approval or an application/);
    expect(text).toMatch(/CAVEAT:/);
    expect(text).toMatch(/NOT STATED \(which banks/);
    expect(FRAUD_WARNING).toMatch(/does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee/);
  });
});
