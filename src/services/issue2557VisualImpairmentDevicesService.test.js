import { describe, it, expect } from 'vitest';
import {
  COVERAGE_GAPS, DEVICE_ITEMS, FETCH_EVIDENCE, LAST_VERIFIED, QUOTE_MAX_WORDS, SAFETY_NOTES, VISUAL_DEVICE_RECORDS, WINDOW_STATUS,
  checkQuotesAgainstText, deviceCatalog, evaluateSchemePeriod, findIntegrityProblems, itemsForClass, nextRepeatDate, printableVisualGuide,
  reviewDeviceRecord, subsidyCeiling,
} from './issue2557VisualImpairmentDevicesService.js';
import { COMPREHENSIVE_LIST_PDF } from '../data/issue2557VisualImpairmentDevicesData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const list = VISUAL_DEVICE_RECORDS[0];
const niepvd = VISUAL_DEVICE_RECORDS[1];
const words = (t) => t.trim().split(/\s+/).length;
const reverified = (r, day) => ({ ...r, lastVerifiedOn: day, facts: Object.fromEntries(Object.entries(r.facts).map(([k, f]) => [k, { ...f, lastVerifiedOn: day }])) });

describe('researched records', () => {
  it('holds two pending-review records with 17 sourced facts and a not-read list each', () => {
    expect(VISUAL_DEVICE_RECORDS).toHaveLength(2);
    expect(Object.keys(list.facts)).toHaveLength(15);
    expect(Object.keys(niepvd.facts)).toHaveLength(2);
    for (const r of VISUAL_DEVICE_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.lastVerifiedOn).toBe(LAST_VERIFIED);
      expect(r.notRead.length).toBeGreaterThan(0);
    }
  });

  it('every fact has an official https source, locator, short quote, verification date and a date or basis', () => {
    for (const r of VISUAL_DEVICE_RECORDS) {
      for (const [name, f] of Object.entries(r.facts)) {
        const label = `${r.id}.${name}`;
        expect(f.sourceUrl, label).toMatch(/^https:\/\/[^/]+\.(gov|nic)\.in\//);
        expect(f.locator.length, label).toBeGreaterThan(5);
        expect(words(f.quote), label).toBeLessThanOrEqual(QUOTE_MAX_WORDS);
        expect(f.lastVerifiedOn, label).toBe(LAST_VERIFIED);
        expect(f.publishedOn != null || Boolean(f.publishedNote), label).toBe(true);
      }
    }
  });

  it('has no integrity problems and shows every fact at the verification date', () => {
    expect(findIntegrityProblems(VISUAL_DEVICE_RECORDS, TODAY)).toEqual([]);
    for (const r of VISUAL_DEVICE_RECORDS) {
      const v = reviewDeviceRecord(r, TODAY);
      expect(v.withheld, r.id).toEqual([]);
      expect(v.facts.length).toBe(Object.keys(r.facts).length);
    }
  });

  it('every catalogue item points to a fact whose text states its price ceiling', () => {
    for (const item of DEVICE_ITEMS) {
      const f = list.facts[item.factField];
      expect(f, item.id).toBeTruthy();
      expect(f.value, item.id).toContain(`Rs ${item.maxPriceRs.toLocaleString('en-US')}`);
    }
  });

  it('records the Visual Impaired Kit with screen reading software, Class 10 and above, once in five years', () => {
    const f = list.facts.visualImpairedKit;
    expect(f.value).toMatch(/screen reading software and magnifier apps/);
    expect(f.value).toContain('Class 10 and above, once in five years');
    expect(f.value).toContain('Rs 15,000');
    expect(f.value).toMatch(/no screen reader product is specified/);
  });

  it('does not claim a screen reader for the plain student phone or laptop', () => {
    expect(list.facts.studentSmartphone.value).toMatch(/does not say that a screen reader is supplied/);
    expect(list.facts.laptop.value).toMatch(/names no screen reader/);
  });

  it('marks the refreshable Braille display as deaf-blindness only and the NIEPVD tender as not a benefit', () => {
    expect(list.facts.refreshableDisplay.value).toMatch(/deaf-blind users/);
    expect(niepvd.facts.tenderNotBenefit.value).toMatch(/not a scheme for individuals/);
  });

  it('keeps fetch evidence with 64-character digests for official hosts', () => {
    expect(FETCH_EVIDENCE).toHaveLength(4);
    for (const e of FETCH_EVIDENCE) {
      expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(e.url).toMatch(/^https:\/\/[^/]+\.(gov|nic)\.in\//);
    }
  });

  it('states the gaps, including that State schemes were not read', () => {
    expect(COVERAGE_GAPS.join(' ')).toMatch(/State scheme/);
  });
});

describe('route status never overstates', () => {
  it('the scheme period has ended, so nothing is shown as open or current', () => {
    expect(evaluateSchemePeriod(list, TODAY).state).toBe('ended');
    const v = reviewDeviceRecord(list, TODAY);
    expect(v.window.showAsOpen).toBe(false);
    expect(v.showAsCurrent).toBe(false);
    expect(reviewDeviceRecord(niepvd, TODAY).window.status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
  });
});

describe('catalogue', () => {
  it('lists the eight visual-impairment items and keeps the deaf-blind display out unless asked', () => {
    const c = deviceCatalog(list, TODAY);
    expect(c.items.map((i) => i.id)).not.toContain('refreshable-braille-display');
    expect(c.items).toHaveLength(8);
    expect(c.items.every((i) => i.priceIsCeiling)).toBe(true);
    expect(deviceCatalog(list, TODAY, {}, { includeDeafBlind: true }).items).toHaveLength(9);
  });

  it('withholds every item once verification is more than 90 days old', () => {
    const c = deviceCatalog(reverified(list, '2026-06-01'), TODAY);
    expect(c.items).toHaveLength(0);
    expect(c.withheld.length).toBe(8);
  });
});

describe('class filter', () => {
  const ids = (r) => r.items.map((i) => i.id);

  it('Class 3 sees the primary kit but not the phone or laptop', () => {
    const r = itemsForClass(list, 3, TODAY);
    expect(ids(r)).toContain('primary-kit-blind');
    expect(ids(r)).not.toContain('student-smartphone');
    expect(ids(r)).not.toContain('laptop');
    expect(r.notForThisClass.find((x) => x.id === 'laptop').reason).toMatch(/Class 10/);
  });

  it('Class 7 sees the upper primary kit only', () => {
    const r = itemsForClass(list, 7, TODAY);
    expect(ids(r)).toContain('upper-primary-kit-blind');
    expect(ids(r)).not.toContain('primary-kit-blind');
  });

  it('Class 10 sees the phone, kit and laptop, and no school kits', () => {
    const r = itemsForClass(list, 10, TODAY);
    expect(ids(r)).toEqual(expect.arrayContaining(['student-smartphone', 'visual-impaired-kit', 'laptop', 'smart-cane', 'il-braille-slate']));
    expect(ids(r)).not.toContain('upper-primary-kit-blind');
    expect(r.caveat).toMatch(/not an eligibility decision/);
  });

  it('rejects non-integer, zero and out-of-range classes', () => {
    for (const bad of [0, 13, 4.5, '10', null, undefined]) expect(itemsForClass(list, bad, TODAY).valid).toBe(false);
  });
});

describe('subsidy ceiling', () => {
  it('gives the full price for an item at or below Rs 15,000 in the lowest income band', () => {
    const r = subsidyCeiling(list, 'student-smartphone', 'upto_22500', TODAY);
    expect(r.subsidyCeilingRs).toBe(12000);
    expect(r.beneficiaryGapRs).toBe(0);
    expect(r.illustrative).toBe(true);
    expect(r.statement).toMatch(/does not say how the two rules combine/);
  });

  it('halves the price in the middle income band', () => {
    const r = subsidyCeiling(list, 'student-smartphone', 'from_22501_to_30000', TODAY);
    expect(r.subsidyCeilingRs).toBe(6000);
    expect(r.beneficiaryGapRs).toBe(6000);
  });

  it('caps a Rs 30,000 laptop at Rs 15,000 in either band', () => {
    expect(subsidyCeiling(list, 'laptop', 'upto_22500', TODAY)).toMatchObject({ subsidyCeilingRs: 15000, beneficiaryGapRs: 15000 });
    expect(subsidyCeiling(list, 'laptop', 'from_22501_to_30000', TODAY)).toMatchObject({ subsidyCeilingRs: 15000, beneficiaryGapRs: 15000 });
  });

  it('gives nothing above the Rs 30,000 income limit, and no number above the cost rule', () => {
    expect(subsidyCeiling(list, 'laptop', 'above_30000', TODAY).subsidyCeilingRs).toBe(0);
    expect(subsidyCeiling(list, 'refreshable-braille-display', 'upto_22500', TODAY)).toMatchObject({ subsidyCeilingRs: 15000 });
  });

  it('rejects unknown items and bands, and unverified facts', () => {
    expect(subsidyCeiling(list, 'toString', 'upto_22500', TODAY).valid).toBe(false);
    expect(subsidyCeiling(list, 'laptop', 'rich', TODAY).valid).toBe(false);
    expect(subsidyCeiling(reverified(list, '2026-06-01'), 'laptop', 'upto_22500', TODAY).error).toBe('source_facts_not_verified');
  });
});

describe('repeat gap', () => {
  it('adds five years for the phone and ten for the laptop', () => {
    expect(nextRepeatDate('student-smartphone', '2022-01-15', TODAY)).toMatchObject({ printedGapEndsOn: '2027-01-15', gapPassed: false });
    expect(nextRepeatDate('laptop', '2015-03-01', TODAY)).toMatchObject({ printedGapEndsOn: '2025-03-01', gapPassed: true });
  });

  it('clamps 29 February to the end of February in a non-leap year', () => {
    expect(nextRepeatDate('student-smartphone', '2020-02-29', TODAY).printedGapEndsOn).toBe('2025-02-28');
  });

  it('refuses items with no printed gap, bad dates and future dates', () => {
    expect(nextRepeatDate('smart-cane', '2024-01-01', TODAY).error).toBe('no_printed_repeat_gap');
    expect(nextRepeatDate('laptop', '2024-13-01', TODAY).error).toBe('invalid_date');
    expect(nextRepeatDate('laptop', '2027-01-01', TODAY).error).toBe('date_in_future');
    expect(nextRepeatDate('nope', '2024-01-01', TODAY).error).toBe('unknown_item');
  });
});

describe('quote check and printable output', () => {
  it('finds quotes in supplied text and reports misses and missing sources', () => {
    const text = Object.values(list.facts).filter((f) => f.sourceUrl === COMPREHENSIVE_LIST_PDF).map((f) => f.quote).join(' ');
    const res = checkQuotesAgainstText([list], { [COMPREHENSIVE_LIST_PDF]: text });
    expect(res.filter((r) => r.reason === 'quote_not_found')).toHaveLength(0);
    expect(res.filter((r) => r.reason === 'source_text_not_supplied').length).toBeGreaterThan(0);
    expect(checkQuotesAgainstText([list], { [COMPREHENSIVE_LIST_PDF]: 'other' }).some((r) => r.reason === 'quote_not_found')).toBe(true);
  });

  it('prints a hand-out with the ended-period warning, not-read items and safety notes', () => {
    const text = printableVisualGuide(VISUAL_DEVICE_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/ended on 2026-03-31/);
    expect(text).toMatch(/Not read:/);
    expect(text).toMatch(/Offline help/);
    for (const n of SAFETY_NOTES) expect(text).toContain(n);
    expect(text).not.toMatch(/Route status: open/);
  });
});
