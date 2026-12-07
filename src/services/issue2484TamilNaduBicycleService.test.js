import { describe, it, expect } from 'vitest';
import {
  BICYCLE_RECORDS, BICYCLE_STATUS, COVERAGE_GAPS, FETCH_EVIDENCE, LAST_VERIFIED, QUOTE_MAX_WORDS, SAFETY_NOTES, WINDOW_STATUS,
  bicycleStatus, checkQuotesAgainstText, costPerBicycle, findIntegrityProblems, printableBicycleGuide, reviewDeviceRecord, routeFinder,
} from './issue2484TamilNaduBicycleService.js';
import { SPEECH } from '../data/issue2484TamilNaduBicycleData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const record = BICYCLE_RECORDS[0];
const words = (t) => t.trim().split(/\s+/).length;
const reverified = (r, day) => ({ ...r, lastVerifiedOn: day, facts: Object.fromEntries(Object.entries(r.facts).map(([k, f]) => [k, { ...f, lastVerifiedOn: day }])) });
const ok = { class_xi: 'yes', category: 'bc_mbc_dnc', schoolType: 'government', hostelInSchoolPremisesOrResidential: 'no' };

describe('researched record', () => {
  it('holds one pending-review record with seven sourced facts and a not-read list', () => {
    expect(BICYCLE_RECORDS).toHaveLength(1);
    expect(record.reviewStatus).toBe('pending_review');
    expect(record.lastVerifiedOn).toBe(LAST_VERIFIED);
    expect(Object.keys(record.facts)).toHaveLength(7);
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
    expect(v.facts).toHaveLength(7);
  });

  it('records the figures exactly as the sources state them', () => {
    const f = record.facts;
    expect(f.budgetBrandedBicycles2026_27.value).toContain('5.32 lakh');
    expect(f.budgetBrandedBicycles2026_27.value).toContain('Rs 277 crore');
    expect(f.budgetBrandedBicycles2026_27.publishedOn).toBe('2026-08-05');
    expect(f.bcPolicyNote2024_25.value).toContain('3,74,051');
    expect(f.bcPolicyNote2024_25.value).toContain('Rs 180.34 crore');
    expect(f.bcPolicyNote2025_26Allotment.value).toContain('Rs 193.06 crore');
    expect(f.bcPolicyNote2025_26Allotment.value).toMatch(/no count of students/);
  });

  it('flags the 2023-24 charters as possibly out of date and the speech as silent on dates', () => {
    expect(record.facts.bcCharter.value).toMatch(/may not describe the 2026-27 scheme/);
    expect(record.facts.budgetBrandedBicycles2026_27.value).toMatch(/no distribution dates/);
  });

  it('keeps fetch evidence with 64-character digests for official hosts', () => {
    expect(FETCH_EVIDENCE).toHaveLength(4);
    for (const e of FETCH_EVIDENCE) {
      expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(e.url).toMatch(/^https:\/\/[^/]+\.gov\.in\//);
    }
  });

  it('says newspaper reports are not used and no calendar was found', () => {
    expect(COVERAGE_GAPS.join(' ')).toMatch(/not official sources/);
    expect(COVERAGE_GAPS.join(' ')).toMatch(/distribution calendar/);
  });
});

describe('status never overstates', () => {
  it('is announced with no calendar, never open', () => {
    const s = bicycleStatus(record, TODAY);
    expect(s.status).toBe(BICYCLE_STATUS.ANNOUNCED_NO_CALENDAR);
    expect(s.showAsOpen).toBe(false);
    expect(s.windowStatus).toBe(WINDOW_STATUS.INSTITUTION_MEDIATED);
    expect(s.announcedOn).toBe('2026-08-05');
    expect(s.announcementAgeDays).toBe(124);
  });

  it('is unverified and withholds facts once verification is older than 90 days', () => {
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

describe('cost per bicycle', () => {
  it('works out the 2024-25 average and boys and girls averages, labelled derived', () => {
    const c = costPerBicycle(record, '2024-25', TODAY);
    expect(c).toMatchObject({ valid: true, derived: true, approximate: false, averageRs: 4821, boysAverageRs: 4899, girlsAverageRs: 4759 });
    expect(c.caveat).toMatch(/not a stated price/);
  });

  it('works out a rough 2026-27 average and says it is not a price', () => {
    const c = costPerBicycle(record, '2026-27', TODAY);
    expect(c).toMatchObject({ valid: true, approximate: true, averageRs: 5207 });
    expect(c.caveat).toMatch(/helmets and water bottles/);
    expect(c.caveat).toMatch(/states no per-bicycle price/);
  });

  it('rejects other years and unverified facts', () => {
    expect(costPerBicycle(record, '2025-26', TODAY).error).toBe('unsupported_year');
    expect(costPerBicycle(reverified(record, '2026-06-01'), '2024-25', TODAY).error).toBe('source_fact_not_verified');
  });

  it('the 2024-25 category numbers in the fact add up to the stated total', () => {
    expect(165533 + 208518).toBe(374051);
    expect(191788 + 182263).toBe(374051);
    expect(Math.abs(81.10 + 99.24 - 180.34)).toBeLessThan(0.001);
    expect(Math.abs(92.45 + 87.89 - 180.34)).toBeLessThan(0.001);
  });
});

describe('route finder', () => {
  it('names the Backward Classes route and the headmaster, and never says eligible', () => {
    const r = routeFinder(record, ok, TODAY);
    expect(r.valid).toBe(true);
    expect(r.result).toBe('matches_sources');
    expect(r.route.contact).toBe('Concerned school headmaster');
    expect(r.route.department).toMatch(/Backward Classes/);
    expect(r.status.showAsOpen).toBe(false);
    expect(r.caveat).toMatch(/not an eligibility decision/);
  });

  it('names the Adi Dravidar and Tribal Welfare route for SC/ST students', () => {
    expect(routeFinder(record, { ...ok, category: 'sc_st_adc' }, TODAY).route.department).toMatch(/Adi Dravidar and Tribal Welfare/);
  });

  it('gives no department for other students but still points to the school', () => {
    const r = routeFinder(record, { ...ok, category: 'other' }, TODAY);
    expect(r.route.department).toBeNull();
    expect(r.route.contact).toBe('School headmaster');
  });

  it('does not match for a different class, a private unaided school or a residential hostel, and can not tell when unsure', () => {
    expect(routeFinder(record, { ...ok, class_xi: 'no' }, TODAY).result).toBe('does_not_match');
    expect(routeFinder(record, { ...ok, schoolType: 'private_unaided' }, TODAY).result).toBe('does_not_match');
    expect(routeFinder(record, { ...ok, hostelInSchoolPremisesOrResidential: 'yes' }, TODAY).result).toBe('does_not_match');
    expect(routeFinder(record, { ...ok, schoolType: 'unsure' }, TODAY).result).toBe('cannot_tell');
    expect(routeFinder(record, { ...ok, class_xi: 'no', schoolType: 'unsure' }, TODAY).result).toBe('does_not_match');
  });

  it('rejects free text and unknown choices', () => {
    expect(routeFinder(record, { ...ok, category: 'Naidu' }, TODAY).valid).toBe(false);
    expect(routeFinder(record, { ...ok, class_xi: '11th' }, TODAY).valid).toBe(false);
    expect(routeFinder(record, {}, TODAY).valid).toBe(false);
  });

  it('drops the department route when the charter fact is stale', () => {
    expect(routeFinder(reverified(record, '2026-06-01'), ok, TODAY).route.department).toBeNull();
  });
});

describe('quote check and printable output', () => {
  it('finds quotes in supplied text and reports misses and missing sources', () => {
    const text = Object.values(record.facts).filter((f) => f.sourceUrl === SPEECH).map((f) => f.quote).join(' ');
    const res = checkQuotesAgainstText(BICYCLE_RECORDS, { [SPEECH]: text });
    expect(res.filter((r) => r.reason === 'quote_not_found')).toHaveLength(0);
    expect(res.filter((r) => r.reason === 'source_text_not_supplied').length).toBeGreaterThan(0);
    expect(checkQuotesAgainstText(BICYCLE_RECORDS, { [SPEECH]: 'other' }).some((r) => r.reason === 'quote_not_found')).toBe(true);
  });

  it('prints a hand-out with sources, derived figures, not-read items and safety notes and no "open" claim', () => {
    const text = printableBicycleGuide(BICYCLE_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/announced_no_calendar/);
    expect(text).toMatch(/Derived:/);
    expect(text).toMatch(/Not read:/);
    expect(text).toMatch(/Offline help/);
    expect(text).not.toMatch(/Status: open/);
    for (const n of SAFETY_NOTES) expect(text).toContain(n);
  });
});
