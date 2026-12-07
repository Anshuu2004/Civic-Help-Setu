import { describe, it, expect } from 'vitest';
import {
  ADIP_PROCESS_RECORDS, COVERAGE_GAPS, FETCH_EVIDENCE, LAST_VERIFIED, QUOTE_MAX_WORDS, SAFETY_NOTES, WINDOW_STATUS,
  addMonths, campSignsCheck, checkQuotesAgainstText, evaluateSchemePeriod, findIntegrityProblems, printableAdipGuide, reviewDeviceRecord,
  routeOptions, sixMonthTarget, travelAndBoardingCeiling,
} from './issue2486AdipProcessService.js';
import { REVISED_SCHEME_PDF } from '../data/issue2486AdipProcessData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => ADIP_PROCESS_RECORDS.find((r) => r.id === id);
const main = byId('adip-2024-revised-scheme-process');
const agencies = byId('adip-implementing-agencies-2024-25');
const words = (t) => t.trim().split(/\s+/).length;
const reverified = (r, day) => ({ ...r, lastVerifiedOn: day, facts: Object.fromEntries(Object.entries(r.facts).map(([k, f]) => [k, { ...f, lastVerifiedOn: day }])) });

describe('researched records', () => {
  it('holds two pending-review records with 21 sourced facts and a not-read list each', () => {
    expect(ADIP_PROCESS_RECORDS).toHaveLength(2);
    expect(Object.keys(main.facts)).toHaveLength(19);
    expect(Object.keys(agencies.facts)).toHaveLength(2);
    for (const r of ADIP_PROCESS_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.lastVerifiedOn).toBe(LAST_VERIFIED);
      expect(r.notRead.length).toBeGreaterThan(0);
    }
  });

  it('every fact has an official https source, locator, short quote, verification date and a date or basis', () => {
    for (const r of ADIP_PROCESS_RECORDS) {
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
    expect(findIntegrityProblems(ADIP_PROCESS_RECORDS, TODAY)).toEqual([]);
    for (const r of ADIP_PROCESS_RECORDS) {
      const v = reviewDeviceRecord(r, TODAY);
      expect(v.withheld, r.id).toEqual([]);
      expect(v.facts.length).toBe(Object.keys(r.facts).length);
    }
  });

  it('records the 26 September 2024 text as the later revision and its stated period end', () => {
    expect(main.publishedOn).toBe('2024-09-26');
    expect(main.facts.currentRevision.value).toMatch(/later one/);
    expect(main.facts.schemePeriod.value).toContain('31.03.2026');
    expect(main.facts.schemePeriod.value).toMatch(/not confirmed/);
  });

  it('records the payments and limits exactly as the text states them', () => {
    expect(main.facts.travelCost.value).toContain('Rs 250');
    expect(main.facts.boardingLodging.value).toContain('Rs 100 per day');
    expect(main.facts.boardingLodging.value).toContain('Rs 22,500');
    expect(main.facts.surgeryNorms.value).toContain('Rs 1,500');
    expect(main.facts.surgeryNorms.value).toContain('Rs 15,000');
    expect(main.facts.womenShare.value).toContain('25%');
    expect(main.facts.grievanceHelpline.value).toContain('1800 180 5129');
  });

  it('lists nine agency types and does not invent fund amounts for the 2024-25 list', () => {
    expect(main.facts.implementingAgencies.items).toHaveLength(9);
    expect(agencies.facts.listTitle.value).toMatch(/no amount is recorded/);
    expect(JSON.stringify(agencies.facts)).not.toMatch(/\d{3,}\.\d{2}/);
  });

  it('keeps fetch evidence with 64-character digests for official hosts', () => {
    expect(FETCH_EVIDENCE.length).toBeGreaterThanOrEqual(5);
    for (const e of FETCH_EVIDENCE) {
      expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(e.url).toMatch(/^https:\/\/[^/]+\.gov\.in\//);
    }
  });

  it('states the gaps: no 2026-31 continuation, no camp dates', () => {
    const t = COVERAGE_GAPS.join(' ');
    expect(t).toMatch(/after 31 March 2026/);
    expect(t).toMatch(/camp dates/);
  });
});

describe('route status never overstates', () => {
  it('the scheme period has ended, so the route is stale and never current', () => {
    expect(evaluateSchemePeriod(main, TODAY).state).toBe('ended');
    const v = reviewDeviceRecord(main, TODAY);
    expect(v.window.showAsOpen).toBe(false);
    expect(v.showAsCurrent).toBe(false);
  });

  it('before the period end the same record is within period but still not shown as open (pending review)', () => {
    const early = at('2026-03-01');
    expect(evaluateSchemePeriod(main, early).state).toBe('within_period');
    const v = reviewDeviceRecord(reverified(main, '2026-03-01'), early);
    expect(v.window.showAsOpen).toBe(false);
    expect(v.window.status).toBe(WINDOW_STATUS.UNVERIFIED);
  });

  it('the grantee list is not an application route', () => {
    expect(reviewDeviceRecord(agencies, TODAY).window.status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
    expect(reviewDeviceRecord(agencies, TODAY).showAsCurrent).toBe(false);
  });

  it('withholds facts and routes once verification is older than 90 days', () => {
    const stale = reverified(main, '2026-06-01');
    expect(reviewDeviceRecord(stale, TODAY).facts).toHaveLength(0);
    expect(routeOptions(stale, TODAY).routes.every((r) => !r.backedByShownFact)).toBe(true);
  });
});

describe('routes', () => {
  it('lists the four routes as backed but never open, with six-month timing only for app and portal', () => {
    const r = routeOptions(main, TODAY);
    expect(r.routes.map((x) => x.id)).toEqual(['camp', 'headquarters', 'mobile_app', 'arjun_portal']);
    expect(r.routes.every((x) => x.backedByShownFact && !x.showAsOpen)).toBe(true);
    expect(r.routes.filter((x) => x.expectedWithinSixMonths).map((x) => x.id)).toEqual(['mobile_app', 'arjun_portal']);
  });
});

describe('six-month expectation', () => {
  it('adds months with month-end clamping', () => {
    expect(addMonths('2026-08-31', 6)).toBe('2027-02-28');
    expect(addMonths('2026-09-15', 6)).toBe('2027-03-15');
    expect(addMonths('2026-12-07', 12)).toBe('2027-12-07');
    expect(addMonths('bad', 6)).toBeNull();
  });

  it('reports days left within the period', () => {
    const r = sixMonthTarget('2026-10-01', TODAY);
    expect(r.valid).toBe(true);
    expect(r.targetOn).toBe('2027-04-01');
    expect(r.state).toBe('within_expected_period');
    expect(r.daysLeft).toBe(115);
    expect(r.statement).toMatch(/not a guarantee/);
  });

  it('reports overdue after the target and treats the target day itself as within', () => {
    const late = sixMonthTarget('2026-03-01', TODAY);
    expect(late.state).toBe('expected_period_passed');
    expect(late.daysOverdue).toBe(Math.round((Date.parse('2026-12-07') - Date.parse('2026-09-01')) / 86400000));
    expect(sixMonthTarget('2026-06-07', TODAY).state).toBe('within_expected_period');
    expect(sixMonthTarget('2026-06-07', TODAY).daysLeft).toBe(0);
  });

  it('rejects bad and future dates', () => {
    expect(sixMonthTarget('2026-13-40', TODAY).valid).toBe(false);
    expect(sixMonthTarget('2027-01-01', TODAY).error).toBe('registration_in_future');
  });
});

describe('travel and boarding ceiling', () => {
  it('allows boarding up to 15 days for surgery at the lowest income band', () => {
    const r = travelAndBoardingCeiling(main, 'upto_22500', 'surgery', TODAY);
    expect(r.valid).toBe(true);
    expect(r.travelCeilingRsPerPerson).toBe(250);
    expect(r.boarding).toMatchObject({ admissible: true, maxDays: 15, ceilingRsPerPerson: 1500 });
    expect(r.caveat).toMatch(/Do not pay/);
  });

  it('allows 5 days for prosthesis and ear mould', () => {
    expect(travelAndBoardingCeiling(main, 'upto_22500', 'prosthesis_orthosis', TODAY).boarding.ceilingRsPerPerson).toBe(500);
    expect(travelAndBoardingCeiling(main, 'upto_22500', 'ear_mould', TODAY).boarding.maxDays).toBe(5);
  });

  it('does not allow boarding above Rs 22,500 but keeps the travel limit', () => {
    const r = travelAndBoardingCeiling(main, 'from_22501_to_30000', 'surgery', TODAY);
    expect(r.boarding.admissible).toBe(false);
    expect(r.travelCeilingRsPerPerson).toBe(250);
  });

  it('rejects unknown choices and unverified facts', () => {
    expect(travelAndBoardingCeiling(main, 'rich', 'surgery', TODAY).valid).toBe(false);
    expect(travelAndBoardingCeiling(main, 'upto_22500', 'toString', TODAY).valid).toBe(false);
    expect(travelAndBoardingCeiling(reverified(main, '2026-06-01'), 'upto_22500', 'surgery', TODAY).error).toBe('source_facts_not_verified');
  });
});

describe('camp signs check', () => {
  const all = (v) => ({ officials_informed: v, scheme_details_displayed: v, ministry_banner: v, assessment_by_professional: v, asked_for_fee: 'no' });

  it('counts signs seen and never certifies a camp', () => {
    const r = campSignsCheck(all('yes'), main, TODAY);
    expect(r.valid).toBe(true);
    expect(r.signsChecked).toBe(4);
    expect(r.signsSeen).toBe(4);
    expect(r.certifiesCamp).toBe(false);
  });

  it('missing signs prompt a question, not an accusation', () => {
    const r = campSignsCheck(all('no'), main, TODAY);
    expect(r.signsMissing).toBe(4);
    expect(r.advice).toMatch(/not proof of fraud/);
  });

  it('a fee request is flagged separately and tells the person not to pay', () => {
    const r = campSignsCheck({ ...all('yes'), asked_for_fee: 'yes' }, main, TODAY);
    expect(r.feeAsked).toBe(true);
    expect(r.advice).toMatch(/Do not pay/);
  });

  it('rejects free text and missing answers', () => {
    expect(campSignsCheck({ ...all('yes'), ministry_banner: '9876543210' }, main, TODAY).valid).toBe(false);
    expect(campSignsCheck({}, main, TODAY).valid).toBe(false);
  });
});

describe('quote check and printable output', () => {
  it('finds quotes in supplied text and reports misses and missing sources', () => {
    const text = Object.values(main.facts).filter((f) => f.sourceUrl === REVISED_SCHEME_PDF).map((f) => f.quote).join(' ');
    const res = checkQuotesAgainstText([main], { [REVISED_SCHEME_PDF]: text });
    expect(res.filter((r) => r.reason === 'quote_not_found')).toHaveLength(0);
    expect(res.filter((r) => r.reason === 'source_text_not_supplied')).toHaveLength(1);
    expect(checkQuotesAgainstText([main], { [REVISED_SCHEME_PDF]: 'other' }).some((r) => r.reason === 'quote_not_found')).toBe(true);
  });

  it('prints a hand-out with the ended-period warning, not-read items and safety notes', () => {
    const text = printableAdipGuide(ADIP_PROCESS_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/ended on 2026-03-31/);
    expect(text).toMatch(/Not read:/);
    expect(text).toMatch(/Offline help/);
    for (const n of SAFETY_NOTES) expect(text).toContain(n);
    expect(text).not.toMatch(/Route status: open/);
  });
});
