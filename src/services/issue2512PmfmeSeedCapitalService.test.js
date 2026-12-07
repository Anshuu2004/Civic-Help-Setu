import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  PROGRAMME_STATUS,
  SELF_CHECK_QUESTIONS,
  applicationJourney,
  compareSeedCapitalAndSubsidy,
  diffRecords,
  evaluateFact,
  evaluateProgrammeStatus,
  evaluateRecord,
  listRecords,
  printableGuide,
  selfCheck,
} from './issue2512PmfmeSeedCapitalService.js';
import { BENEFIT_TYPES, NOT_FOUND, OFFICIAL_LINKS, PMFME_RECORDS, SAFETY_WARNINGS } from '../data/issue2512PmfmeSeedCapitalData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => PMFME_RECORDS.find((r) => r.id === id);
const clone = (o) => JSON.parse(JSON.stringify(o));
const seed = byId('pmfme-shg-seed-capital');
const ind = byId('pmfme-individual-credit-linked-subsidy');

describe('researched records', () => {
  it('has 3 distinct records with 25 sourced facts', () => {
    expect(PMFME_RECORDS).toHaveLength(3);
    expect(new Set(PMFME_RECORDS.map((r) => r.id)).size).toBe(3);
    expect(PMFME_RECORDS.reduce((a, r) => a + Object.keys(r.facts).length, 0)).toBe(25);
  });
  it('every fact has an official source, locator, quote of at most 25 words, last-verified date and a date or basis', () => {
    for (const r of PMFME_RECORDS) {
      for (const f of Object.values(r.facts)) {
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.sourceUrl.startsWith('https://')).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
  });
  it('all records are pending review and use an allowed benefit type', () => {
    for (const r of PMFME_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('states amounts and limits only as printed in the sources', () => {
    expect(seed.facts.amount.value).toMatch(/Rs 40,000 per SHG member/);
    expect(seed.facts.perGroupCap.value).toMatch(/Rs 4 lakh per SHG/);
    expect(seed.facts.perGroupCap.value).toMatch(/guidelines do not print/);
    expect(ind.facts.subsidy.value).toMatch(/35%.*Rs 10 lakh/);
    expect(ind.facts.contribution.value).toMatch(/at least 10%/);
  });
  it('keeps eligibility apart from priority', () => {
    expect(seed.facts.memberEligibility.value).toMatch(/presently engaged in food processing/);
    expect(seed.facts.priority.value).toMatch(/^Priority, not eligibility/);
  });
  it('describes seed capital as a federation grant that reaches the member as a repayable loan', () => {
    expect(seed.benefitType).toBe('federation-grant-then-member-loan');
    expect(BENEFIT_TYPES[seed.benefitType]).toMatch(/member receives a loan, not a grant/);
    expect(seed.facts.federationRoute.value).toMatch(/repay it to the SHG/);
    expect(SAFETY_WARNINGS[0]).toMatch(/not a personal grant/);
  });
  it('keeps the individual credit-linked subsidy separate and not free money', () => {
    expect(ind.benefitType).toBe('credit-linked-subsidy');
    expect(ind.facts.subsidyTimingFaq.value).toMatch(/Not free money/);
    expect(ind.facts.shgCapitalInvestment.value).toMatch(/Separately/);
  });
  it('shows the scheme end-date disagreement instead of choosing one', () => {
    const p = byId('pmfme-scheme-period-and-status');
    expect(p.facts.approvedPeriod.value).toMatch(/2024-25/);
    expect(p.facts.extension.value).toMatch(/September 2026/);
    expect(p.facts.differentEndYear.value).toMatch(/2025-26/);
    expect(p.facts.differentEndYear.value).toMatch(/not settled/);
    expect(p.facts.extension.publishedOn).toBe('2026-05-22');
  });
  it('admits what was not read', () => {
    expect(NOT_FOUND.join(' ')).toMatch(/continues after September 2026/);
    expect(NOT_FOUND.join(' ')).toMatch(/District Resource Person/);
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    const keys = new Set(PMFME_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
  it('points to DAY-NRLM support instead of repeating it', () => {
    expect(seed.related[0]).toMatchObject({ directory: '#2493', id: 'nrlm-shg-capitalisation-support' });
  });
});

describe('programme status on 2026-12-07', () => {
  it('is period ended, continuation unconfirmed, and never current', () => {
    for (const r of PMFME_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
      expect(v.showAsCurrent).toBe(false);
      expect(v.programmeText).toMatch(/no official source read confirms it continues/);
      expect(v.warnings).toBe(SAFETY_WARNINGS);
    }
    expect(evaluateRecord(seed, TODAY).benefitTypeMeaning).toMatch(/not a grant/);
  });
  it('was inside the approved period on 2026-08-01 only when facts had been verified by then', () => {
    expect(evaluateProgrammeStatus(seed, at('2026-08-01')).status).toBe(PROGRAMME_STATUS.UNVERIFIED);
    const r = clone(seed);
    for (const f of Object.values(r.facts)) f.lastVerifiedOn = '2026-07-30';
    expect(evaluateProgrammeStatus(r, at('2026-08-01')).status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
  });
  it('would be shown as continuing only with an official source that says so', () => {
    // TEST DATA ONLY: placeholder continuation fact on an example host.
    const r = clone(seed);
    r.programme.continuation = { value: 'TEST DATA.', sourceUrl: 'https://example.gov.in/c', publishedOn: '2026-11-15', dateBasis: 'TEST', locator: 'TEST', quote: 'test quote', lastVerifiedOn: '2026-12-01' };
    expect(evaluateRecord(r, TODAY).programme.status).toBe(PROGRAMME_STATUS.CONTINUED);
    r.programme.continuation.sourceUrl = 'https://unofficial.example.com/c';
    expect(evaluateRecord(r, TODAY).programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
  });
  it('withholds facts and is never current when verification is stale', () => {
    const r = clone(seed);
    for (const f of Object.values(r.facts)) f.lastVerifiedOn = '2026-06-01';
    const v = evaluateRecord(r, TODAY);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('withholds a fact whose quote is over 25 words', () => {
    const r = clone(seed);
    r.facts.amount.quote = Array(26).fill('word').join(' ');
    const v = evaluateRecord(r, TODAY);
    expect(v.withheld.map((w) => w.field)).toContain('amount');
    expect(v.facts.map((f) => f.field)).not.toContain('amount');
  });
  it('groups all three records as ended and unconfirmed', () => {
    const g = listRecords(PMFME_RECORDS, TODAY);
    expect(g.endedUnconfirmed).toHaveLength(3);
    expect(g.current).toHaveLength(0);
  });
});

describe('seed capital against individual subsidy', () => {
  it('lists four rows with sources and a note that they are separate', () => {
    const c = compareSeedCapitalAndSubsidy(PMFME_RECORDS, TODAY);
    expect(c.rows).toHaveLength(4);
    expect(c.rows[1].seedCapital).toMatch(/Rs 40,000/);
    expect(c.rows[1].individualSubsidy).toMatch(/35%/);
    expect(c.rows.every((r) => r.sources.every((s) => s.sourceUrl.startsWith('https://') && s.locator))).toBe(true);
    expect(c.note).toMatch(/Seed capital is not the individual credit-linked subsidy/);
  });
  it('drops a side whose facts cannot be shown', () => {
    const recs = clone(PMFME_RECORDS);
    recs[1].facts.subsidy.lastVerifiedOn = '2026-01-01';
    const c = compareSeedCapitalAndSubsidy(recs, TODAY);
    expect(c.rows[1].individualSubsidy).toBeNull();
    expect(c.rows[1].seedCapital).toMatch(/Rs 40,000/);
  });
});

describe('numbered journey', () => {
  it('has seven sourced steps and puts the scheme-period check first', () => {
    const j = applicationJourney(PMFME_RECORDS, TODAY);
    expect(j.steps).toHaveLength(7);
    expect(j.withheld).toHaveLength(0);
    expect(j.steps[0].text).toMatch(/extended only till September 2026/);
    expect(j.programmeStatus).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(j.steps.every((s) => s.sources.every((x) => x.sourceUrl.startsWith('https://') && x.locator))).toBe(true);
  });
  it('withholds a step whose fact is stale', () => {
    const recs = clone(PMFME_RECORDS);
    recs[0].facts.training.lastVerifiedOn = '2026-01-01';
    const j = applicationJourney(recs, TODAY);
    expect(j.steps).toHaveLength(6);
    expect(j.withheld[0].text).toMatch(/training/);
  });
});

describe('non-binding self-check', () => {
  const ok = { inShg: 'yes', presentlyDoingFoodProcessing: 'yes', shgHasFederation: 'yes' };
  it('never says eligible and points to the rule that may apply', () => {
    expect(selfCheck(ok).result).toBe('may_be_relevant');
    expect(selfCheck(ok).disclaimer).toMatch(/not an eligibility decision/);
    expect(selfCheck({ ...ok, presentlyDoingFoodProcessing: 'no' })).toMatchObject({ result: 'may_not_qualify', rulesThatMayApply: [{ field: 'memberEligibility' }] });
    expect(selfCheck({ ...ok, shgHasFederation: 'unsure' }).result).toBe('cannot_tell');
  });
  it('rejects extra keys and free text', () => {
    expect(() => selfCheck({ ...ok, aadhaar: '1' })).toThrow(/not accepted/);
    expect(() => selfCheck({ ...ok, inShg: 'my SHG is Lakshmi' })).toThrow(/must be one of/);
    expect(Object.keys(SELF_CHECK_QUESTIONS)).toHaveLength(3);
  });
});

describe('printable guide and version diff', () => {
  it('lists each fact with source and dates and the pending-review notice', () => {
    const text = printableGuide(PMFME_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/2026-12-07/);
    expect(text).toMatch(/Awaiting maintainer review/);
    expect(text).toMatch(/published 2026-05-22/);
    expect(text).toMatch(/published not printed/);
    expect(text).not.toMatch(/open for applications/i);
  });
  it('reports what changed between versions', () => {
    const b = clone(seed);
    b.facts.amount.value = 'Changed.';
    b.version = 2;
    expect(JSON.stringify(diffRecords(seed, b))).toMatch(/amount/);
  });
});
