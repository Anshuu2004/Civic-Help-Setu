import { describe, it, expect } from 'vitest';
import { guidanceForSituation, listSituations, printableGuide, findIntegrityProblems, evaluateRecord, checkSourceUrl, journeyWithChecks } from './issue2455PmayWidowsSingleWomenService.js';
import { WIDOW_SINGLE_WOMEN_RECORDS, SITUATIONS, JOURNEY, PORTAL_URL, SAFETY_NOTES_2455 } from '../data/issue2455PmayWidowsSingleWomenData.js';
import { PMAY_U2_RECORDS } from '../data/issue2441PmayU2OverviewData.js';
import { PMAY_U2_CHECKLIST_RECORDS } from '../data/issue2446PmayU2DocumentsData.js';
import { GRIEVANCE_RECORDS } from '../data/issue2460PmayGrievanceData.js';

const NOW = new Date('2026-12-08T12:00:00+05:30');
const FACTS = WIDOW_SINGLE_WOMEN_RECORDS.flatMap((r) => Object.entries(r.facts).map(([k, f]) => [`${r.id}.${k}`, f]));

describe('records', () => {
  it('pass the shared integrity rules', () => {
    expect(findIntegrityProblems(WIDOW_SINGLE_WOMEN_RECORDS, NOW)).toEqual([]);
  });
  it('are pending_review, never an open window, and carry gaps', () => {
    for (const r of WIDOW_SINGLE_WOMEN_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.status).toBe('not_applicable');
      expect(r.application.opensOn).toBeNull();
      expect(r.gaps.length).toBeGreaterThan(0);
    }
  });
  it('have official sources, locators, short quotes, an undated-source basis and the verification date', () => {
    expect(FACTS.length).toBe(9);
    for (const [id, f] of FACTS) {
      expect(checkSourceUrl(f.sourceUrl).ok, id).toBe(true);
      expect(f.publishedOn).toBeNull();
      expect(f.publishedBasis).toMatch(/prints no publication/);
      expect(f.quote.split(/\s+/).length, id).toBeLessThanOrEqual(25);
      expect(f.lastVerifiedOn).toBe('2026-12-07');
    }
  });
  it('does not define single woman or invent a certificate', () => {
    const r = WIDOW_SINGLE_WOMEN_RECORDS.find((x) => x.id === 'pmay-u2-faq-single-applicant');
    expect(r.gaps.map((g) => g.note).join(' ')).toMatch(/not defined/);
    const text = JSON.stringify(WIDOW_SINGLE_WOMEN_RECORDS);
    expect(text).not.toMatch(/must (submit|produce) a death certificate/i);
  });
  it('go stale after 90 days', () => {
    expect(evaluateRecord(WIDOW_SINGLE_WOMEN_RECORDS[0], NOW).status).toBe('verified');
    expect(evaluateRecord(WIDOW_SINGLE_WOMEN_RECORDS[0], new Date('2027-04-01T12:00:00+05:30')).status).toBe('stale');
  });
});

describe('journey', () => {
  const ids = {
    'issue2441PmayU2OverviewData.js': PMAY_U2_RECORDS.map((r) => r.id),
    'issue2446PmayU2DocumentsData.js': PMAY_U2_CHECKLIST_RECORDS.map((r) => r.id),
    'issue2460PmayGrievanceData.js': GRIEVANCE_RECORDS.map((r) => r.id),
  };
  it('points only at record ids that exist on main', () => {
    const checked = journeyWithChecks(JOURNEY, ids);
    expect(checked.every((s) => s.referencesOk)).toBe(true);
    expect(checked).toHaveLength(7);
  });
  it('reports an unknown reference instead of hiding it', () => {
    const bad = journeyWithChecks([{ step: 1, mainRecords: { file: 'issue2441PmayU2OverviewData.js', ids: ['nope'] } }], ids);
    expect(bad[0].missingReferences).toEqual(['nope']);
  });
  it('names the official portal on the application step and no other link', () => {
    expect(checkSourceUrl(PORTAL_URL).ok).toBe(true);
    expect(JOURNEY.find((s) => s.step === 4).officialUrl).toBe(PORTAL_URL);
    expect(JOURNEY.filter((s) => s.officialUrl)).toHaveLength(1);
  });
  it('points its own record ids at records in this file', () => {
    const own = new Set(WIDOW_SINGLE_WOMEN_RECORDS.map((r) => r.id));
    for (const s of JOURNEY) (s.own || []).forEach((id) => expect(own.has(id)).toBe(true));
  });
});

describe('situations', () => {
  it('reference only existing records', () => {
    const ids = new Set(WIDOW_SINGLE_WOMEN_RECORDS.map((r) => r.id));
    for (const s of Object.values(SITUATIONS)) s.records.forEach((id) => expect(ids.has(id)).toBe(true));
    expect(listSituations(SITUATIONS)).toHaveLength(5);
  });
  it('returns guidance with provenance, no decision and a disclaimer', () => {
    const g = guidanceForSituation(WIDOW_SINGLE_WOMEN_RECORDS, SITUATIONS, { situation: 'husband_died' }, NOW);
    expect(g.decision).toBe('none');
    expect(g.topics.flatMap((t) => t.facts).every((f) => f.sourceUrl && f.locator && f.quote)).toBe(true);
    expect(g.disclaimer).toMatch(/not a guarantee/);
  });
  it('rejects unknown situations, extra answers and identifiers', () => {
    expect(() => guidanceForSituation(WIDOW_SINGLE_WOMEN_RECORDS, SITUATIONS, { situation: 'x' }, NOW)).toThrow(/Unknown/);
    expect(() => guidanceForSituation(WIDOW_SINGLE_WOMEN_RECORDS, SITUATIONS, { situation: 'widow_household', name: 'a' }, NOW)).toThrow(/not accepted/);
    expect(() => guidanceForSituation(WIDOW_SINGLE_WOMEN_RECORDS, SITUATIONS, { situation: '987654321012' }, NOW)).toThrow(/identifiers/);
  });
  it('withholds stale facts', () => {
    const g = guidanceForSituation(WIDOW_SINGLE_WOMEN_RECORDS, SITUATIONS, { situation: 'income_question' }, new Date('2027-06-01T12:00:00+05:30'));
    expect(g.topics.every((t) => t.facts.length === 0)).toBe(true);
  });
});

describe('printable guide', () => {
  it('prints unverified gaps, review status and safety notes', () => {
    const text = printableGuide(WIDOW_SINGLE_WOMEN_RECORDS, NOW, { safetyNotes: SAFETY_NOTES_2455 }).join('\n');
    expect(text).toMatch(/UNVERIFIED/);
    expect(text).toMatch(/awaiting maintainer review/);
    expect(text).toMatch(/never asks for Aadhaar/);
  });
});
