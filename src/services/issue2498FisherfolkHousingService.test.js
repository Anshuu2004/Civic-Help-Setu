import { describe, it, expect } from 'vitest';
import { diffRecords, evaluateRecord, findIntegrityProblems, householdGuidance, listRecords, printableGuide } from './issue2498FisherfolkHousingService.js';
import { BENEFIT_KINDS, FISHERFOLK_HOUSING_RECORDS as R, SAFETY_NOTES, UNANSWERED_TOPICS } from '../data/issue2498FisherfolkHousingData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const NOW = at('2026-12-08');
const rec = (id) => R.find((r) => r.id === id);

describe('researched records', () => {
  it('has 2 records, pending review, none open', () => {
    expect(R).toHaveLength(2);
    for (const r of R) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(evaluateRecord(r, NOW).window.showAsOpen).toBe(false);
    }
  });
  it('passes integrity and shows all 12 facts on 2026-12-08', () => {
    expect(findIntegrityProblems(R, NOW)).toEqual([]);
    expect(R.flatMap((r) => evaluateRecord(r, NOW).facts)).toHaveLength(12);
  });
  it('withholds everything once stale (>90 days)', () => {
    const v = evaluateRecord(rec('pmmsy-integrated-coastal-fishing-villages'), at('2027-04-01'));
    expect(v.facts).toEqual([]);
    expect(v.benefitKind).toBe('unverified');
    expect(v.whoPaysWhom).toBeNull();
  });
});

describe('current versus ended', () => {
  it('keeps the Blue Revolution housing sub-component among ended programmes with window "ended"', () => {
    const g = listRecords(R, NOW);
    expect(g.ended.map((v) => v.id)).toEqual(['blue-revolution-housing-for-fishers-ended']);
    expect(g.ended[0].window).toEqual({ status: 'ended', showAsOpen: false });
    expect(g.current.map((v) => v.id)).toEqual(['pmmsy-integrated-coastal-fishing-villages']);
  });
  it('labels the PMMSY item a village project, not a household grant', () => {
    const v = evaluateRecord(rec('pmmsy-integrated-coastal-fishing-villages'), NOW);
    expect(v.benefitKind).toBe('village_project');
    expect(BENEFIT_KINDS[v.benefitKind]).toMatch(/not a grant paid to one household/);
    expect(v.whoPaysWhom).toMatch(/no payment goes to a household/);
  });
  it('even a forged open window cannot open an ended programme', () => {
    const forged = { ...rec('blue-revolution-housing-for-fishers-ended'), reviewStatus: 'approved', application: { status: 'open', opensOn: '2026-01-01', closesOn: '2027-01-01', noticeUrl: 'https://x.gov.in/n' } };
    expect(evaluateRecord(forged, NOW).window.showAsOpen).toBe(false);
  });
});

describe('household guidance', () => {
  it('says no current household grant is verified for each household type and never decides', () => {
    for (const t of ['fisher_family', 'coastal_household', 'disaster_affected', 'unsure']) {
      const r = householdGuidance(R, UNANSWERED_TOPICS, { householdType: t }, NOW);
      expect(r.currentIndividualHouseholdGrant).toBe('not_verified');
      expect(r.decision).toBe('none');
      expect(r.endedProgrammes).toHaveLength(1);
    }
  });
  it('points disaster-affected households to the unanswered disaster topic', () => {
    const r = householdGuidance(R, UNANSWERED_TOPICS, { householdType: 'disaster_affected' }, NOW);
    expect(r.unanswered.map((u) => u.topic).join(' ')).toMatch(/disaster-affected/);
  });
  it('rejects extra keys and bad values', () => {
    expect(() => householdGuidance(R, UNANSWERED_TOPICS, { householdType: 'fisher_family', aadhaar: '1' }, NOW)).toThrow(/not accepted/);
    expect(() => householdGuidance(R, UNANSWERED_TOPICS, { householdType: 'x' }, NOW)).toThrow();
  });
});

describe('review support', () => {
  it('diffRecords flags changes', () => {
    const b = rec('pmmsy-integrated-coastal-fishing-villages');
    const a = { ...b, version: 2, facts: { ...b.facts, villages: { ...b.facts.villages, value: 'x' } } };
    expect(diffRecords(b, a).requiresHumanReview).toBe(true);
  });
  it('printable guide labels the ended programme and lists unanswered topics', () => {
    const t = printableGuide(R, NOW, SAFETY_NOTES, UNANSWERED_TOPICS).join('\n');
    expect(t).toMatch(/ENDED programme, not current/);
    expect(t).toMatch(/UNVERIFIED - housing or relocation support for disaster-affected/);
    expect(t).toMatch(/Safety: Civic Help Setu never asks for Aadhaar/);
    expect(t).not.toMatch(/window open/);
  });
});
