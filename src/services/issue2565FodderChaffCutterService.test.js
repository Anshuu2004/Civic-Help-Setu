import { describe, it, expect } from 'vitest';
import {
  GOALS,
  JOURNEY_STATUS,
  NLM_PROJECT_STATES,
  WHO,
  evaluateRecord,
  evaluateSupportFact,
  indicativeRoutes,
  journeyOutline,
  listRecords,
  nlmDeadlineCheck,
  nlmSubsidyIllustration,
  printableGuide,
} from './issue2565FodderChaffCutterService.js';
import { BENEFIT_TYPES, FODDER_RECORDS, NOT_READ, SAFETY_WARNINGS } from '../data/issue2565FodderChaffCutterData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => FODDER_RECORDS.find((r) => r.id === id);
const OPTS = { officialDomains: ['gov.in', 'nic.in', 'sansad.in', 'udyamimitra.in'] };

describe('researched records', () => {
  it('has 7 records and 50 sourced facts, all shown with the extra official hosts accepted', () => {
    expect(FODDER_RECORDS).toHaveLength(7);
    expect(new Set(FODDER_RECORDS.map((r) => r.id)).size).toBe(7);
    let n = 0;
    for (const r of FODDER_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY, OPTS).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
        expect(f.sourceUrl).toMatch(/^https:\/\//);
        expect(f.locator.length).toBeGreaterThan(3);
      }
    }
    expect(n).toBe(50);
  });
  it('sansad.in and udyamimitra.in are not in the base domain list, so the engine must add them', () => {
    const f = byId('fodder-nlm-application-and-2026-timelines').facts.notOpen;
    expect(evaluateSupportFact(f, TODAY).shown).toBe(false);
    const v = evaluateRecord(byId('fodder-nlm-application-and-2026-timelines'), TODAY);
    expect(v.withheld).toHaveLength(0);
    expect(evaluateRecord(byId('fodder-nlm-sub-mission-overview'), TODAY).withheld).toHaveLength(0);
  });
  it('all records are pending review and none shows an open application window', () => {
    for (const r of FODDER_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.status).toBe('not_announced');
      expect(r.application.selfRegistration).toBe('not_found');
    }
  });
  it('says plainly that the NLM portal has no opening date', () => {
    const f = byId('fodder-nlm-application-and-2026-timelines').facts.notOpen;
    expect(f.value).toMatch(/No date was found/);
    expect(f.quote).toBe('Submission of online loan application shall be started soon.');
  });
  it('says the NLM machinery subsidy is entrepreneur scale and not a household chaff-cutter grant', () => {
    const r = byId('fodder-nlm-silage-chaff-cutter-subsidy');
    expect(r.name).toMatch(/a chaff cutter is one item/);
    expect(r.facts.chaffCutterItem.value).toMatch(/not as a stand-alone household item/);
    expect(r.facts.capacity.value).toMatch(/far above a small dairy farm/);
    expect(r.application.note).toMatch(/not a household chaff-cutter grant/);
  });
  it('does not state a SMAM rupee cap it could not read', () => {
    const r = byId('fodder-smam-chaff-cutter-individual');
    expect(r.facts.chaffListed.value).toMatch(/no rupee cap is stated/);
    expect(r.facts.maxAssistance.value).toMatch(/Ask the State agriculture office/);
  });
  it('flags the 30 September vs 31 December timeline conflict instead of choosing silently', () => {
    expect(byId('fodder-nlm-application-and-2026-timelines').facts.existingDeadline.value).toMatch(/30\.09\.2026.*confirm/);
  });
  it('has not-read items, anti-fraud warnings and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(NOT_READ.length).toBeGreaterThanOrEqual(5);
    const keys = new Set(FODDER_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
  it('prints no phone numbers', () => {
    const all = JSON.stringify(FODDER_RECORDS);
    expect(all).not.toMatch(/\b\d{3,5}[- ]\d{6,8}\b/);
    expect(all).not.toMatch(/\b[6-9]\d{9}\b/);
  });
});

