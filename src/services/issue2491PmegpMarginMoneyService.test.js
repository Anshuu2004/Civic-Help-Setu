import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  SELF_CHECK_QUESTIONS,
  diffRecords,
  evaluateFact,
  evaluateRecord,
  evaluateRecordStatus,
  illustrateCostSplit,
  listRecords,
  printableGuide,
  selfCheck,
} from './issue2491PmegpMarginMoneyService.js';
import { BENEFIT_TYPES, NOT_FOUND, OFFICIAL_LINKS, PMEGP_RECORDS, RATE_TABLE, SAFETY_WARNINGS } from '../data/issue2491PmegpMarginMoneyData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => PMEGP_RECORDS.find((r) => r.id === id);
const clone = (o) => JSON.parse(JSON.stringify(o));
const sub = byId('pmegp-subsidy-cost-and-lock-in');

describe('researched records', () => {
  it('has 3 distinct records with 29 sourced facts', () => {
    expect(PMEGP_RECORDS).toHaveLength(3);
    expect(new Set(PMEGP_RECORDS.map((r) => r.id)).size).toBe(3);
    expect(PMEGP_RECORDS.reduce((a, r) => a + Object.keys(r.facts).length, 0)).toBe(29);
  });
  it('every fact has an official source, locator, quote of at most 25 words, last-verified date and a date or basis', () => {
    for (const r of PMEGP_RECORDS) {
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
    for (const r of PMEGP_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('describes PMEGP as a credit-linked subsidy, not free machinery or a grant', () => {
    expect(sub.benefitType).toBe('credit-linked-subsidy');
    expect(BENEFIT_TYPES['credit-linked-subsidy']).toMatch(/not free machinery/);
    expect(sub.facts.notFreeMachinery.value).toMatch(/on top of a bank loan/);
    expect(SAFETY_WARNINGS[0]).toMatch(/does not give free machinery/);
  });
  it('states rates and limits only as printed in the sources', () => {
    expect(sub.facts.generalRate.value).toMatch(/25%.*rural.*15%.*urban/);
    expect(sub.facts.specialRate.value).toMatch(/35%.*rural.*25%.*urban/);
    expect(sub.facts.projectCostCap.value).toMatch(/Rs\. 50 lakh.*Rs\. 20 lakh/);
    expect(sub.facts.ownContribution.value).toMatch(/5%.*Special.*10%.*General/);
    expect(sub.facts.lockIn.value).toMatch(/3 years/);
    expect(sub.facts.generalRate.publishedOn).toBe('2024-08-01');
  });
  it('keeps the rate table in step with the fact text it cites', () => {
    const { subsidyPercent: s, projectCostCapLakh: c, ownContributionPercent: o } = RATE_TABLE;
    const text = (ref) => byId(ref.recordId).facts[ref.field].value;
    expect(text(s.general.factRef)).toContain(`${s.general.rural}%`);
    expect(text(s.general.factRef)).toContain(`${s.general.urban}%`);
    expect(text(s.special.factRef)).toContain(`${s.special.rural}%`);
    expect(text(s.special.factRef)).toContain(`${s.special.urban}%`);
    expect(text(c.factRef)).toContain(`Rs. ${c.manufacturing} lakh`);
    expect(text(c.factRef)).toContain(`Rs. ${c.service} lakh`);
    expect(text(o.factRef)).toContain(`${o.special}%`);
    expect(text(o.factRef)).toContain(`${o.general}%`);
  });
  it('does not turn a committee recommendation into a changed rule', () => {
    expect(sub.facts.ceilingUnderReview.value).toMatch(/recommendation, not a change/);
    expect(sub.facts.generalRate.value).not.toMatch(/recommend/);
  });
  it('shows the conflict between online-only terms and the offline form instead of choosing', () => {
    const a = byId('pmegp-application-and-grievance');
    expect(a.facts.onlineOnlyTerms.value).toMatch(/online only/);
    expect(a.facts.offlineForm.value).toMatch(/differs from the terms page/);
  });
  it('admits what was not read, including the unreachable KVIC host', () => {
    expect(NOT_FOUND.join(' ')).toMatch(/kviconline|KVIC e-portal/);
    expect(NOT_FOUND.join(' ')).toMatch(/document checklist/);
    for (const r of PMEGP_RECORDS) expect(r.application.window).toBeNull();
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/middleman/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    const keys = new Set(PMEGP_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
  it('cross-references PM Vishwakarma instead of repeating it', () => {
    expect(PMEGP_RECORDS.flatMap((r) => r.related).map((x) => x.directory)).toContain('#2490');
  });
});

describe('status on 2026-12-07', () => {
  it('is ongoing per a dated source but never open, because no window is announced', () => {
    for (const r of PMEGP_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
      expect(v.applications.state).toBe('not_announced');
      expect(v.statusText).toMatch(/not announced/);
      expect(v.warnings).toBe(SAFETY_WARNINGS);
    }
    expect(evaluateRecord(sub, TODAY).benefitTypeMeaning).toMatch(/locked account/);
  });
  it('becomes unconfirmed once its dated source is over a year old', () => {
    const r = clone(sub);
    for (const f of Object.values(r.facts)) f.lastVerifiedOn = '2027-03-20';
    expect(evaluateRecordStatus(r, at('2027-03-21')).status).toBe(RECORD_STATUS.SOURCE_OLD);
  });
  it('withholds facts and is never current when verification is stale', () => {
    const r = clone(sub);
    for (const f of Object.values(r.facts)) f.lastVerifiedOn = '2026-06-01';
    const v = evaluateRecord(r, TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('shows a window as open only with an approved review', () => {
    // TEST DATA ONLY: placeholder window and host.
    const r = clone(sub);
    r.application.window = { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/notice' };
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.DATES_IN_RANGE_PENDING_REVIEW);
    r.reviewStatus = 'approved';
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.OPEN);
  });
  it('groups all three records as current-per-source with caveats', () => {
    const g = listRecords(PMEGP_RECORDS, TODAY);
    expect(g.current).toHaveLength(3);
    expect(g.closed).toHaveLength(0);
  });
});

describe('cost illustration', () => {
  it('splits a general-category rural manufacturing project as printed', () => {
    const r = illustrateCostSplit(PMEGP_RECORDS, { projectCostLakh: 10, sector: 'manufacturing', category: 'general', area: 'rural' }, TODAY);
    expect(r).toMatchObject({ available: true, subsidyPercent: 25, marginMoneyLakh: 2.5, ownContributionPercent: 10, ownContributionLakh: 1, bankLoanAskedLakh: 9, overCap: false });
    expect(r.explanation).toMatch(/not free machinery/);
    expect(r.disclaimer).toMatch(/A bank decides/);
  });
  it('uses the special-category urban rate and the service cap', () => {
    const r = illustrateCostSplit(PMEGP_RECORDS, { projectCostLakh: 30, sector: 'service', category: 'special', area: 'urban' }, TODAY);
    expect(r).toMatchObject({ costEarningSubsidyLakh: 20, subsidyPercent: 25, marginMoneyLakh: 5, ownContributionLakh: 1.5, overCap: true });
  });
  it('gives no number when a source for a rate is stale', () => {
    const recs = clone(PMEGP_RECORDS);
    recs[1].facts.generalRate.lastVerifiedOn = '2026-01-01';
    const r = illustrateCostSplit(recs, { projectCostLakh: 10, sector: 'manufacturing', category: 'general', area: 'rural' }, TODAY);
    expect(r.available).toBe(false);
    expect(r.marginMoneyLakh).toBeUndefined();
    expect(illustrateCostSplit(recs, { projectCostLakh: 10, sector: 'manufacturing', category: 'special', area: 'rural' }, TODAY).available).toBe(true);
  });
  it('rejects bad numbers, unknown choices and extra fields', () => {
    const ok = { projectCostLakh: 10, sector: 'service', category: 'general', area: 'urban' };
    expect(() => illustrateCostSplit(PMEGP_RECORDS, { ...ok, projectCostLakh: -1 }, TODAY)).toThrow(/positive/);
    expect(() => illustrateCostSplit(PMEGP_RECORDS, { ...ok, projectCostLakh: '10' }, TODAY)).toThrow(/positive/);
    expect(() => illustrateCostSplit(PMEGP_RECORDS, { ...ok, sector: 'farming' }, TODAY)).toThrow(/sector/);
    expect(() => illustrateCostSplit(PMEGP_RECORDS, { ...ok, aadhaar: '123412341234' }, TODAY)).toThrow(/not accepted/);
  });
});

describe('non-binding self-check', () => {
  const ok = { age18OrMore: 'yes', newProject: 'yes', governmentSubsidyBefore: 'no', familyMemberAssisted: 'no', projectBuysAssets: 'yes' };
  it('never says eligible and points to the rule that may apply', () => {
    expect(selfCheck(ok).result).toBe('may_be_relevant');
    expect(selfCheck(ok).disclaimer).toMatch(/not an eligibility decision/);
    expect(selfCheck({ ...ok, newProject: 'no' })).toMatchObject({ result: 'may_not_qualify', rulesThatMayApply: [{ field: 'newProjectsOnly' }] });
    expect(selfCheck({ ...ok, projectBuysAssets: 'no' }).result).toBe('may_not_qualify');
    expect(selfCheck({ ...ok, familyMemberAssisted: 'unsure' }).result).toBe('cannot_tell');
  });
  it('rejects extra keys and free text', () => {
    expect(() => selfCheck({ ...ok, bank: 'x' })).toThrow(/not accepted/);
    expect(() => selfCheck({ ...ok, age18OrMore: 'my mobile 9999999999' })).toThrow(/must be one of/);
    expect(Object.keys(SELF_CHECK_QUESTIONS)).toHaveLength(5);
  });
});

describe('printable guide and version diff', () => {
  it('lists each fact with source and dates and the pending-review notice', () => {
    const text = printableGuide(PMEGP_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/2026-12-07/);
    expect(text).toMatch(/Awaiting maintainer review/);
    expect(text).toMatch(/published 2024-08-01/);
    expect(text).toMatch(/published not printed/);
    expect(text).not.toMatch(/open for applications/i);
  });
  it('reports what changed between versions', () => {
    const b = clone(sub);
    b.facts.lockIn.value = 'Changed.';
    b.version = 2;
    expect(JSON.stringify(diffRecords(sub, b))).toMatch(/lockIn/);
  });
});
