import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  SELF_CHECK_QUESTIONS,
  diffRecords,
  evaluateFact,
  evaluateRecord,
  evaluateRecordStatus,
  fundAmounts,
  listRecords,
  printableGuide,
  selfCheck,
  supportRoute,
} from './issue2493ShgLivelihoodSupportService.js';
import { BENEFIT_TYPES, NOT_FOUND, OFFICIAL_LINKS, SAFETY_WARNINGS, SHG_RECORDS } from '../data/issue2493ShgLivelihoodSupportData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => SHG_RECORDS.find((r) => r.id === id);
const clone = (o) => JSON.parse(JSON.stringify(o));
const cap = byId('nrlm-shg-capitalisation-support');

describe('researched records', () => {
  it('has 4 distinct records with 21 sourced facts', () => {
    expect(SHG_RECORDS).toHaveLength(4);
    expect(new Set(SHG_RECORDS.map((r) => r.id)).size).toBe(4);
    expect(SHG_RECORDS.reduce((a, r) => a + Object.keys(r.facts).length, 0)).toBe(21);
  });
  it('every fact has an official source, locator, quote of at most 25 words, last-verified date and a date or basis', () => {
    for (const r of SHG_RECORDS) {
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
    for (const r of SHG_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('states amounts only as printed and dates each source', () => {
    expect(cap.facts.revolvingFundCurrent.value).toMatch(/Rs 20,000 to Rs 30,000/);
    expect(cap.facts.communityInvestmentFundCurrent.value).toMatch(/Rs 2\.50 lakh/);
    expect(cap.facts.revolvingFundCurrent.publishedOn).toBe('2026-08-04');
    expect(cap.facts.revolvingFund2025.publishedOn).toBe('2025-07-22');
    expect(cap.facts.fundsStayWithGroup.publishedOn).toBe('2022-03-29');
    const bank = byId('nrlm-shg-bank-credit-interest-subvention');
    expect(bank.facts.interestUpTo3Lakh.value).toMatch(/7% per annum/);
    expect(bank.benefitType).toBe('concession');
  });
  it('shows the revolving-fund disagreement between sources instead of resolving it', () => {
    expect(cap.facts.revolvingFundConflict.value).toMatch(/Rs 10,000-15,000/);
    expect(cap.facts.revolvingFundConflict.value).toMatch(/not explained/);
    expect(cap.facts.revolvingFundConflict.publishedOn).toBe('2023-12-06');
  });
  it('describes the money as a group corpus, not a personal grant or equipment', () => {
    expect(cap.benefitType).toBe('group-corpus');
    expect(BENEFIT_TYPES['group-corpus']).toMatch(/not a personal grant and not equipment/);
    expect(SAFETY_WARNINGS[0]).toMatch(/not a personal grant/);
    expect(byId('nrlm-enterprise-and-asset-support').application.note).toMatch(/no direct equipment grant was found/);
  });
  it('admits what was not read, including the portal named in the issue', () => {
    expect(NOT_FOUND.join(' ')).toMatch(/nrlm\.gov\.in/);
    expect(NOT_FOUND.join(' ')).toMatch(/State Rural Livelihoods Mission/);
    for (const r of SHG_RECORDS) expect(r.application.window).toBeNull();
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    const keys = new Set(SHG_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
  it('points to PMFME seed capital instead of repeating it', () => {
    expect(cap.related[0].directory).toBe('#2512');
  });
});

describe('status on 2026-12-07', () => {
  it('is ongoing per a dated source but never open', () => {
    for (const r of SHG_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
      expect(v.applications.state).toBe('not_announced');
      expect(v.warnings).toBe(SAFETY_WARNINGS);
    }
    expect(evaluateRecord(cap, TODAY).benefitTypeMeaning).toMatch(/stays with the group/);
  });
  it('becomes unconfirmed once its dated source is over a year old', () => {
    const r = clone(cap);
    for (const f of Object.values(r.facts)) f.lastVerifiedOn = '2027-08-01';
    expect(evaluateRecordStatus(r, at('2027-08-05')).status).toBe(RECORD_STATUS.SOURCE_OLD);
  });
  it('withholds facts and is never current when verification is stale', () => {
    const r = clone(cap);
    for (const f of Object.values(r.facts)) f.lastVerifiedOn = '2026-06-01';
    const v = evaluateRecord(r, TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('shows a window as open only with an approved review', () => {
    // TEST DATA ONLY: placeholder window and host.
    const r = clone(cap);
    r.application.window = { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/notice' };
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.DATES_IN_RANGE_PENDING_REVIEW);
    r.reviewStatus = 'approved';
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.OPEN);
  });
  it('groups all four records as current-per-source with caveats', () => {
    const g = listRecords(SHG_RECORDS, TODAY);
    expect(g.current).toHaveLength(4);
    expect(g.closed).toHaveLength(0);
  });
});

describe('fund amounts', () => {
  it('lists the current figures first and flags the conflicting older one', () => {
    const f = fundAmounts(SHG_RECORDS, TODAY);
    expect(f.available).toBe(true);
    expect(f.current.map((x) => x.field)).toEqual(['revolvingFundCurrent', 'communityInvestmentFundCurrent']);
    expect(f.conflict).toBe(true);
    expect(f.olderOrDifferent.value).toMatch(/10,000-15,000/);
    expect(f.plainWords).toMatch(/stays with the group/);
  });
  it('shows no amount when the current sources are stale', () => {
    const recs = clone(SHG_RECORDS);
    for (const k of ['revolvingFundCurrent', 'communityInvestmentFundCurrent']) recs[0].facts[k].lastVerifiedOn = '2026-01-01';
    const f = fundAmounts(recs, TODAY);
    expect(f.available).toBe(false);
    expect(f.conflict).toBe(false);
    expect(f.current).toHaveLength(0);
  });
});

describe('numbered route', () => {
  it('has six sourced steps, each tied to facts that can be shown', () => {
    const r = supportRoute(SHG_RECORDS, TODAY);
    expect(r.steps).toHaveLength(6);
    expect(r.withheld).toHaveLength(0);
    expect(r.steps[1].text).toMatch(/No public application form was found/);
    expect(r.steps[4].text).toMatch(/must be repaid/);
    expect(r.steps.every((s) => s.sources.every((x) => x.sourceUrl.startsWith('https://') && x.locator))).toBe(true);
  });
  it('withholds a step whose fact is stale', () => {
    const recs = clone(SHG_RECORDS);
    recs[1].facts.interestUpTo3Lakh.lastVerifiedOn = '2026-01-01';
    const r = supportRoute(recs, TODAY);
    expect(r.steps).toHaveLength(5);
    expect(r.withheld[0].text).toMatch(/bank loan/);
  });
});

describe('non-binding self-check', () => {
  const ok = { ruralHousehold: 'yes', inDelhiOrChandigarh: 'no', groupFollowsPanchasutra: 'yes' };
  it('never says eligible and points to the rule that may apply', () => {
    expect(selfCheck(ok).result).toBe('may_be_relevant');
    expect(selfCheck({ ...ok, inDelhiOrChandigarh: 'yes' })).toMatchObject({ result: 'may_not_qualify', rulesThatMayApply: [{ field: 'coverage' }] });
    expect(selfCheck({ ...ok, groupFollowsPanchasutra: 'unsure' }).result).toBe('cannot_tell');
    expect(selfCheck({ ...ok, groupFollowsPanchasutra: 'no_group_yet' }).nextStep).toMatch(/block office/);
    expect(selfCheck(ok).disclaimer).toMatch(/not an eligibility decision/);
  });
  it('rejects extra keys and free text', () => {
    expect(() => selfCheck({ ...ok, bank: 'x' })).toThrow(/not accepted/);
    expect(() => selfCheck({ ...ok, ruralHousehold: 'my village' })).toThrow(/must be one of/);
    expect(Object.keys(SELF_CHECK_QUESTIONS)).toHaveLength(3);
  });
});

describe('printable guide and version diff', () => {
  it('lists each fact with source and dates and the pending-review notice', () => {
    const text = printableGuide(SHG_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/2026-12-07/);
    expect(text).toMatch(/Awaiting maintainer review/);
    expect(text).toMatch(/published 2026-08-04/);
    expect(text).not.toMatch(/open for applications/i);
  });
  it('reports what changed between versions', () => {
    const b = clone(cap);
    b.facts.panchasutra.value = 'Changed.';
    b.version = 2;
    expect(JSON.stringify(diffRecords(cap, b))).toMatch(/panchasutra/);
  });
});
