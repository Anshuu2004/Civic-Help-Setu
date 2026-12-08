import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  checkClaimDocuments,
  claimJourney,
  claimTimeline,
  evaluateRecord,
  evaluateSupportFact,
  indicativeMatches,
  printableGuide,
  stateGuide,
} from './issue2525CattleInsuranceClaimGuideService.js';
import { BENEFIT_TYPES, CLAIM_DOCUMENTS, CLAIM_RECORDS, NOT_READ, SAFETY_WARNINGS, STATES_AND_UTS } from '../data/issue2525CattleInsuranceClaimGuideData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => CLAIM_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 5 records and 24 sourced facts', () => {
    expect(CLAIM_RECORDS).toHaveLength(5);
    expect(new Set(CLAIM_RECORDS.map((r) => r.id)).size).toBe(5);
    let n = 0;
    for (const r of CLAIM_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(24);
  });
  it('all records are pending review, use allowed types and show no open window', () => {
    for (const r of CLAIM_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.status).toBe('not_announced');
      expect(r.application.selfRegistration).toBe('not_found');
    }
  });
  it('states the claim numbers only as printed and flags the two settlement periods', () => {
    const d = byId('lis-claim-documents-and-timeline').facts;
    expect(d.waitingPeriod.value).toMatch(/21 days/);
    expect(d.settlementTime21to25.value).toMatch(/21 to 25 days/);
    expect(d.settlementTime15.value).toMatch(/differ/);
    expect(d.latePenalty.value).toMatch(/12% compound interest/);
    expect(d.fullSumOnDeath.value).toMatch(/not a promise/);
    expect(d.postMortem.value).toMatch(/does not say the farmer pays/);
  });
  it('has anti-fraud warnings, a not-read list and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/Nobody can promise that a claim will be settled/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(NOT_READ.length).toBeGreaterThanOrEqual(4);
    const keys = new Set(CLAIM_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
});

