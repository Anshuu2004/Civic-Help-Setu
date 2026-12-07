import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS, WINDOW_STATUS, evaluateFact, evaluateRecordFacts, recordStatus, windowStatus, pastWindow, compareRoutes,
  institutionListConflict, screenComputerGrant, remoteAreaOptions, buildGuide, printableGuide,
} from './issue2476TribalRemoteDeviceService.js';
import {
  TRIBAL_DEVICE_RECORDS, SCREEN_CHOICES, FETCH_EVIDENCE, OFFICIAL_LINKS, SAFETY_WARNINGS, COVERAGE_GAPS,
} from '../data/issue2476TribalRemoteDeviceData.js';
import { DEVICE_BENEFIT_RECORDS } from '../data/issue2477DisabilityDeviceData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => TRIBAL_DEVICE_RECORDS.find((r) => r.id === id);
const TOP = byId('mota-st-top-class-computer-grant');
const EMRS = byId('emrs-school-held-digital-facilities');
const MOE = byId('moe-remote-area-learning-without-device');
const clone = (o) => JSON.parse(JSON.stringify(o));
const ANSWERS = { notifiedInstitute: 'yes', incomeBand: 'up_to_6_lakh', alreadyHadComputerGrant: 'no', otherScholarshipSameStudy: 'no' };

describe('researched records', () => {
  it('has three records and 25 sourced facts, all pending review', () => {
    expect(TRIBAL_DEVICE_RECORDS).toHaveLength(3);
    expect(Object.keys(TOP.facts)).toHaveLength(15);
    expect(Object.keys(EMRS.facts)).toHaveLength(6);
    expect(Object.keys(MOE.facts)).toHaveLength(4);
    for (const r of TRIBAL_DEVICE_RECORDS) expect(r.reviewStatus).toBe('pending_review');
  });
  it('every fact is shown on the verification day with a quote of at most 25 words, locator, basis and a date or date basis', () => {
    for (const r of TRIBAL_DEVICE_RECORDS) {
      for (const [field, f] of Object.entries(r.facts)) {
        expect(evaluateFact(f, TODAY).shown, `${r.id}.${field}`).toBe(true);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
        expect(f.quoteBasis).toBe('machine_checked_text');
        expect(new URL(f.sourceUrl).hostname).toMatch(/(\.gov\.in)$/);
      }
    }
  });
  it('fetch evidence has a 64-hex hash per source', () => {
    expect(FETCH_EVIDENCE).toHaveLength(7);
    for (const e of FETCH_EVIDENCE) expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('official links are https and labelled by purpose; myScheme is marked as not a source', () => {
    for (const l of OFFICIAL_LINKS) {
      expect(l.url.startsWith('https://')).toBe(true);
      expect(l.purpose.length).toBeGreaterThan(10);
    }
    expect(OFFICIAL_LINKS.find((l) => l.url === 'https://www.myscheme.gov.in/').purpose).toMatch(/not used as a source/);
  });
  it('states that no central device scheme for an individual student was found and that state schemes were not researched', () => {
    expect(COVERAGE_GAPS.some((g) => /No central scheme giving a laptop or tablet to an individual/.test(g))).toBe(true);
    expect(COVERAGE_GAPS.some((g) => /not proof that none exists/.test(g))).toBe(true);
  });
  it('does not duplicate the DEPwD Top Class record of #2477', () => {
    expect(DEVICE_BENEFIT_RECORDS.some((r) => r.id === 'depwd-top-class-laptop-aids')).toBe(true);
    expect(TRIBAL_DEVICE_RECORDS.some((r) => r.id === 'depwd-top-class-laptop-aids')).toBe(false);
  });
});

describe('fact evaluation rules', () => {
  const f = () => clone(TOP.facts.incomeLimit);
  it('withholds non-official hosts, missing locator, long quote, missing quote basis and http', () => {
    expect(evaluateFact({ ...f(), sourceUrl: 'https://example.com/x' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), locator: '' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), quote: Array(26).fill('w').join(' ') }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), quoteBasis: undefined }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), sourceUrl: 'http://scholarships.gov.in/x' }, TODAY).shown).toBe(false);
  });
  it('needs a date basis when no publication date is printed', () => {
    expect(evaluateFact({ ...f(), dateBasis: null }, TODAY).shown).toBe(false);
  });
  it('marks everything stale after 90 days', () => {
    const { facts, withheld } = evaluateRecordFacts(TOP, at('2027-03-15'));
    expect(Object.keys(facts)).toHaveLength(0);
    expect(withheld.every((w) => w.state === 'stale')).toBe(true);
  });
});

