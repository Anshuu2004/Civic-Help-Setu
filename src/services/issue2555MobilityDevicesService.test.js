import { describe, it, expect } from 'vitest';
import {
  COVERAGE_GAPS, FETCH_EVIDENCE, LAST_VERIFIED, MOBILITY_RECORDS, QUOTE_MAX_WORDS, SAFETY_NOTES, WINDOW_STATUS,
  checkQuotesAgainstText, evaluateSchemePeriod, findIntegrityProblems, motorisedPriceGap, motorisedScreen, nextMotorisedDate,
  printableMobilityGuide, reviewDeviceRecord, tamilNaduDevicesForNeed,
} from './issue2555MobilityDevicesService.js';
import { REVISED_SCHEME_PDF } from '../data/issue2555MobilityDevicesData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const adip = MOBILITY_RECORDS[0];
const tn = MOBILITY_RECORDS[1];
const words = (t) => t.trim().split(/\s+/).length;
const reverified = (r, day) => ({ ...r, lastVerifiedOn: day, facts: Object.fromEntries(Object.entries(r.facts).map(([k, f]) => [k, { ...f, lastVerifiedOn: day }])) });
const ok = { disability: 'from_80', age: 'from_16', student9to12: 'no', cognitiveImpairment: 'no', motorisedInLastFiveYears: 'no' };

