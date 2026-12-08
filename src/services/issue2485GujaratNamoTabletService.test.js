import { describe, it, expect } from 'vitest';
import {
  COVERAGE_GAPS, NAMO_STATUS, QUOTE_MAX_WORDS, WINDOW_STATUS, checkQuotesAgainstText, contributionBreakdown, findIntegrityProblems,
  namoStatus, printableNamoGuide, selfCheck,
} from './issue2485GujaratNamoTabletService.js';
import { NAMO_TABLET_RECORDS, FETCH_EVIDENCE, LAST_VERIFIED, SAFETY_NOTES, KCG_SCHEME } from '../data/issue2485GujaratNamoTabletData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const record = NAMO_TABLET_RECORDS[0];
const words = (t) => t.trim().split(/\s+/).length;
const reverified = (r, day) => ({ ...r, lastVerifiedOn: day, facts: Object.fromEntries(Object.entries(r.facts).map(([k, f]) => [k, { ...f, lastVerifiedOn: day }])) });

describe('researched record', () => {
  it('holds one pending-review record with eight sourced facts and a not-read list', () => {
    expect(NAMO_TABLET_RECORDS).toHaveLength(1);
    expect(record.reviewStatus).toBe('pending_review');
    expect(record.lastVerifiedOn).toBe(LAST_VERIFIED);
    expect(Object.keys(record.facts)).toHaveLength(8);
    expect(record.notRead.length).toBeGreaterThan(0);
  });

  it('every fact has an official https source, locator, short quote, verification date and a date or basis', () => {
    for (const [name, f] of Object.entries(record.facts)) {
      expect(f.sourceUrl, name).toMatch(/^https:\/\/[^/]+\.gov\.in\//);
      expect(f.locator.length, name).toBeGreaterThan(5);
      expect(words(f.quote), name).toBeLessThanOrEqual(QUOTE_MAX_WORDS);
      expect(f.lastVerifiedOn, name).toBe(LAST_VERIFIED);
      expect(f.publishedOn != null || Boolean(f.publishedNote), name).toBe(true);
    }
  });

  it('has no integrity problems', () => {
    expect(findIntegrityProblems(NAMO_TABLET_RECORDS, TODAY)).toEqual([]);
  });

  it('records the figures exactly as the page states them', () => {
    const f = record.facts;
    expect(f.marketPrice.value).toContain('Rs 8000 to Rs 9000');
    expect(f.statedBudget.value).toContain('Rs 200 crore');
    expect(f.statedBudget.value).toMatch(/Chief Minister/);
    expect(f.scale.value).toContain('3 lakh');
    expect(f.suppliers.value).toMatch(/Acer and Lenovo/);
    expect(f.suppliers.value).toMatch(/no model/i);
    expect(f.eligibilityPointer.value).toMatch(/no income limit/);
  });

  it('keeps fetch evidence with 64-character digests for official hosts', () => {
    expect(FETCH_EVIDENCE.length).toBeGreaterThanOrEqual(3);
    for (const e of FETCH_EVIDENCE) {
      expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(e.url).toMatch(/^https:\/\/[^/]+\.gov\.in\//);
    }
  });

  it('states what was not found, including newspaper reports not being used as facts', () => {
    expect(COVERAGE_GAPS.join(' ')).toMatch(/not official sources/);
  });
});

describe('status never overstates', () => {
  it('is historical and unconfirmed, never open, at the verification date', () => {
    const s = namoStatus(record, TODAY);
    expect(s.status).toBe(NAMO_STATUS.HISTORICAL_UNCONFIRMED);
    expect(s.showAsOpen).toBe(false);
    expect(s.schemeTextDate).toBe('2018-06-29');
    expect(s.schemeTextAgeYears).toBe(8);
    expect(s.windowStatus).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
  });

  it('stays not-open even if a record claims dates without a dated official notice', () => {
    const claimed = { ...record, reviewStatus: 'approved', application: { ...record.application, mode: 'window', opensOn: '2026-12-01', closesOn: '2026-12-31' } };
    expect(namoStatus(claimed, TODAY).showAsOpen).toBe(false);
    expect(namoStatus(claimed, TODAY).windowStatus).toBe(WINDOW_STATUS.UNVERIFIED);
    expect(findIntegrityProblems([claimed], TODAY).map((p) => p.code)).toContain('dates_without_dated_notice');
  });

  it('reports unverified when every fact has gone stale, and withholds the facts', () => {
    const stale = reverified(record, '2026-06-01');
    const s = namoStatus(stale, TODAY);
    expect(s.status).toBe(NAMO_STATUS.UNVERIFIED);
    expect(contributionBreakdown(stale, TODAY).available).toBe(false);
  });

  it('treats a record without a scheme-text date as historical rather than current', () => {
    const undated = { ...record, historical: false, schemeTextDate: null };
    expect(namoStatus(undated, TODAY).status).toBe(NAMO_STATUS.HISTORICAL_UNCONFIRMED);
  });

  it('is not shown as current by the shared review view either', () => {
    expect(namoStatus(record, TODAY).showAsOpen).toBe(false);
  });
});

describe('subsidy versus free', () => {
  it('works out the share paid from the page figures and labels it derived', () => {
    const c = contributionBreakdown(record, TODAY);
    expect(c.available).toBe(true);
    expect(c.derived).toBe(true);
    expect(c.isFree).toBe(false);
    expect(c.isCashPayment).toBe(false);
    expect(c.studentPaysRs).toBe(1000);
    expect(c.studentShareOfMarketPricePercent).toEqual({ low: 11.1, high: 12.5 });
    expect(c.impliedConcessionRs).toEqual({ low: 7000, high: 8000 });
    expect(c.statement).toMatch(/not a free device/);
    expect(c.statement).toMatch(/not stated/);
  });

  it('rejects impossible amounts', () => {
    const bad = { ...record, amounts: { ...record.amounts, tokenRs: 9500 } };
    expect(contributionBreakdown(bad, TODAY)).toEqual({ available: false, reason: 'invalid_amounts' });
    const none = { ...record, amounts: undefined };
    expect(contributionBreakdown(none, TODAY).available).toBe(false);
  });
});

describe('self-check', () => {
  it('meets the page conditions only when all answers match, and never says eligible', () => {
    const r = selfCheck({ passed12InGujarat: 'yes', course: 'college-first-year' });
    expect(r.result).toBe('meets_page_conditions');
    expect(JSON.stringify(r)).not.toMatch(/"result":"eligible"/);
    expect(r.caveat).toMatch(/not an eligibility decision/);
  });

  it('does not meet when not first year or 12th not from Gujarat', () => {
    expect(selfCheck({ passed12InGujarat: 'yes', course: 'other-year-or-course' }).result).toBe('does_not_meet');
    expect(selfCheck({ passed12InGujarat: 'no', course: 'polytechnic-first-year' }).result).toBe('does_not_meet');
  });

  it('cannot tell when unsure', () => {
    expect(selfCheck({ passed12InGujarat: 'unsure', course: 'polytechnic-first-year' }).result).toBe('cannot_tell');
  });

  it('rejects free-text and unknown answers, so no personal data is accepted', () => {
    expect(selfCheck({ passed12InGujarat: 'yes', course: '1234-5678-9012 Aadhaar' }).valid).toBe(false);
    expect(selfCheck({ passed12InGujarat: 'maybe', course: 'college-first-year' }).valid).toBe(false);
    expect(selfCheck().valid).toBe(false);
  });
});

describe('quote check and printable output', () => {
  it('finds a quote in supplied source text and reports misses and missing sources', () => {
    const text = Object.values(record.facts).filter((f) => f.sourceUrl === KCG_SCHEME).map((f) => f.quote).join(' ');
    const res = checkQuotesAgainstText(NAMO_TABLET_RECORDS, { [KCG_SCHEME]: text });
    expect(res.filter((r) => r.reason === 'quote_not_found')).toHaveLength(0);
    expect(res.filter((r) => r.reason === 'source_text_not_supplied').length).toBeGreaterThan(0);
    const miss = checkQuotesAgainstText(NAMO_TABLET_RECORDS, { [KCG_SCHEME]: 'unrelated', 'https://kcg.gujarat.gov.in/': 'unrelated' });
    expect(miss.every((r) => !r.ok)).toBe(true);
  });

  it('prints a hand-out with sources, derived figures, not-read items and no "open" claim', () => {
    const text = printableNamoGuide(NAMO_TABLET_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/historical_unconfirmed/);
    expect(text).toMatch(/Derived:/);
    expect(text).toMatch(/Not read:/);
    expect(text).toMatch(/Offline help/);
    expect(text).not.toMatch(/Status: open/);
    for (const n of SAFETY_NOTES) expect(text).toContain(n);
  });

  it('safety notes forbid collecting Aadhaar and warn about fees', () => {
    expect(SAFETY_NOTES.join(' ')).toMatch(/never collects Aadhaar/);
    expect(SAFETY_NOTES.join(' ')).toMatch(/fee/);
  });
});