describe('programme status on 2026-12-07', () => {
  it('records have no stated period and are shown without a period claim', () => {
    for (const r of CLAIM_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.NO_PERIOD);
      expect(v.withheld).toHaveLength(0);
    }
  });
  it('shows stale and withholds facts after the 90-day limit', () => {
    const v = evaluateRecord(byId('lis-claim-documents-and-timeline'), at('2027-03-08'));
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(evaluateRecord(byId('lis-claim-documents-and-timeline'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
});

describe('claim timeline', () => {
  it('adds the 21-day waiting period to the policy date', () => {
    expect(claimTimeline({ policyIssuedOn: '2026-12-01' }).earliestClaimDate).toBe('2026-12-22');
    expect(claimTimeline({ policyIssuedOn: '2026-02-10' }).earliestClaimDate).toBe('2026-03-03');
    expect(claimTimeline({ policyIssuedOn: '2027-12-20' }).earliestClaimDate).toBe('2028-01-10');
  });
  it('flags a loss inside the waiting period without deciding the claim', () => {
    const t = claimTimeline({ policyIssuedOn: '2026-12-01', lossOn: '2026-12-10' });
    expect(t.lossWithinWaitingPeriod).toBe(true);
    expect(t.notes.join(' ')).toMatch(/do not assume it is payable/);
    expect(claimTimeline({ policyIssuedOn: '2026-12-01', lossOn: '2026-12-22' }).lossWithinWaitingPeriod).toBe(false);
  });
  it('gives both printed settlement periods', () => {
    const t = claimTimeline({ policyIssuedOn: '2026-10-01', documentsSubmittedOn: '2026-11-30' });
    expect(t.settlementTargets.within15Days).toBe('2026-12-15');
    expect(t.settlementTargets.within21To25Days).toEqual({ from: '2026-12-21', to: '2026-12-25' });
    expect(t.settlementTargets.printedTwice).toMatch(/Ask the insurer in writing/);
  });
  it('rejects impossible dates and orderings', () => {
    expect(() => claimTimeline({ policyIssuedOn: '2026-02-30' })).toThrow(/calendar date/);
    expect(() => claimTimeline({})).toThrow();
    expect(() => claimTimeline({ policyIssuedOn: '2026-12-01', lossOn: '2026-11-30' })).toThrow(/before policyIssuedOn/);
    expect(() => claimTimeline({ policyIssuedOn: '2026-12-01', documentsSubmittedOn: '2026-11-01' })).toThrow();
    expect(() => claimTimeline({ policyIssuedOn: '2026-12-01', lossOn: 'tomorrow' })).toThrow();
  });
});

describe('claim documents', () => {
  it('names exactly four documents', () => {
    expect(CLAIM_DOCUMENTS.map((d) => d.id)).toEqual(['intimation', 'policy-paper', 'claim-form', 'post-mortem-report']);
  });
  it('lists what is missing and never decides the claim', () => {
    const r = checkClaimDocuments(['policy-paper', 'claim-form']);
    expect(r.missing.map((d) => d.id)).toEqual(['intimation', 'post-mortem-report']);
    expect(r.complete).toBe(false);
    expect(r.note).toMatch(/not a decision on the claim/);
    expect(checkClaimDocuments(CLAIM_DOCUMENTS.map((d) => d.id)).complete).toBe(true);
    expect(checkClaimDocuments().missing).toHaveLength(4);
  });
  it('rejects free text, identifiers and non-lists', () => {
    expect(() => checkClaimDocuments(['aadhaar-card'])).toThrow(/not accepted: aadhaar-card/);
    expect(() => checkClaimDocuments(['123412341234'])).toThrow();
    expect(() => checkClaimDocuments('policy-paper')).toThrow(/list/);
  });
});

describe('claim journey', () => {
  it('is numbered, ties steps to records and admits the missing portal', () => {
    const steps = claimJourney();
    expect(steps.map((s) => s.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(steps.filter((s) => s.basis !== 'not_read').every((s) => CLAIM_RECORDS.some((r) => r.id === s.basis))).toBe(true);
    expect(steps[7].basis).toBe('not_read');
    expect(steps.map((s) => s.text).join(' ')).not.toMatch(/guarantee|will be paid|will be settled/);
  });
});

describe('state-wise guide', () => {
  it('lists 36 States/UTs', () => {
    expect(STATES_AND_UTS).toHaveLength(36);
  });
  it('returns the Puducherry record, and none for other States', () => {
    const p = stateGuide('Puducherry', TODAY);
    expect(p.stateRecordStatus).toBe('state_record_read');
    expect(p.stateRecords.map((r) => r.id)).toEqual(['lis-claim-puducherry']);
    expect(p.central).toHaveLength(4);
    const k = stateGuide('Kerala', TODAY);
    expect(k.stateRecordStatus).toBe('no_state_record_read');
    expect(k.advice).toMatch(/No State notification was read/);
  });
  it('rejects unknown places', () => {
    expect(() => stateGuide('Atlantis', TODAY)).toThrow(/36 States/);
  });
});

describe('indicative flow and printable guide', () => {
  it('accepts only a need from a fixed list', () => {
    const out = indicativeMatches(CLAIM_RECORDS, { need: 'documents' });
    expect(out.filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id)).toEqual(['lis-claim-documents-and-timeline']);
    expect(() => indicativeMatches([], { need: 'documents', aadhaar: '123412341234' })).toThrow(/not accepted: aadhaar/);
    expect(() => indicativeMatches([], { need: '9876543210' })).toThrow(/need must be one of/);
    expect(() => indicativeMatches([], undefined)).toThrow();
  });
  it('carries source, locator and dates and lists what was not read', () => {
    const lines = printableGuide(CLAIM_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    expect(lines.some((l) => l.includes('application window: not_announced'))).toBe(true);
    expect(lines.some((l) => l.includes('dahd.gov.in/static/uploads') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
    expect(lines.filter((l) => l.startsWith('Not read:'))).toHaveLength(NOT_READ.length);
  });
});