describe('status', () => {
  it('the Top Class computer grant is period_ended_continuation_unconfirmed, never current or open', () => {
    const s = recordStatus(TOP, TODAY);
    expect(s.status).toBe('period_ended_continuation_unconfirmed');
    expect(s.schemePeriodEndsOn).toBe('2026-03-31');
    expect(s.showAsCurrent).toBe(false);
    expect(s.showAsOpen).toBe(false);
  });
  it('is within the scheme period before 31 March 2026 and the day after it ends it flips', () => {
    const r = clone(TOP);
    for (const x of Object.values(r.facts)) x.lastVerifiedOn = '2026-03-01';
    expect(recordStatus(r, at('2026-03-31')).status).toBe('within_scheme_period');
    expect(recordStatus(r, at('2026-03-31')).showAsOpen).toBe(false);
    for (const x of Object.values(r.facts)) x.lastVerifiedOn = '2026-04-01';
    expect(recordStatus(r, at('2026-04-01')).status).toBe('period_ended_continuation_unconfirmed');
  });
  it('EMRS facilities are infrastructure, not an individual benefit; MoE sources are old', () => {
    expect(recordStatus(EMRS, TODAY).status).toBe('infrastructure_not_individual_benefit');
    expect(recordStatus(MOE, TODAY).status).toBe('source_old_status_unconfirmed');
  });
  it('is stale after 90 days and unverified for a future source date', () => {
    expect(recordStatus(TOP, at('2027-03-15')).status).toBe('stale');
    const r = clone(MOE);
    r.publishedOn = '2027-01-01';
    expect(recordStatus(r, TODAY).status).toBe('unverified');
  });
  it('windows are not_announced for every record and stay so when approved without a notice', () => {
    for (const r of TRIBAL_DEVICE_RECORDS) expect(windowStatus(r, TODAY).status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
    expect(windowStatus({ ...clone(TOP), reviewStatus: 'approved' }, TODAY).showAsOpen).toBe(false);
  });
  // TEST DATA ONLY: invented dates and notice to exercise the window rules.
  it('opens only with dates, an official notice link, an approved review and fresh verification', () => {
    const dated = (review) => ({
      ...clone(TOP), reviewStatus: review, lastVerifiedOn: '2026-11-20',
      application: { ...TOP.application, opensOn: '2026-12-01', closesOn: '2026-12-20', noticeUrl: 'https://scholarships.gov.in/test-notice', noticeDate: '2026-11-30' },
    });
    expect(windowStatus(dated('approved'), TODAY).status).toBe('open');
    expect(windowStatus(dated('pending_review'), TODAY).status).toBe('unverified');
  });
});

describe('past window', () => {
  it('shows the 2024-25 window as closed, as a past cycle that predicts nothing', () => {
    const p = pastWindow(TOP, TODAY);
    expect(p.available).toBe(true);
    expect(p.academicYear).toBe('2024-25');
    expect(p.opensOn).toBe('2024-06-30');
    expect(p.closesOn).toBe('2024-12-15');
    expect(p.state).toBe('closed');
    expect(p.daysSinceClose).toBe(722);
    expect(p.predictsNextWindow).toBe(false);
    expect(p.showAsOpen).toBe(false);
  });
  it('is not available when the fact is stale or the record has no printed window', () => {
    expect(pastWindow(TOP, at('2027-03-15')).available).toBe(false);
    expect(pastWindow(EMRS, TODAY).reason).toBe('no_printed_window');
  });
  it('treats the days around the printed window correctly', () => {
    const verified = (day) => {
      const r = clone(TOP);
      for (const x of Object.values(r.facts)) x.lastVerifiedOn = day;
      return r;
    };
    expect(pastWindow(verified('2024-06-20'), at('2024-06-29')).state).toBe('not_yet_in_that_year');
    expect(pastWindow(verified('2024-12-10'), at('2024-12-15')).state).toBe('inside_dates_of_that_year');
    expect(pastWindow(verified('2024-12-10'), at('2024-12-16')).state).toBe('closed');
  });
});

describe('routes', () => {
  it('separates direct-with-institute-verification, school-held and no-application routes', () => {
    const rows = Object.fromEntries(compareRoutes(TRIBAL_DEVICE_RECORDS, TODAY).map((r) => [r.id, r]));
    expect(rows['mota-st-top-class-computer-grant'].studentApplies).toBe(true);
    expect(rows['mota-st-top-class-computer-grant'].institutionMediated).toBe(true);
    expect(rows['mota-st-top-class-computer-grant'].benefitForm).toBe('dbt-cash');
    expect(rows['emrs-school-held-digital-facilities'].studentApplies).toBe(false);
    expect(rows['emrs-school-held-digital-facilities'].institutionMediated).toBe(true);
    expect(rows['emrs-school-held-digital-facilities'].routeMeaning).toMatch(/do not apply/);
    expect(rows['moe-remote-area-learning-without-device'].studentApplies).toBe(false);
    expect(rows['moe-remote-area-learning-without-device'].institutionMediated).toBe(false);
  });
  it('shows no window as open for any route', () => {
    for (const r of compareRoutes(TRIBAL_DEVICE_RECORDS, TODAY)) expect(r.window.showAsOpen).toBe(false);
  });
});

describe('institute list conflict', () => {
  it('shows 252 and 265 together with advice to check the current list', () => {
    const c = institutionListConflict(TRIBAL_DEVICE_RECORDS, TODAY);
    expect(c.guideline.count).toBe(252);
    expect(c.annualReport.count).toBe(265);
    expect(c.advice).toMatch(/Check the current notified list/);
  });
  it('returns null unless both facts are verified', () => {
    expect(institutionListConflict(TRIBAL_DEVICE_RECORDS, at('2027-03-15'))).toBeNull();
    const r = clone(TRIBAL_DEVICE_RECORDS);
    delete r[0].facts.institutionsAnnualReport;
    expect(institutionListConflict(r, TODAY)).toBeNull();
  });
});

describe('indicative screen', () => {
  it('never says eligible; with matching answers it flags that the scheme period has ended', () => {
    const r = screenComputerGrant(TRIBAL_DEVICE_RECORDS, ANSWERS, TODAY);
    expect(r.relevance).toBe('scheme_period_ended_unconfirmed');
    expect(r.notADecision).toMatch(/not an eligibility decision/);
    expect(JSON.stringify(r)).not.toMatch(/"relevance":"eligible"/);
    expect(r.reasons[0].text).toMatch(/ended on 31 March 2026/);
  });
  it('is not_matching with a source for each failing answer', () => {
    const r = screenComputerGrant(TRIBAL_DEVICE_RECORDS, { notifiedInstitute: 'no', incomeBand: 'above_6_lakh', alreadyHadComputerGrant: 'yes', otherScholarshipSameStudy: 'yes' }, TODAY);
    expect(r.relevance).toBe('not_matching');
    expect(r.reasons.map((x) => x.field)).toEqual(['institutions', 'incomeLimit', 'onceOnly', 'eligibility']);
    for (const x of r.reasons) expect(x.source).toMatch(/scholarships\.gov\.in/);
  });
  it('is unsure when an answer is unsure and nothing fails', () => {
    expect(screenComputerGrant(TRIBAL_DEVICE_RECORDS, { ...ANSWERS, incomeBand: 'unsure' }, TODAY).relevance).toBe('unsure');
  });
  it('is may_be_relevant while the scheme period has not ended', () => {
    const r = clone(TRIBAL_DEVICE_RECORDS);
    for (const x of Object.values(r[0].facts)) x.lastVerifiedOn = '2026-03-01';
    expect(screenComputerGrant(r, ANSWERS, at('2026-03-15')).relevance).toBe('may_be_relevant');
  });
  it('is unverified when the backing facts are stale', () => {
    expect(screenComputerGrant(TRIBAL_DEVICE_RECORDS, ANSWERS, at('2027-03-15')).relevance).toBe('unverified');
  });
  it('rejects free text, unknown choices, missing answers and extra fields such as an identity number', () => {
    expect(() => screenComputerGrant(TRIBAL_DEVICE_RECORDS, { ...ANSWERS, aadhaar: '123' }, TODAY)).toThrow(/not accepted/);
    expect(() => screenComputerGrant(TRIBAL_DEVICE_RECORDS, { ...ANSWERS, incomeBand: '500000' }, TODAY)).toThrow(/incomeBand must be/);
    expect(() => screenComputerGrant(TRIBAL_DEVICE_RECORDS, { notifiedInstitute: 'yes' }, TODAY)).toThrow();
    expect(() => screenComputerGrant(TRIBAL_DEVICE_RECORDS, undefined, TODAY)).toThrow();
    expect(Object.keys(SCREEN_CHOICES)).toHaveLength(4);
  });
});

describe('remote-area options', () => {
  it('lists the non-device options and says nothing is applied for', () => {
    const o = remoteAreaOptions(TRIBAL_DEVICE_RECORDS, TODAY);
    expect(o.rows).toHaveLength(4);
    expect(o.rows[0].text).toMatch(/community radio/);
    expect(o.rows[2].text).toMatch(/not to students/);
    expect(o.applyUrl).toBeNull();
    expect(o.status.status).toBe('source_old_status_unconfirmed');
  });
  it('withholds rows when facts are stale', () => {
    expect(remoteAreaOptions(TRIBAL_DEVICE_RECORDS, at('2027-03-15')).rows.every((r) => r.text === null)).toBe(true);
  });
});

describe('whole guide', () => {
  it('shows nothing open or current, carries warnings, gaps and links', () => {
    const g = buildGuide(TRIBAL_DEVICE_RECORDS, TODAY);
    expect(g.records.every((r) => !r.window.showAsOpen && !r.status.showAsCurrent && !r.reviewed)).toBe(true);
    expect(g.safetyWarnings).toBe(SAFETY_WARNINGS);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/never collects Aadhaar numbers, OTPs, bank details, caste certificates or any document scan/);
    expect(g.gaps).toBe(COVERAGE_GAPS);
    expect(g.routes).toHaveLength(3);
    expect(g.institutionLists.guideline.count).toBe(252);
  });
  it('prints lines that state the status and the window and never say a window is open', () => {
    const text = printableGuide(TRIBAL_DEVICE_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/scheme period stated in the guideline has ended/);
    expect(text).toMatch(/Application window: not_announced/);
    expect(text).not.toMatch(/window: open/i);
  });
  it('contains no Aadhaar-like 12-digit number', () => {
    expect(JSON.stringify(buildGuide(TRIBAL_DEVICE_RECORDS, TODAY))).not.toMatch(/\b\d{12}\b/);
  });
});
