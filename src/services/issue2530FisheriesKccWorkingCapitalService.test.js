import { describe, it, expect } from 'vitest';
import {
  JOURNEY_STATUS,
  collateralNote,
  complaintTimeline,
  evaluateRecord,
  evaluateSupportFact,
  journeyOutline,
  listRecords,
  printableGuide,
  rulesForSanctionDate,
  subventionBase,
} from './issue2530FisheriesKccWorkingCapitalService.js';
import { BENEFIT_TYPES, FISHERIES_KCC_WC_RECORDS, NOT_READ, SAFETY_WARNINGS } from '../data/issue2530FisheriesKccWorkingCapitalData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => FISHERIES_KCC_WC_RECORDS.find((r) => r.id === id);
const OPTS = { officialDomains: ['gov.in', 'nic.in', 'rbi.org.in'] };

describe('researched records', () => {
  it('has 7 records and 49 sourced facts, all shown with the RBI host accepted', () => {
    expect(FISHERIES_KCC_WC_RECORDS).toHaveLength(7);
    expect(new Set(FISHERIES_KCC_WC_RECORDS.map((r) => r.id)).size).toBe(7);
    let n = 0;
    for (const r of FISHERIES_KCC_WC_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY, OPTS).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
        expect(f.sourceUrl).toMatch(/^https:\/\/(www\.)?rbi\.org\.in\//);
        expect(f.locator.length).toBeGreaterThan(3);
      }
    }
    expect(n).toBe(49);
  });
  it('the RBI host is not accepted by the base #2346 domain list, so the engine must add it', () => {
    const f = byId('fkcc2-facility-structure').facts.composite;
    expect(evaluateSupportFact(f, TODAY).shown).toBe(false);
    const v = evaluateRecord(byId('fkcc2-facility-structure'), TODAY);
    expect(v.facts.length).toBeGreaterThan(0);
    expect(v.withheld).toHaveLength(0);
  });
  it('all records are pending review, bank mediated or complaint based, and show no open application window', () => {
    for (const r of FISHERIES_KCC_WC_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.status).toBe('not_announced');
      expect(r.application.selfRegistration).toBe('not_found');
    }
  });
  it('labels credit records as loans, never grants', () => {
    for (const id of ['fkcc2-facility-structure', 'fkcc2-limit-assessment', 'fkcc2-subvention-mechanics']) expect(byId(id).benefitType).toBe('loan');
    expect(SAFETY_WARNINGS[0]).toMatch(/It must be repaid/);
    expect(byId('fkcc2-subvention-mechanics').facts.paidToLender.value).toMatch(/not to the borrower/);
  });
  it('flags the one place where 2019 and 2026 documents differ instead of hiding it', () => {
    expect(byId('fkcc2-facility-structure').facts.investmentPart.value).toMatch(/two documents differ/);
  });
  it('states the 2025-26 sub-limit from the RBI circular without guessing 2026-27', () => {
    const cap = byId('fkcc2-subvention-mechanics').facts.cap.value;
    expect(cap).toMatch(/Rs 2 lakh per farmer/);
    expect(cap).toMatch(/does not mention a Rs 5 lakh limit/);
    expect(byId('fkcc2-subvention-mechanics').application.note).toMatch(/No 2026-27 circular was found/);
  });
  it('has not-read items, anti-fraud warnings and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(NOT_READ.length).toBeGreaterThanOrEqual(4);
    const keys = new Set(FISHERIES_KCC_WC_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
  it('prints no state or office phone number, only the RBI contact centre line from the RBI FAQ', () => {
    const all = JSON.stringify(FISHERIES_KCC_WC_RECORDS);
    expect(all).not.toMatch(/\b\d{3,5}[- ]\d{6,8}\b/);
    expect(all).not.toMatch(/\b[6-9]\d{9}\b/);
    expect(byId('fkcc2-grievance-escalation').facts.contactCentre.value).toMatch(/not a bank or state office number/);
  });
});

