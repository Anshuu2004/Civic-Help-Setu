import { describe, it, expect } from 'vitest';
import { guidanceForSituation, listSituations, printableGuide, findIntegrityProblems, evaluateRecord, checkSourceUrl } from './issue2453PmayGAwaasSoftService.js';
import { PMAYG_RECORDS, SITUATIONS, OFFICIAL_LOOKUP_LINKS, SAFETY_NOTES_2453 } from '../data/issue2453PmayGAwaasSoftData.js';

const NOW = new Date('2026-12-08T12:00:00+05:30');
const FACTS = PMAYG_RECORDS.flatMap((r) => Object.entries(r.facts).map(([k, f]) => [`${r.id}.${k}`, f]));

describe('records', () => {
  it('pass the shared integrity rules', () => {
    expect(findIntegrityProblems(PMAYG_RECORDS, NOW)).toEqual([]);
  });
  it('are pending_review, carry gaps and never an open window', () => {
    for (const r of PMAYG_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.status).toBe('not_applicable');
      expect(r.application.opensOn).toBeNull();
      expect(r.gaps.length).toBeGreaterThan(0);
    }
  });
  it('have dord.gov.in sources, locators, short quotes and the verification date', () => {
    expect(FACTS.length).toBeGreaterThanOrEqual(30);
    for (const [id, f] of FACTS) {
      expect(f.sourceUrl, id).toMatch(/^https:\/\/pmayg\.dord\.gov\.in\//);
      expect(checkSourceUrl(f.sourceUrl).ok).toBe(true);
      expect(f.locator.length, id).toBeGreaterThan(5);
      expect(f.quote.split(/\s+/).length, id).toBeLessThanOrEqual(25);
      expect(f.lastVerifiedOn).toBe('2026-12-07');
    }
  });
  it('uses the printed update date of the home page and no invented publication date for the PDFs', () => {
    expect(PMAYG_RECORDS[0].facts.serviceFlow.publishedOn).toBe('2026-11-26');
    expect(PMAYG_RECORDS[3].facts.unitAssistance.publishedOn).toBeNull();
    expect(PMAYG_RECORDS[3].facts.unitAssistance.value).toMatch(/2022 Framework/);
  });
  it('only links official gov.in lookup pages', () => {
    for (const url of Object.values(OFFICIAL_LOOKUP_LINKS)) expect(checkSourceUrl(url).ok, url).toBe(true);
  });
  it('go stale after 90 days', () => {
    expect(evaluateRecord(PMAYG_RECORDS[0], NOW).status).toBe('verified');
    expect(evaluateRecord(PMAYG_RECORDS[0], new Date('2027-04-01T12:00:00+05:30')).status).toBe('stale');
  });
});

describe('situations', () => {
  it('reference only existing records', () => {
    const ids = new Set(PMAYG_RECORDS.map((r) => r.id));
    for (const s of Object.values(SITUATIONS)) s.records.forEach((id) => expect(ids.has(id)).toBe(true));
    expect(listSituations(SITUATIONS)).toHaveLength(5);
  });
  it('returns guidance with provenance, no decision and a no-guarantee disclaimer', () => {
    const g = guidanceForSituation(PMAYG_RECORDS, SITUATIONS, { situation: 'name_missing' }, NOW);
    expect(g.decision).toBe('none');
    expect(g.topics.map((t) => t.id)).toContain('pmayg-name-missing-or-wrong');
    expect(g.topics.flatMap((t) => t.facts).every((f) => f.sourceUrl && f.locator && f.quote)).toBe(true);
    expect(g.disclaimer).toMatch(/not a guarantee/);
  });
  it('rejects unknown situations, extra answers and identifiers', () => {
    expect(() => guidanceForSituation(PMAYG_RECORDS, SITUATIONS, { situation: 'x' }, NOW)).toThrow(/Unknown/);
    expect(() => guidanceForSituation(PMAYG_RECORDS, SITUATIONS, { situation: 'name_missing', pmayId: 'a' }, NOW)).toThrow(/not accepted/);
    expect(() => guidanceForSituation(PMAYG_RECORDS, SITUATIONS, { situation: '9876543210' }, NOW)).toThrow(/identifiers/);
    expect(() => guidanceForSituation(PMAYG_RECORDS, SITUATIONS, { situation: 'my aadhaar' }, NOW)).toThrow(/identifiers/);
  });
  it('withholds stale facts', () => {
    const g = guidanceForSituation(PMAYG_RECORDS, SITUATIONS, { situation: 'check_status' }, new Date('2027-06-01T12:00:00+05:30'));
    expect(g.topics.every((t) => t.facts.length === 0)).toBe(true);
  });
});

describe('printable guide', () => {
  it('prints unverified gaps, review status and safety notes', () => {
    const text = printableGuide(PMAYG_RECORDS, NOW, { safetyNotes: SAFETY_NOTES_2453, crossReferences: ['issue 2460 grievance directory'] }).join('\n');
    expect(text).toMatch(/UNVERIFIED/);
    expect(text).toMatch(/awaiting maintainer review/);
    expect(text).toMatch(/never asks for Aadhaar/);
  });
});
