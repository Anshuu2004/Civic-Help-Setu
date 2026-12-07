import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  SELF_CHECK_QUESTIONS,
  applicationJourney,
  diffRecords,
  evaluateFact,
  evaluateRecord,
  evaluateRecordStatus,
  listRecords,
  printableGuide,
  selfCheck,
} from './issue2490PmVishwakarmaEligibilityService.js';
import { BENEFIT_TYPES, NOT_FOUND, OFFICIAL_LINKS, PM_VISHWAKARMA_RECORDS, SAFETY_WARNINGS } from '../data/issue2490PmVishwakarmaEligibilityData.js';
import { ASSET_BENEFIT_RECORDS } from '../data/issue2439AssetBenefitData.js';
import { SEWING_MACHINE_RECORDS } from '../data/issue2492SewingMachineAssistanceData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => PM_VISHWAKARMA_RECORDS.find((r) => r.id === id);
const clone = (o) => JSON.parse(JSON.stringify(o));

describe('researched records', () => {
  it('has 3 distinct records with 28 sourced facts', () => {
    expect(PM_VISHWAKARMA_RECORDS).toHaveLength(3);
    expect(new Set(PM_VISHWAKARMA_RECORDS.map((r) => r.id)).size).toBe(3);
    const n = PM_VISHWAKARMA_RECORDS.reduce((a, r) => a + Object.keys(r.facts).length, 0);
    expect(n).toBe(28);
  });
  it('every fact has an official source, locator, quote of at most 25 words, last-verified date and a date or basis', () => {
    for (const r of PM_VISHWAKARMA_RECORDS) {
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
    for (const r of PM_VISHWAKARMA_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('states amounts and rules only as printed in the sources', () => {
    const t = byId('pmv-training-and-toolkit-redemption');
    expect(t.facts.toolkitRule.value).toMatch(/up to Rs\. 15,000.*e-RUPI or e-vouchers/);
    expect(t.facts.stipend.value).toMatch(/Rs\. 500 per day/);
    expect(t.benefitType).toBe('e-voucher');
    const e = byId('pmv-eligibility-and-registration');
    expect(e.facts.minimumAge.value).toMatch(/18 years/);
    expect(e.facts.priorLoanRestriction.value).toMatch(/PMEGP.*5 years/);
    expect(e.facts.programmePeriod.value).toMatch(/2027-28/);
  });
  it('shows the source conflict about the registration route instead of choosing one', () => {
    const e = byId('pmv-eligibility-and-registration');
    expect(e.application.selfRegistration).toBe('conflicting_sources');
    expect(e.facts.routeInGuidelines.value).toMatch(/online self-application/);
    expect(e.facts.routeInPib2026.value).toMatch(/Common Service Centres only/);
    expect(e.facts.routeInPib2026.publishedOn).toBe('2026-09-16');
  });
  it('flags that the portal calls the toolkit a grant while the rules describe an e-voucher', () => {
    const t = byId('pmv-training-and-toolkit-redemption');
    expect(t.facts.portalWording.value).toMatch(/grant/);
    expect(t.facts.portalWording.value).toMatch(/voucher, not cash/);
  });
  it('records no application window and admits what was not found', () => {
    for (const r of PM_VISHWAKARMA_RECORDS) expect(r.application.window).toBeNull();
    expect(NOT_FOUND.join(' ')).toMatch(/designated centres/);
    expect(byId('pmv-training-and-toolkit-redemption').application.note).toMatch(/not announced/);
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/no fee|has no fee/i);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    const keys = new Set(PM_VISHWAKARMA_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
  it('points to the existing directory and sewing records instead of repeating them', () => {
    const refs = PM_VISHWAKARMA_RECORDS.flatMap((r) => r.related);
    expect(refs.map((x) => x.id)).toEqual(expect.arrayContaining(['pm-vishwakarma-toolkit', 'pm-vishwakarma-tailor-darzi']));
    expect(ASSET_BENEFIT_RECORDS.map((r) => r.id)).toContain('pm-vishwakarma-toolkit');
    expect(SEWING_MACHINE_RECORDS.map((r) => r.id)).toContain('pm-vishwakarma-tailor-darzi');
    expect(PM_VISHWAKARMA_RECORDS.map((r) => r.id)).not.toContain('pm-vishwakarma-toolkit');
  });
});

describe('status on 2026-12-07', () => {
  it('is ongoing per a dated source but never open, because no window is announced', () => {
    for (const r of PM_VISHWAKARMA_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
      expect(v.applications.state).toBe('not_announced');
      expect(v.statusText).toMatch(/not announced/);
      expect(v.warnings).toBe(SAFETY_WARNINGS);
    }
  });
  it('shows a record as unconfirmed when its dated source is over a year old', () => {
    const r = clone(byId('pmv-help-and-grievance'));
    for (const f of Object.values(r.facts)) f.lastVerifiedOn = '2027-09-19';
    const v = evaluateRecordStatus(r, at('2027-09-20'));
    expect(v.status).toBe(RECORD_STATUS.SOURCE_OLD);
  });
  it('withholds facts and is never current when verification is stale', () => {
    const r = clone(byId('pmv-help-and-grievance'));
    for (const f of Object.values(r.facts)) f.lastVerifiedOn = '2026-06-01';
    const v = evaluateRecord(r, TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('rejects a fact with a quote over 25 words or an unofficial host', () => {
    const f = clone(byId('pmv-help-and-grievance').facts.helpline);
    expect(evaluateFact({ ...f, quote: Array(26).fill('word').join(' ') }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f, sourceUrl: 'https://pm-vishwakarma-free.example.com/' }, TODAY).shown).toBe(false);
  });
  it('shows a window as open only with an approved review and a notice link', () => {
    // TEST DATA ONLY: placeholder window and host.
    const r = clone(byId('pmv-help-and-grievance'));
    r.application.window = { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/notice' };
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.DATES_IN_RANGE_PENDING_REVIEW);
    expect(evaluateRecord(r, TODAY).showAsCurrent).toBe(false);
    r.reviewStatus = 'approved';
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.OPEN);
    delete r.application.window.noticeUrl;
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.UNVERIFIED);
  });
  it('groups the three records as current-per-source with caveats', () => {
    const g = listRecords(PM_VISHWAKARMA_RECORDS, TODAY);
    expect(g.current).toHaveLength(3);
    expect(g.closed).toHaveLength(0);
  });
});

describe('numbered journey', () => {
  it('has nine sourced steps, each tied to facts that can be shown', () => {
    const j = applicationJourney(PM_VISHWAKARMA_RECORDS, TODAY);
    expect(j.steps).toHaveLength(9);
    expect(j.withheld).toHaveLength(0);
    expect(j.steps.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(j.steps[1].text).toMatch(/free/);
    expect(j.steps[6].text).toMatch(/not found/);
    expect(j.steps.every((s) => s.sources.every((x) => x.sourceUrl.startsWith('https://') && x.locator))).toBe(true);
  });
  it('withholds a step whose fact is stale instead of showing it', () => {
    const recs = clone(PM_VISHWAKARMA_RECORDS);
    recs.find((r) => r.id === 'pmv-training-and-toolkit-redemption').facts.toolkitRule.lastVerifiedOn = '2026-01-01';
    const j = applicationJourney(recs, TODAY);
    expect(j.steps.length).toBeLessThan(9);
    expect(j.withheld.some((w) => /e-voucher/.test(w.text))).toBe(true);
  });
});

describe('non-binding self-check', () => {
  const ok = { age18OrMore: 'yes', tradeIsListed: 'yes', governmentService: 'no', familyMemberAlreadyRegistered: 'no', earlierLoan: 'none' };
  it('never says eligible', () => {
    const r = selfCheck(ok);
    expect(r.result).toBe('may_be_relevant');
    expect(JSON.stringify(r)).not.toMatch(/\beligible\b.*you are/i);
    expect(r.disclaimer).toMatch(/not an eligibility decision/);
  });
  it('points to the rule that may rule a person out', () => {
    expect(selfCheck({ ...ok, governmentService: 'yes' })).toMatchObject({ result: 'may_not_qualify', rulesThatMayApply: [{ field: 'governmentService' }] });
    expect(selfCheck({ ...ok, earlierLoan: 'pmegp_or_other_similar_loan' }).result).toBe('may_not_qualify');
    expect(selfCheck({ ...ok, earlierLoan: 'repaid_mudra_or_svanidhi' }).result).toBe('may_be_relevant');
    expect(selfCheck({ ...ok, age18OrMore: 'unsure' }).result).toBe('cannot_tell');
  });
  it('rejects extra keys and values outside the fixed lists, so identifiers cannot be entered', () => {
    expect(() => selfCheck({ ...ok, aadhaar: '123412341234' })).toThrow(/not accepted/);
    expect(() => selfCheck({ ...ok, earlierLoan: 'my bank account 123' })).toThrow(/must be one of/);
    expect(() => selfCheck({})).toThrow();
    expect(Object.keys(SELF_CHECK_QUESTIONS)).toHaveLength(5);
  });
});

describe('printable guide and version diff', () => {
  it('lists each fact with source, dates and the pending-review notice', () => {
    const lines = printableGuide(PM_VISHWAKARMA_RECORDS, TODAY);
    const text = lines.join('\n');
    expect(lines[0]).toMatch(/2026-12-07/);
    expect(text).toMatch(/Awaiting maintainer review/);
    expect(text).toMatch(/published not printed/);
    expect(text).toMatch(/published 2026-09-16/);
    expect(text).not.toMatch(/open for applications/i);
  });
  it('reports what changed between versions', () => {
    const a = clone(byId('pmv-help-and-grievance'));
    const b = clone(a);
    b.facts.helpline.value = 'Changed value.';
    b.version = 2;
    expect(JSON.stringify(diffRecords(a, b))).toMatch(/helpline/);
  });
});