describe('journey status on 2026-12-07', () => {
  it('records under the June 2026 Directions are not yet in force and not shown as current', () => {
    for (const id of ['fkcc2-facility-structure', 'fkcc2-limit-assessment', 'fkcc2-collateral-documents-charges', 'fkcc2-operation-repayment-renewal']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.programme.status).toBe(JOURNEY_STATUS.NOT_YET_IN_FORCE);
      expect(v.showAsCurrent).toBe(false);
      expect(v.programmeText).toMatch(/not yet in force/);
    }
  });
  it('becomes current from 1 January 2027 and stale after 90 days', () => {
    expect(evaluateRecord(byId('fkcc2-facility-structure'), at('2026-12-31')).showAsCurrent).toBe(false);
    expect(evaluateRecord(byId('fkcc2-facility-structure'), at('2027-01-01')).showAsCurrent).toBe(true);
    expect(evaluateRecord(byId('fkcc2-facility-structure'), at('2027-03-07')).showAsCurrent).toBe(true);
    const stale = evaluateRecord(byId('fkcc2-facility-structure'), at('2027-03-08'));
    expect(stale.programme.status).toBe(JOURNEY_STATUS.STALE);
    expect(stale.showAsCurrent).toBe(false);
    expect(stale.facts).toHaveLength(0);
  });
  it('the 2025-26 subvention record is ended with continuation unconfirmed, the 2019 one is historical', () => {
    const m = evaluateRecord(byId('fkcc2-subvention-mechanics'), TODAY);
    expect(m.programme.status).toBe(JOURNEY_STATUS.ENDED_UNCONFIRMED);
    expect(m.showAsCurrent).toBe(false);
    const old = evaluateRecord(byId('fkcc2-superseded-2019-subvention'), TODAY);
    expect(old.programme.status).toBe(JOURNEY_STATUS.SUPERSEDED);
    expect(old.showAsCurrent).toBe(false);
    expect(old.name).toMatch(/^OLD scheme, do not use/);
  });
  it('the grievance record has no period claim and is current', () => {
    const g = evaluateRecord(byId('fkcc2-grievance-escalation'), TODAY);
    expect(g.programme.status).toBe(JOURNEY_STATUS.NO_PERIOD);
    expect(g.showAsCurrent).toBe(true);
  });
  it('groups records so that only verified-and-in-force ones are current', () => {
    const g = listRecords(FISHERIES_KCC_WC_RECORDS, TODAY);
    expect(g.current.map((r) => r.id)).toEqual(['fkcc2-grievance-escalation']);
    expect(g.notYetInForce).toHaveLength(4);
    expect(g.endedUnconfirmed.map((r) => r.id)).toEqual(['fkcc2-subvention-mechanics']);
    expect(g.historical.map((r) => r.id)).toEqual(['fkcc2-superseded-2019-subvention']);
    expect(g.needsAttention).toHaveLength(0);
  });
  it('filters by asset type', () => {
    expect(listRecords(FISHERIES_KCC_WC_RECORDS, TODAY, { assetType: 'grievance' }).current).toHaveLength(1);
  });
  it('an invalid effective date is unverified, not current', () => {
    const rec = { ...byId('fkcc2-facility-structure'), programme: { period: 'x', periodEndsOn: null, effectiveFrom: '2027-13-40', continuation: null } };
    const v = evaluateRecord(rec, TODAY);
    expect(v.programme.status).toBe(JOURNEY_STATUS.UNVERIFIED);
    expect(v.showAsCurrent).toBe(false);
  });
});

describe('rules by sanction date', () => {
  it('splits at 1 January 2027', () => {
    expect(rulesForSanctionDate({ sanctionedOn: '2026-12-31' }).ruleSet).toBe('earlier_rules_until_maturity_or_next_renewal');
    expect(rulesForSanctionDate({ sanctionedOn: '2027-01-01' }).ruleSet).toBe('rbi_kcc_directions_2026');
  });
  it('rejects bad dates', () => {
    expect(() => rulesForSanctionDate({ sanctionedOn: '2027-02-30' })).toThrow();
    expect(() => rulesForSanctionDate({ sanctionedOn: 'soon' })).toThrow();
    expect(() => rulesForSanctionDate({})).toThrow();
  });
});