describe('status on 2026-12-07', () => {
  it('the Odisha 2020-21 record is historical and never current', () => {
    const v = evaluateRecord(byId('fodder-odisha-2020-21-examples'), TODAY);
    expect(v.programme.status).toBe(JOURNEY_STATUS.SUPERSEDED);
    expect(v.showAsCurrent).toBe(false);
    expect(v.programmeText).toMatch(/Historical example only/);
    expect(v.name).toMatch(/^EXAMPLE from a past year, not current/);
  });
  it('groups records so only the verified non-historical ones are current', () => {
    const g = listRecords(FODDER_RECORDS, TODAY);
    expect(g.current).toHaveLength(6);
    expect(g.historical.map((r) => r.id)).toEqual(['fodder-odisha-2020-21-examples']);
    expect(g.endedUnconfirmed).toHaveLength(0);
    expect(g.needsAttention).toHaveLength(0);
  });
  it('filters by asset type', () => {
    expect(listRecords(FODDER_RECORDS, TODAY, { assetType: 'chaff-cutter' }).current.map((r) => r.id).sort()).toEqual([
      'fodder-nlm-silage-chaff-cutter-subsidy', 'fodder-nlm-sub-mission-overview', 'fodder-smam-chaff-cutter-individual',
    ]);
  });
  it('facts become stale after 90 days and the record is not current', () => {
    const v = evaluateRecord(byId('fodder-nlm-seed-and-land'), at('2027-03-08'));
    expect(v.programme.status).toBe(JOURNEY_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(evaluateRecord(byId('fodder-nlm-seed-and-land'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
});

describe('NLM subsidy illustration', () => {
  it('gives 50% for a small project and the two equal instalments', () => {
    const r = nlmSubsidyIllustration({ projectCostRupees: 4_000_000 });
    expect(r).toMatchObject({ subsidyAtMost: 2_000_000, cappedAtFiftyLakh: false, applicantMustArrange: 2_000_000, marginMoneyAtLeast: 400_000, twoEqualInstalments: [1_000_000, 1_000_000], loanComponentIsRepayable: true });
  });
  it('caps the subsidy at Rs 50 lakh', () => {
    const r = nlmSubsidyIllustration({ projectCostRupees: 20_000_000 });
    expect(r.subsidyAtMost).toBe(5_000_000);
    expect(r.cappedAtFiftyLakh).toBe(true);
    expect(r.applicantMustArrange).toBe(15_000_000);
  });
  it('splits an odd paise amount without losing money', () => {
    const r = nlmSubsidyIllustration({ projectCostRupees: 1001 });
    expect(r.twoEqualInstalments[0] + r.twoEqualInstalments[1]).toBeCloseTo(r.subsidyAtMost, 2);
  });
  it('states that it is not for a household chaff cutter and promises nothing', () => {
    const r = nlmSubsidyIllustration({ projectCostRupees: 100000 });
    expect(r.disclaimer).toMatch(/Not for a single household chaff cutter/);
    expect(r.disclaimer).toMatch(/No new application window/);
    expect(JSON.stringify(r)).not.toMatch(/guarantee approval|will be approved/);
  });
  it('rejects bad input', () => {
    expect(() => nlmSubsidyIllustration({ projectCostRupees: 0 })).toThrow();
    expect(() => nlmSubsidyIllustration({ projectCostRupees: -5 })).toThrow();
    expect(() => nlmSubsidyIllustration({ projectCostRupees: 'abc' })).toThrow();
    expect(() => nlmSubsidyIllustration({ projectCostRupees: true })).toThrow();
    expect(() => nlmSubsidyIllustration({ projectCostRupees: 1e12 })).toThrow();
  });
});

describe('deadline check for already-approved NLM projects', () => {
  it('counts days to 31 December 2026', () => {
    const r = nlmDeadlineCheck({ projectState: NLM_PROJECT_STATES[0] }, TODAY);
    expect(r.deadline).toBe('2026-12-31');
    expect(r.daysRemaining).toBe(24);
    expect(r.status).toBe('deadline_not_passed');
    expect(r.applicableToNewApplicants).toBe(false);
    expect(r.earlierDateInApril2026Memorandum).toBe('2026-09-30');
  });
  it('is zero on the day and passed the day after', () => {
    expect(nlmDeadlineCheck({ projectState: NLM_PROJECT_STATES[1] }, at('2026-12-31', '23:00:00'))).toMatchObject({ daysRemaining: 0, status: 'deadline_not_passed' });
    const late = nlmDeadlineCheck({ projectState: NLM_PROJECT_STATES[1] }, at('2027-01-01', '00:30:00'));
    expect(late.status).toBe('deadline_passed');
    expect(late.consequence).toMatch(/State Implementing Agency/);
  });
  it('rejects an unknown state and a bad date', () => {
    expect(() => nlmDeadlineCheck({ projectState: 'new-applicant' }, TODAY)).toThrow();
    expect(() => nlmDeadlineCheck({ projectState: NLM_PROJECT_STATES[0] }, 'not a date')).toThrow();
  });
});

describe('indicative routes', () => {
  const rel = (goal, who = 'individual-farmer') => indicativeRoutes(FODDER_RECORDS, { goal, who }).filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id);
  it('sends a household chaff cutter to the mechanization scheme, not to the NLM silage subsidy', () => {
    expect(rel('household-chaff-cutter')).toEqual(['fodder-smam-chaff-cutter-individual', 'fodder-odisha-2020-21-examples']);
    expect(rel('household-chaff-cutter')).not.toContain('fodder-nlm-silage-chaff-cutter-subsidy');
  });
  it('sends a silage or fodder-block business to the NLM records', () => {
    expect(rel('silage-or-hay-business', 'group-or-company')).toEqual(['fodder-nlm-silage-chaff-cutter-subsidy', 'fodder-nlm-application-and-2026-timelines']);
    expect(rel('fodder-block-or-tmr-business')).toContain('fodder-nlm-silage-chaff-cutter-subsidy');
  });
  it('covers every goal with at least one record', () => {
    for (const goal of GOALS) for (const who of WHO) expect(rel(goal, who).length).toBeGreaterThan(0);
  });
  it('never returns an eligibility decision', () => {
    const out = indicativeRoutes(FODDER_RECORDS, { goal: 'fodder-land-development', who: 'individual-farmer' });
    expect(JSON.stringify(out)).not.toMatch(/eligible"/);
    expect(out[0].disclaimer).toMatch(/not an eligibility decision/);
  });
  it('rejects extra fields, free text and identifiers', () => {
    expect(() => indicativeRoutes([], { goal: 'household-chaff-cutter', who: 'individual-farmer', aadhaar: '123412341234' })).toThrow(/not accepted: aadhaar/);
    expect(() => indicativeRoutes([], { goal: '9876543210', who: 'individual-farmer' })).toThrow(/goal must be one of/);
    expect(() => indicativeRoutes([], { goal: 'household-chaff-cutter', who: 'me' })).toThrow(/who must be one of/);
    expect(() => indicativeRoutes([], undefined)).toThrow();
  });
});

describe('journey outline', () => {
  it('is numbered, tied to records and admits what was not read', () => {
    const steps = journeyOutline();
    expect(steps.map((s) => s.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(steps.at(-1).basis).toBe('not_read');
    expect(steps.filter((s) => s.basis !== 'not_read').every((s) => FODDER_RECORDS.some((r) => r.id === s.basis))).toBe(true);
    expect(steps.map((s) => s.text).join(' ')).not.toMatch(/guarantee|will be approved/);
  });
});

describe('printable guide', () => {
  it('carries sources and dates and labels the past-year example', () => {
    const lines = printableGuide(FODDER_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    expect(lines.find((l) => l.startsWith('- EXAMPLE from a past year'))).toMatch(/Historical example only/);
    expect(lines.some((l) => l.includes('dahd.gov.in') && l.includes('published not printed') && l.includes('verified 2026-12-07'))).toBe(true);
    expect(lines.some((l) => l.includes('sansad.in') && l.includes('published 2026-08-04'))).toBe(true);
    expect(lines.some((l) => l.includes('published 2026-04-15'))).toBe(true);
    expect(lines.filter((l) => l.startsWith('Not read:'))).toHaveLength(NOT_READ.length);
  });
});