describe('researched records', () => {
  it('holds two pending-review records with 19 sourced facts and a not-read list each', () => {
    expect(MOBILITY_RECORDS).toHaveLength(2);
    expect(Object.keys(adip.facts)).toHaveLength(12);
    expect(Object.keys(tn.facts)).toHaveLength(7);
    for (const r of MOBILITY_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.lastVerifiedOn).toBe(LAST_VERIFIED);
      expect(r.notRead.length).toBeGreaterThan(0);
    }
  });

  it('every fact has an official https source, locator, short quote, verification date and a date or basis', () => {
    for (const r of MOBILITY_RECORDS) {
      for (const [name, f] of Object.entries(r.facts)) {
        const label = `${r.id}.${name}`;
        expect(f.sourceUrl, label).toMatch(/^https:\/\/[^/]+\.gov\.in\//);
        expect(f.locator.length, label).toBeGreaterThan(5);
        expect(words(f.quote), label).toBeLessThanOrEqual(QUOTE_MAX_WORDS);
        expect(f.lastVerifiedOn, label).toBe(LAST_VERIFIED);
        expect(f.publishedOn != null || Boolean(f.publishedNote), label).toBe(true);
      }
    }
  });

  it('has no integrity problems and shows every fact at the verification date', () => {
    expect(findIntegrityProblems(MOBILITY_RECORDS, TODAY)).toEqual([]);
    for (const r of MOBILITY_RECORDS) {
      const v = reviewDeviceRecord(r, TODAY);
      expect(v.withheld, r.id).toEqual([]);
      expect(v.facts.length).toBe(Object.keys(r.facts).length);
    }
  });

  it('records the motorised rules and prices as the sources state them', () => {
    expect(adip.facts.motorisedCriteria.value).toContain('Rs 50,000');
    expect(adip.facts.motorisedCriteria.value).toContain('80% or more');
    expect(adip.facts.motorisedTricycleLiIon.value).toContain('Rs 63,000');
    expect(adip.facts.motorisedTricycleBox.value).toContain('Rs 45,000');
    expect(adip.facts.handTricycle.value).toContain('Rs 10,000');
    expect(adip.facts.singleHandTricycle.value).toContain('Rs 8,000');
    expect(adip.facts.alimcoOnly.value).toMatch(/ALIMCO\/NIs\/CRCs only/);
  });

  it('states no price or income limit for the Tamil Nadu devices because the pages give none', () => {
    const all = JSON.stringify(tn.facts);
    expect(all).not.toMatch(/Rs\.? ?\d/);
    expect(tn.facts.batteryWheelchair.value).toMatch(/No age, percentage or income condition/);
    expect(tn.notRead.join(' ')).toMatch(/income limit/);
  });

  it('keeps fetch evidence with 64-character digests for official hosts', () => {
    expect(FETCH_EVIDENCE).toHaveLength(4);
    for (const e of FETCH_EVIDENCE) {
      expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(e.url).toMatch(/^https:\/\/[^/]+\.gov\.in\//);
    }
  });

  it('states the gaps, including the unread Kerala page', () => {
    expect(COVERAGE_GAPS.join(' ')).toMatch(/Kerala/);
  });
});

describe('route status never overstates', () => {
  it('the ADIP record is stale: its period ended and it is never shown as open', () => {
    expect(evaluateSchemePeriod(adip, TODAY).state).toBe('ended');
    const v = reviewDeviceRecord(adip, TODAY);
    expect(v.window.showAsOpen).toBe(false);
    expect(v.showAsCurrent).toBe(false);
  });

  it('the Tamil Nadu route is office-mediated, never open, and goes stale after 90 days', () => {
    const v = reviewDeviceRecord(tn, TODAY);
    expect(v.window.status).toBe(WINDOW_STATUS.INSTITUTION_MEDIATED);
    expect(v.window.showAsOpen).toBe(false);
    expect(reviewDeviceRecord(reverified(tn, '2026-06-01'), TODAY).window.status).toBe(WINDOW_STATUS.STALE);
  });
});

describe('motorised screen', () => {
  it('meets the text conditions when every clause is met, and never says eligible', () => {
    const r = motorisedScreen(adip, ok, TODAY);
    expect(r.valid).toBe(true);
    expect(r.result).toBe('meets_text_conditions');
    expect(r.reasons).toHaveLength(4);
    expect(r.schemePeriod.state).toBe('ended');
    expect(r.caveat).toMatch(/not an eligibility decision/);
  });

  it('fails at 40 to 79 percent unless a school student in Class IX to XII aged 16 or more', () => {
    expect(motorisedScreen(adip, { ...ok, disability: 'from_40_to_79' }, TODAY).result).toBe('does_not_meet');
    expect(motorisedScreen(adip, { ...ok, disability: 'from_40_to_79', student9to12: 'yes' }, TODAY).result).toBe('meets_text_conditions');
    expect(motorisedScreen(adip, { ...ok, disability: 'from_40_to_79', student9to12: 'yes', age: 'under_16' }, TODAY).result).toBe('does_not_meet');
    expect(motorisedScreen(adip, { ...ok, disability: 'from_40_to_79', student9to12: 'unsure' }, TODAY).result).toBe('cannot_tell');
  });

  it('fails below 40 percent, under 16, with cognitive impairment, or with a device in the last five years', () => {
    expect(motorisedScreen(adip, { ...ok, disability: 'below_40' }, TODAY).result).toBe('does_not_meet');
    expect(motorisedScreen(adip, { ...ok, age: 'under_16' }, TODAY).result).toBe('does_not_meet');
    expect(motorisedScreen(adip, { ...ok, cognitiveImpairment: 'yes' }, TODAY).result).toBe('does_not_meet');
    expect(motorisedScreen(adip, { ...ok, motorisedInLastFiveYears: 'yes' }, TODAY).result).toBe('does_not_meet');
  });

  it('cannot tell when an answer is unsure and nothing fails', () => {
    expect(motorisedScreen(adip, { ...ok, cognitiveImpairment: 'unsure' }, TODAY).result).toBe('cannot_tell');
  });

  it('a failing clause beats an unsure one', () => {
    expect(motorisedScreen(adip, { ...ok, age: 'under_16', cognitiveImpairment: 'unsure' }, TODAY).result).toBe('does_not_meet');
  });

  it('rejects free text, missing answers and unverified facts', () => {
    expect(motorisedScreen(adip, { ...ok, disability: '85' }, TODAY).error).toBe('invalid_answers');
    expect(motorisedScreen(adip, { ...ok, student9to12: 'UDID 1234' }, TODAY).valid).toBe(false);
    expect(motorisedScreen(adip, {}, TODAY).valid).toBe(false);
    expect(motorisedScreen(reverified(adip, '2026-06-01'), ok, TODAY).error).toBe('source_facts_not_verified');
  });
});

describe('price gap', () => {
  it('shows a gap for the Li-ion tricycle under both readings of the income rule', () => {
    const r = motorisedPriceGap(adip, 'motorised-tricycle-li-ion', TODAY);
    expect(r).toMatchObject({ maxPriceRs: 63000, subsidyLimitRs: 50000, ceilingIfFullCostRs: 50000, gapIfFullCostRs: 13000, ceilingIfIncomeHalfRuleAppliesRs: 31500, gapIfIncomeHalfRuleAppliesRs: 31500 });
    expect(r.statement).toMatch(/does not say whether/);
  });

  it('shows no gap at full cost for the Rs 45,000 tricycle', () => {
    const r = motorisedPriceGap(adip, 'motorised-tricycle-box', TODAY);
    expect(r.gapIfFullCostRs).toBe(0);
    expect(r.ceilingIfIncomeHalfRuleAppliesRs).toBe(22500);
  });

  it('rejects unknown items and unverified facts', () => {
    expect(motorisedPriceGap(adip, 'toString', TODAY).error).toBe('unknown_item');
    expect(motorisedPriceGap(reverified(adip, '2026-06-01'), 'motorised-tricycle-box', TODAY).error).toBe('source_facts_not_verified');
  });
});

describe('five-year gap', () => {
  it('adds five years and clamps a leap day', () => {
    expect(nextMotorisedDate('2023-05-10', TODAY)).toMatchObject({ printedGapEndsOn: '2028-05-10', gapPassed: false });
    expect(nextMotorisedDate('2020-02-29', TODAY).printedGapEndsOn).toBe('2025-02-28');
    expect(nextMotorisedDate('2021-12-08', TODAY).gapPassed).toBe(false);
    expect(nextMotorisedDate('2021-12-07', TODAY).gapPassed).toBe(true);
    expect(nextMotorisedDate('2021-12-06', TODAY).gapPassed).toBe(true);
  });

  it('rejects bad and future dates', () => {
    expect(nextMotorisedDate('2024-02-30', TODAY).error).toBe('invalid_date');
    expect(nextMotorisedDate('2027-01-01', TODAY).error).toBe('date_in_future');
  });
});

describe('Tamil Nadu need match', () => {
  it('matches both-legs-affected with a tricycle and a foldable wheelchair', () => {
    const r = tamilNaduDevicesForNeed(tn, 'both_legs_affected_over_12', TODAY);
    expect(r.devices.map((d) => d.field)).toEqual(['tricycle', 'foldableWheelchair']);
    expect(r.applyAt).toMatch(/District Differently Abled Welfare Officer/);
    expect(r.caveat).toMatch(/April 2024/);
  });

  it('matches muscular dystrophy with the battery operated wheelchair only', () => {
    expect(tamilNaduDevicesForNeed(tn, 'muscular_dystrophy_or_tetraplegia', TODAY).devices.map((d) => d.field)).toEqual(['batteryWheelchair']);
  });

  it('drops devices and the office pointer when the facts are stale', () => {
    const r = tamilNaduDevicesForNeed(reverified(tn, '2026-06-01'), 'cerebral_palsy_over_12', TODAY);
    expect(r.devices).toEqual([]);
    expect(r.unverified).toEqual(['cerebralPalsyWheelchair']);
    expect(r.applyAt).toBeNull();
  });

  it('rejects unknown needs', () => {
    expect(tamilNaduDevicesForNeed(tn, 'toString', TODAY).valid).toBe(false);
  });
});

describe('quote check and printable output', () => {
  it('finds quotes in supplied text and reports misses and missing sources', () => {
    const text = Object.values(adip.facts).filter((f) => f.sourceUrl === REVISED_SCHEME_PDF).map((f) => f.quote).join(' ');
    const res = checkQuotesAgainstText([adip], { [REVISED_SCHEME_PDF]: text });
    expect(res.filter((r) => r.reason === 'quote_not_found')).toHaveLength(0);
    expect(res.filter((r) => r.reason === 'source_text_not_supplied').length).toBeGreaterThan(0);
    expect(checkQuotesAgainstText([adip], { [REVISED_SCHEME_PDF]: 'other' }).some((r) => r.reason === 'quote_not_found')).toBe(true);
  });

  it('prints a hand-out with the ended-period warning, not-read items and safety notes', () => {
    const text = printableMobilityGuide(MOBILITY_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/ended on 2026-03-31/);
    expect(text).toMatch(/Not read:/);
    expect(text).toMatch(/Offline help/);
    for (const n of SAFETY_NOTES) expect(text).toContain(n);
    expect(text).not.toMatch(/Route status: open/);
  });
});