describe('subvention base (2025-26 circular illustrations)', () => {
  const lakh = (n) => n * 100000;
  const cases = [
    // [crop, allied, covered crop, covered allied] from Illustrations I to V of the RBI circular of 13 Jan 2026
    [1.5, 1, 1.5, 1],
    [0.5, 2.5, 0.5, 2],
    [1.75, 2.25, 1.75, 1.25],
    [2, 2.5, 2, 1],
    [3.15, 0.85, 3, 0],
  ];
  it.each(cases)('crop %s lakh + allied %s lakh', (crop, allied, cc, ac) => {
    const r = subventionBase({ cropLimitRupees: lakh(crop), alliedLimitRupees: lakh(allied) });
    expect(r.cropCoveredForSubvention).toBeCloseTo(lakh(cc), 2);
    expect(r.alliedCoveredForSubvention).toBeCloseTo(lakh(ac), 2);
  });
  it('an allied-only borrower is capped at Rs 2 lakh', () => {
    const r = subventionBase({ alliedLimitRupees: 300000 });
    expect(r.alliedCoveredForSubvention).toBe(200000);
    expect(r.alliedNotCovered).toBe(100000);
    expect(r.oneYearInterestOnCoveredAlliedAt7Percent).toBe(14000);
    expect(r.oneYearInterestOnCoveredAlliedAt4PercentIfRepaidOnTime).toBe(8000);
    expect(r.principalIsRepayable).toBe(true);
  });
  it('labels the result as a 2025-26 reading and not a promise', () => {
    expect(subventionBase({ alliedLimitRupees: 50000 }).disclaimer).toMatch(/No 2026-27 circular was found/);
  });
  it('rejects bad input', () => {
    expect(() => subventionBase({ alliedLimitRupees: 0 })).toThrow();
    expect(() => subventionBase({ alliedLimitRupees: -5 })).toThrow();
    expect(() => subventionBase({ alliedLimitRupees: 'abc' })).toThrow();
    expect(() => subventionBase({ alliedLimitRupees: true })).toThrow();
    expect(() => subventionBase({ cropLimitRupees: -1, alliedLimitRupees: 1000 })).toThrow();
    expect(() => subventionBase({ alliedLimitRupees: 1e12 })).toThrow();
  });
});

describe('collateral note', () => {
  it('bands at Rs 2 lakh and Rs 3 lakh', () => {
    expect(collateralNote({ amountRupees: 200000 }).band).toBe('collateral_and_margin_to_be_waived');
    expect(collateralNote({ amountRupees: 200001 }).band).toBe('bank_decides_under_its_policy');
    expect(collateralNote({ amountRupees: 250000 }).note).toMatch(/tie-up/);
    expect(collateralNote({ amountRupees: 350000 }).note).not.toMatch(/tie-up/);
  });
  it('never promises sanction', () => {
    expect(collateralNote({ amountRupees: 50000 }).note).toMatch(/bank still decides/);
    expect(() => collateralNote({ amountRupees: 0 })).toThrow();
  });
});

describe('complaint timeline', () => {
  it('computes the 30-day and 90-day dates', () => {
    const t = complaintTimeline({ complainedToBankOn: '2026-12-01' });
    expect(t.noReplyEscalationFrom).toBe('2026-12-31');
    expect(t.mustEscalateBy).toBe('2027-03-31');
    expect(t.steps.join(' ')).toMatch(/no fee|There is no fee/i);
  });
  it('a later bank reply moves the 90-day anchor', () => {
    const t = complaintTimeline({ complainedToBankOn: '2026-12-01', bankLastReplyOn: '2027-01-15' });
    expect(t.mustEscalateBy).toBe('2027-04-15');
    expect(t.unsatisfiedWithReplyMayEscalateFrom).toBe('2027-01-15');
  });
  it('an early reply does not move it', () => {
    expect(complaintTimeline({ complainedToBankOn: '2026-12-01', bankLastReplyOn: '2026-12-10' }).mustEscalateBy).toBe('2027-03-31');
  });
  it('rejects bad dates', () => {
    expect(() => complaintTimeline({ complainedToBankOn: '2026-02-30' })).toThrow();
    expect(() => complaintTimeline({ complainedToBankOn: '2026-12-01', bankLastReplyOn: '2026-11-01' })).toThrow();
    expect(() => complaintTimeline({ complainedToBankOn: '2026-12-01', bankLastReplyOn: 'x' })).toThrow();
  });
});

describe('journey outline', () => {
  it('is numbered, tied to records and admits what was not read', () => {
    const steps = journeyOutline();
    expect(steps.map((s) => s.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(steps.at(-1).basis).toBe('not_read');
    expect(steps.filter((s) => s.basis !== 'not_read').every((s) => FISHERIES_KCC_WC_RECORDS.some((r) => r.id === s.basis))).toBe(true);
    expect(steps.map((s) => s.text).join(' ')).not.toMatch(/guarantee|will be sanctioned/);
  });
});

describe('printable guide', () => {
  it('carries sources and dates and labels not-in-force and old records', () => {
    const lines = printableGuide(FISHERIES_KCC_WC_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    expect(lines.find((l) => l.startsWith('- KCC for fisheries: how the facility is built'))).toMatch(/not yet in force/);
    expect(lines.find((l) => l.startsWith('- OLD scheme'))).toMatch(/Historical only/);
    expect(lines.some((l) => l.includes('rbi.org.in') && l.includes('published 2026-06-19') && l.includes('verified 2026-12-07'))).toBe(true);
    expect(lines.some((l) => l.includes('published not printed'))).toBe(true);
    expect(lines.filter((l) => l.startsWith('Not read:'))).toHaveLength(NOT_READ.length);
  });
});
