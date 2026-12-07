import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  centralShareArea,
  componentComparison,
  diffRecords,
  evaluateRecord,
  listRecords,
  printableGuide,
  rateAreaStates,
  suggestPathways,
} from './issue2499PmKusumEligibilityService.js';
import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { ELIGIBILITY_RECORDS, SAFETY_WARNINGS, NOT_FOUND_CONDITIONS, NOT_FOUND_NOTE } from '../data/issue2499PmKusumEligibilityData.js';
import { STATES } from '../data/issue2465AssetEligibilityData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const HOSTS = ['icssr.org', 'sansad.in'];
const byId = (id) => ELIGIBILITY_RECORDS.find((r) => r.id === id);
const pick = (res, p) => res.results.find((r) => r.pathway === p);

describe('researched records', () => {
  it('has 6 records with 32 sourced facts', () => {
    expect(ELIGIBILITY_RECORDS).toHaveLength(6);
    expect(ELIGIBILITY_RECORDS.flatMap((r) => Object.values(r.facts))).toHaveLength(32);
    expect(new Set(ELIGIBILITY_RECORDS.map((r) => r.id)).size).toBe(6);
  });
  it('every fact has an official source, locator, quote of at most 25 words, verified date and a date or basis', () => {
    for (const r of ELIGIBILITY_RECORDS) {
      for (const [k, f] of Object.entries(r.facts)) {
        expect(evaluateSupportFact(f, TODAY, { extraHosts: HOSTS }).shown, `${r.id}.${k}`).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
  });
  it('all records are pending review and none shows an open window or a registration link', () => {
    for (const r of ELIGIBILITY_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.windowStatus).toBe('not_announced');
      expect(evaluateRecord(r, TODAY).application.windowStatus).toBe('not_announced');
      expect(JSON.stringify(r.application)).not.toMatch(/https?:\/\//);
    }
  });
  it('states the distinguishing conditions as printed', () => {
    expect(byId('elig-b-standalone-pump').facts.landCondition.value).toMatch(/should not have a grid-connected agriculture pump/);
    expect(byId('elig-c-individual-pump-solarisation').facts.pumpCondition.value).toMatch(/already have a grid-connected/);
    expect(byId('elig-b-standalone-pump').facts.darkZone.value).toMatch(/not allowed in a dark zone/);
    expect(byId('elig-c-individual-pump-solarisation').facts.notAlreadySolarised.value).toMatch(/not considered/);
    expect(byId('elig-c-feeder-level-solarisation').facts.whoApplies.value).toMatch(/not a farmer application/);
  });
  it('separates priority from eligibility', () => {
    const f = byId('elig-priority-and-exclusions').facts;
    expect(f.smallFarmerPriority.value).toMatch(/not a condition that rules out other farmers/);
    expect(f.microIrrigation.value).toMatch(/not an eligibility test/);
    expect(f.duplicateFunding.value).toMatch(/farmer-level rule on prior benefits was not read/);
  });
  it('lists what was not found so a gap is not read as "no condition"', () => {
    expect(NOT_FOUND_CONDITIONS).toContain('income limit');
    expect(NOT_FOUND_NOTE).toMatch(/No income limit, caste or category condition, age limit or land-size limit was found/);
    expect(evaluateRecord(byId('elig-b-standalone-pump'), TODAY).notFound).toBe(NOT_FOUND_NOTE);
  });
  it('has anti-fraud warnings and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    const keys = new Set(ELIGIBILITY_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
});

describe('programme status and freshness', () => {
  it('is inside the stated period on 2026-12-07 and shown as current', () => {
    for (const r of ELIGIBILITY_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
      expect(v.showAsCurrent).toBe(true);
      expect(v.withheld).toHaveLength(0);
    }
  });
  it('is withheld as stale on day 91 and not current', () => {
    expect(evaluateRecord(byId('elig-a-power-plant'), at('2027-03-07')).showAsCurrent).toBe(true);
    const v = evaluateRecord(byId('elig-a-power-plant'), at('2027-03-08'));
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('after 31 March 2027 with no continuation source it is not current', () => {
    const v = evaluateRecord(byId('elig-a-power-plant'), at('2027-04-02'), { maxVerificationAgeDays: 400 });
    expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(v.showAsCurrent).toBe(false);
  });
  it('without the Parliament host the Lok Sabha facts are withheld', () => {
    const v = evaluateRecord(byId('elig-a-power-plant'), TODAY, { extraHosts: ['icssr.org'] });
    expect(v.withheld.map((w) => w.field).sort()).toEqual(['period', 'uptake']);
  });
  it('groups and filters by component', () => {
    expect(listRecords(ELIGIBILITY_RECORDS, TODAY).current).toHaveLength(6);
    expect(listRecords(ELIGIBILITY_RECORDS, TODAY, { component: 'B' }).current.map((v) => v.id)).toEqual(['elig-b-standalone-pump']);
    expect(listRecords(ELIGIBILITY_RECORDS, at('2027-03-08')).needsAttention).toHaveLength(6);
  });
});

describe('comparison', () => {
  it('has one row per pathway, from shown facts only', () => {
    const rows = componentComparison(ELIGIBILITY_RECORDS, TODAY);
    expect(rows.map((r) => r.component)).toEqual(['B', 'C-IPS', 'C-FLS', 'A']);
    expect(rows[0].pumpOrLandCondition).toMatch(/diesel/);
    expect(rows[1].pumpOrLandCondition).toMatch(/grid-connected/);
    expect(componentComparison(ELIGIBILITY_RECORDS, at('2027-03-08')).every((r) => r.who === null && !r.showAsCurrent)).toBe(true);
  });
});

describe('state-aware rate area (reused from #2465)', () => {
  it('uses the 14 listed areas of the existing entry', () => {
    expect(rateAreaStates()).toHaveLength(14);
  });
  it('gives 50% for a listed area and 30% elsewhere, with a caveat', () => {
    expect(centralShareArea('Sikkim')).toMatchObject({ centralSharePercent: 50, inFiftyPercentList: true });
    expect(centralShareArea('Ladakh').centralSharePercent).toBe(50);
    const bihar = centralShareArea('Bihar');
    expect(bihar).toMatchObject({ centralSharePercent: 30, inFiftyPercentList: false });
    expect(bihar.caveat).toMatch(/Not an eligibility decision/);
    expect(STATES.filter((s) => centralShareArea(s).inFiftyPercentList)).toHaveLength(14);
  });
  it('accepts only a listed State name', () => {
    expect(() => centralShareArea('Atlantis')).toThrow(/state must be one of/);
    expect(() => centralShareArea('123456789012')).toThrow();
    expect(() => centralShareArea(undefined)).toThrow();
  });
});

describe('pathway finder', () => {
  it('a farmer with a diesel pump outside a dark zone matches Component B only', () => {
    const r = suggestPathways({ applicantType: 'individual_farmer', pumpNow: 'diesel', zone: 'not_dark' });
    expect(pick(r, 'B').relevance).toBe('may_be_relevant');
    expect(pick(r, 'C-IPS').relevance).toBe('not_matching');
  });
  it('a farmer with a grid pump matches Component C and not B', () => {
    const r = suggestPathways({ applicantType: 'individual_farmer', pumpNow: 'grid_electric', zone: 'not_dark' });
    expect(pick(r, 'C-IPS').relevance).toBe('may_be_relevant');
    expect(pick(r, 'B').relevance).toBe('not_matching');
    const d = suggestPathways({ applicantType: 'individual_farmer', pumpNow: 'grid_electric', zone: 'dark' });
    expect(pick(d, 'C-IPS').relevance).toBe('conditional');
    expect(pick(d, 'C-IPS').reasons[0]).toMatch(/micro-irrigation/);
  });
  it('no pump in a dark zone gets no new stand-alone pump, and an unknown zone is conditional', () => {
    expect(pick(suggestPathways({ applicantType: 'individual_farmer', pumpNow: 'none', zone: 'dark' }), 'B').relevance).toBe('not_matching');
    expect(pick(suggestPathways({ applicantType: 'individual_farmer', pumpNow: 'none', zone: 'unsure' }), 'B').relevance).toBe('conditional');
    expect(pick(suggestPathways({ applicantType: 'individual_farmer', pumpNow: 'none', zone: 'not_dark' }), 'B').relevance).toBe('may_be_relevant');
  });
  it('a system already installed matches nothing', () => {
    const r = suggestPathways({ applicantType: 'individual_farmer', pumpNow: 'solar_already', zone: 'not_dark' });
    expect(r.results.every((x) => x.relevance === 'not_matching')).toBe(true);
    expect(r.results[0].reasons[0]).toMatch(/not considered/);
  });
  it('a landowner for a plant is pointed to Components A and feeder-level lease, and a group gets the group note', () => {
    const r = suggestPathways({ applicantType: 'landowner_for_plant', pumpNow: 'none', zone: 'not_dark' });
    expect(pick(r, 'A').relevance).toBe('may_be_relevant');
    expect(pick(r, 'C-FLS').relevance).toBe('may_be_relevant');
    expect(pick(r, 'B').relevance).toBe('not_matching');
    const g = suggestPathways({ applicantType: 'farmer_group', pumpNow: 'diesel', zone: 'not_dark' });
    expect(pick(g, 'GROUP_NOTE').reasons[0]).toMatch(/5 HP for each person/);
  });
  it('every answer cites a fact that exists, never says eligible, and carries the not-found note', () => {
    const r = suggestPathways({ applicantType: 'individual_farmer', pumpNow: 'diesel', zone: 'dark' });
    for (const x of r.results) {
      for (const ref of x.basedOn) {
        const [id, field] = ref.split('.');
        expect(byId(id).facts[field], ref).toBeTruthy();
      }
    }
    expect(JSON.stringify(r)).not.toMatch(/"eligible"/);
    expect(r.disclaimer).toMatch(/not an eligibility decision/);
    expect(r.notFound).toBe(NOT_FOUND_NOTE);
  });
  it('rejects extra fields, bad values and identifiers', () => {
    expect(() => suggestPathways({ applicantType: 'individual_farmer', pumpNow: 'diesel', zone: 'dark', aadhaar: '1234' })).toThrow(/not accepted: aadhaar/);
    expect(() => suggestPathways({ applicantType: 'someone@example.com', pumpNow: 'diesel', zone: 'dark' })).toThrow(/applicantType must be one of/);
    expect(() => suggestPathways({ applicantType: 'individual_farmer', pumpNow: '9876543210', zone: 'dark' })).toThrow(/pumpNow must be one of/);
    expect(() => suggestPathways({ applicantType: 'individual_farmer', pumpNow: 'diesel', zone: 'Bihar' })).toThrow(/zone must be one of/);
    expect(() => suggestPathways(undefined)).toThrow();
  });
});

describe('change detection and printable guide', () => {
  it('reuses the diff and flags a changed value for review', () => {
    const a = byId('elig-b-standalone-pump');
    const b = { ...a, version: 2, facts: { ...a.facts, purpose: { ...a.facts.purpose, value: 'Changed.' } } };
    const d = diffRecords(a, b);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes[0]).toMatchObject({ field: 'facts.purpose', to: 'Changed.' });
    expect(() => diffRecords(a, a)).toThrow(/higher version/);
  });
  it('printable lines carry source, locator and dates and the not-found note', () => {
    const lines = printableGuide(ELIGIBILITY_RECORDS, TODAY);
    expect(lines[0]).toMatch(/No income limit/);
    expect(lines.some((l) => l.includes('pmkusum.mnre.gov.in/assets/pdf/KUSUMguidelines.pdf') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
    expect(lines.filter((l) => l.includes('window status: not announced'))).toHaveLength(6);
  });
});
