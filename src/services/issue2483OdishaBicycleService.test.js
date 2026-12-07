import { describe, it, expect } from 'vitest';
import {
  AUDIT_FIGURES, BICYCLE_RECORDS, BICYCLE_STATUS, COVERAGE_GAPS, FETCH_EVIDENCE, LAST_VERIFIED, QUOTE_MAX_WORDS, SAFETY_NOTES, WINDOW_STATUS,
  auditShares, bicycleStatus, checkQuotesAgainstText, findIntegrityProblems, printableBicycleGuide, readinessCheck, reviewDeviceRecord,
} from './issue2483OdishaBicycleService.js';
import { CAG_CHAPTER_8 } from '../data/issue2483OdishaBicycleData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const record = BICYCLE_RECORDS[0];
const words = (t) => t.trim().split(/\s+/).length;
const reverified = (r, day) => ({ ...r, lastVerifiedOn: day, facts: Object.fromEntries(Object.entries(r.facts).map(([k, f]) => [k, { ...f, lastVerifiedOn: day }])) });
const clear = { class_ix: 'yes', schoolType: 'government', bankAccount: 'active_in_my_name', particularsGivenToSchool: 'yes', admittedLate: 'no', willKeepPurchaseBill: 'yes' };

describe('researched record', () => {
  it('holds one pending-review record with twelve sourced facts and a not-read list', () => {
    expect(BICYCLE_RECORDS).toHaveLength(1);
    expect(record.reviewStatus).toBe('pending_review');
    expect(record.lastVerifiedOn).toBe(LAST_VERIFIED);
    expect(Object.keys(record.facts)).toHaveLength(12);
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

  it('has no integrity problems and shows every fact at the verification date', () => {
    expect(findIntegrityProblems(BICYCLE_RECORDS, TODAY)).toEqual([]);
    const v = reviewDeviceRecord(record, TODAY);
    expect(v.withheld).toEqual([]);
    expect(v.facts).toHaveLength(12);
  });

  it('records the incentive as money for a bicycle, for Class IX, exactly as the audit states', () => {
    const f = record.facts;
    expect(f.entitlementTable.value).toContain('Rs 2,600');
    expect(f.entitlementTable.value).toContain('Class IX');
    expect(f.incentiveForm.value).toMatch(/not a bicycle handed over/);
    expect(f.schemeHistory.value).toContain('From 2016-17');
    expect(f.departmentReply.value).toContain('5,41,779');
    expect(f.coverage2018_23.value).toContain('1.73 lakh (six per cent)');
  });

  it('does not use the undated, unreadable Department listing for any rule', () => {
    expect(record.facts.departmentListing.value).toMatch(/neither is used for any rule/);
    expect(record.notRead.join(' ')).toMatch(/Odia-font scan/);
  });

  it('keeps fetch evidence with 64-character digests for official hosts', () => {
    expect(FETCH_EVIDENCE).toHaveLength(2);
    for (const e of FETCH_EVIDENCE) {
      expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(e.url).toMatch(/^https:\/\/[^/]+\.gov\.in\//);
    }
  });

  it('says no form exists in the sources and that unofficial sites were not used', () => {
    const t = COVERAGE_GAPS.join(' ');
    expect(t).toMatch(/No application form/);
    expect(t).toMatch(/not official/);
    expect(record.application.applyUrl).toBeNull();
  });
});

describe('status never overstates', () => {
  it('is an audit-period record with the current year unconfirmed, never open', () => {
    const s = bicycleStatus(record, TODAY);
    expect(s.status).toBe(BICYCLE_STATUS.AUDIT_PERIOD_CURRENT_UNCONFIRMED);
    expect(s.showAsOpen).toBe(false);
    expect(s.windowStatus).toBe(WINDOW_STATUS.INSTITUTION_MEDIATED);
    expect(s.message).toContain('2018-19 to 2022-23');
    expect(s.message).toMatch(/not stated whether the scheme runs this year/);
  });

  it('is unverified and withholds facts when verification is more than 90 days old', () => {
    const stale = reverified(record, '2026-06-01');
    expect(bicycleStatus(stale, TODAY).status).toBe(BICYCLE_STATUS.UNVERIFIED);
    expect(reviewDeviceRecord(stale, TODAY).facts).toHaveLength(0);
  });

  it('stays not-open even if a record claims dates without a dated official notice', () => {
    const claimed = { ...record, reviewStatus: 'approved', application: { ...record.application, mode: 'window', opensOn: '2026-12-01', closesOn: '2026-12-31' } };
    expect(bicycleStatus(claimed, TODAY).showAsOpen).toBe(false);
    expect(findIntegrityProblems([claimed], TODAY).map((p) => p.code)).toContain('dates_without_dated_notice');
  });
});

describe('audit shares', () => {
  it('works shares from the counts and they agree with the percentages the audit prints', () => {
    const { shares, derived, caveat } = auditShares(record, TODAY);
    expect(derived).toBe(true);
    expect(caveat).toMatch(/not the current rate/);
    expect(shares.state.deprivedPercent).toBe(6);
    expect(shares.state.deprivedPercent).toBe(shares.state.printedPercentDeprived);
    expect(Math.round(shares.sixDistricts.deprivedPercent)).toBe(shares.sixDistricts.printedPercentDeprived);
    expect(Math.round(shares.sampledSchools.deprivedPercent)).toBe(shares.sampledSchools.printedPercentDeprived);
    expect(shares.state.paidPercent + shares.state.deprivedPercent).toBeCloseTo(100, 0);
  });

  it('works the feedback shares and notes that the audit counts overlap', () => {
    const { shares } = auditShares(record, TODAY);
    expect(shares.feedback.notPurchasedPercent).toBe(62.4);
    expect(shares.feedback.insufficientPercent).toBe(33.1);
    expect(shares.feedback.note).toMatch(/overlap/);
  });

  it('the audit figures are internally consistent', () => {
    const s = AUDIT_FIGURES.state;
    expect(s.paidLakh + s.deprivedLakh).toBeCloseTo(s.eligibleLakh, 2);
    const d = AUDIT_FIGURES.sixDistricts;
    expect(d.paidLakh + d.deprivedLakh).toBeCloseTo(d.eligibleLakh, 2);
    const k = AUDIT_FIGURES.sampledSchools;
    expect(k.paid + k.deprived).toBe(k.eligible);
  });

  it('is unavailable when facts are stale', () => {
    expect(auditShares(reverified(record, '2026-06-01'), TODAY).available).toBe(false);
  });
});

describe('readiness check', () => {
  it('has nothing to flag when every answer is favourable, and does not promise payment', () => {
    const r = readinessCheck(record, clear, TODAY);
    expect(r.valid).toBe(true);
    expect(r.allClear).toBe(true);
    expect(r.caveat).toMatch(/does not say you are eligible or will be paid/);
    expect(r.status.showAsOpen).toBe(false);
  });

  it('flags the bank account, particulars, late admission and purchase bill points with their sources', () => {
    const r = readinessCheck(record, { ...clear, bankAccount: 'dormant_or_not_sure', particularsGivenToSchool: 'no', admittedLate: 'yes', willKeepPurchaseBill: 'unsure' }, TODAY);
    expect(r.pointsToCheck.map((p) => p.id)).toEqual(['bank_account', 'particulars', 'late_admission', 'purchase_bill']);
    expect(r.pointsToCheck.map((p) => p.field)).toEqual(['coverage2018_23', 'recommendationGaps', 'recommendationGaps', 'purchaseBills']);
    expect(r.allClear).toBe(false);
  });

  it('flags a different class or school type against what the audit describes', () => {
    const r = readinessCheck(record, { ...clear, class_ix: 'no', schoolType: 'other' }, TODAY);
    expect(r.pointsToCheck.map((p) => p.id)).toEqual(['class', 'school']);
  });

  it('rejects free text, account numbers and missing answers', () => {
    expect(readinessCheck(record, { ...clear, bankAccount: '1234567890123' }, TODAY).valid).toBe(false);
    expect(readinessCheck(record, { ...clear, schoolType: 'DAV School' }, TODAY).valid).toBe(false);
    expect(readinessCheck(record, {}, TODAY).valid).toBe(false);
  });

  it('drops points whose source fact is stale', () => {
    const stale = reverified(record, '2026-06-01');
    expect(readinessCheck(stale, { ...clear, bankAccount: 'none' }, TODAY).pointsToCheck).toEqual([]);
  });
});

describe('quote check and printable output', () => {
  it('finds quotes in supplied text and reports misses and missing sources', () => {
    const text = Object.values(record.facts).filter((f) => f.sourceUrl === CAG_CHAPTER_8).map((f) => f.quote).join(' ');
    const res = checkQuotesAgainstText(BICYCLE_RECORDS, { [CAG_CHAPTER_8]: text });
    expect(res.filter((r) => r.reason === 'quote_not_found')).toHaveLength(0);
    expect(res.filter((r) => r.reason === 'source_text_not_supplied')).toHaveLength(1);
    expect(checkQuotesAgainstText(BICYCLE_RECORDS, { [CAG_CHAPTER_8]: 'other' }).some((r) => r.reason === 'quote_not_found')).toBe(true);
  });

  it('prints a hand-out with sources, not-read items and safety notes and no "open" claim', () => {
    const text = printableBicycleGuide(BICYCLE_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/audit_period_current_year_unconfirmed/);
    expect(text).toMatch(/Not read:/);
    expect(text).toMatch(/Offline help/);
    expect(text).not.toMatch(/Status: open/);
    for (const n of SAFETY_NOTES) expect(text).toContain(n);
  });
});
