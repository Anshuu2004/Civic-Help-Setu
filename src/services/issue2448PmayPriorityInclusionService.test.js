import { describe, it, expect } from 'vitest';
import { guidanceForSituation, listSituations, printableGuide, findIntegrityProblems, evaluateRecord } from './issue2448PmayPriorityInclusionService.js';
import { PRIORITY_RECORDS, SITUATIONS, CROSS_REFERENCES, SAFETY_NOTES_2448 } from '../data/issue2448PmayPriorityInclusionData.js';
import { PMAY_U2_RECORDS } from '../data/issue2441PmayU2OverviewData.js';

const NOW = new Date('2026-12-08T12:00:00+05:30');
const FACTS = PRIORITY_RECORDS.flatMap((r) => Object.entries(r.facts).map(([k, f]) => [`${r.id}.${k}`, f]));

describe('records', () => {
  it('pass the shared integrity rules', () => {
    expect(findIntegrityProblems(PRIORITY_RECORDS, NOW)).toEqual([]);
  });
  it('are pending_review, never an open window, and carry gaps', () => {
    for (const r of PRIORITY_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.status).toBe('not_applicable');
      expect(r.gaps.length).toBeGreaterThan(0);
    }
  });
  it('have official https sources, locators, short quotes and the verification date', () => {
    expect(FACTS.length).toBeGreaterThanOrEqual(18);
    for (const [id, f] of FACTS) {
      expect(f.sourceUrl, id).toMatch(/^https:\/\/pmaymis\.gov\.in\//);
      expect(f.locator.length, id).toBeGreaterThan(5);
      expect(f.quote.split(/\s+/).length, id).toBeLessThanOrEqual(25);
      expect(f.lastVerifiedOn).toBe('2026-12-07');
    }
  });
  it('never describe preference as a quota or guarantee', () => {
    const groups = PRIORITY_RECORDS.find((r) => r.id === 'pmay-u2-priority-groups-and-focus');
    expect(groups.facts.preferenceSitsOnTopOfEligibility.value).toMatch(/does not replace/);
    expect(groups.gaps.map((g) => g.topic).join(' ')).toMatch(/quota/);
    for (const [, f] of FACTS) expect(f.value).not.toMatch(/\bguarantee(s|d)? (a )?(sanction|house|selection)\b/i);
  });
  it('go stale after 90 days', () => {
    expect(evaluateRecord(PRIORITY_RECORDS[0], NOW).status).toBe('verified');
    expect(evaluateRecord(PRIORITY_RECORDS[0], new Date('2027-04-01T12:00:00+05:30')).status).toBe('stale');
  });
});

describe('cross references and situations', () => {
  it('point at record ids that exist on main rather than copying them', () => {
    const ids = new Set(PMAY_U2_RECORDS.map((r) => r.id));
    for (const id of CROSS_REFERENCES.coreEligibility.recordIds) expect(ids.has(id), id).toBe(true);
  });
  it('reference only existing records', () => {
    const ids = new Set(PRIORITY_RECORDS.map((r) => r.id));
    for (const s of Object.values(SITUATIONS)) s.records.forEach((id) => expect(ids.has(id)).toBe(true));
    expect(listSituations(SITUATIONS)).toHaveLength(6);
  });
  it('returns guidance with provenance, no decision and no ranking', () => {
    const g = guidanceForSituation(PRIORITY_RECORDS, SITUATIONS, { situation: 'widow_or_single_woman' }, NOW);
    expect(g.decision).toBe('none');
    expect(g.topics.map((t) => t.id)).toContain('pmay-u2-priority-title-and-name');
    expect(g.topics.flatMap((t) => t.facts).every((f) => f.sourceUrl && f.quote)).toBe(true);
    expect(g.disclaimer).toMatch(/not a guarantee/);
  });
  it('rejects unknown situations, extra answers and identifiers', () => {
    expect(() => guidanceForSituation(PRIORITY_RECORDS, SITUATIONS, { situation: 'x' }, NOW)).toThrow(/Unknown/);
    expect(() => guidanceForSituation(PRIORITY_RECORDS, SITUATIONS, { situation: 'scst_minority', caste: 'a' }, NOW)).toThrow(/not accepted/);
    expect(() => guidanceForSituation(PRIORITY_RECORDS, SITUATIONS, { situation: '987654321012' }, NOW)).toThrow(/identifiers/);
  });
  it('withholds stale facts', () => {
    const g = guidanceForSituation(PRIORITY_RECORDS, SITUATIONS, { situation: 'scst_minority' }, new Date('2027-06-01T12:00:00+05:30'));
    expect(g.topics.every((t) => t.facts.length === 0)).toBe(true);
  });
});

describe('printable guide', () => {
  it('prints gaps as unverified, review status and safety notes', () => {
    const text = printableGuide(PRIORITY_RECORDS, NOW, { safetyNotes: SAFETY_NOTES_2448, crossReferences: ['issue 2446 documents'] }).join('\n');
    expect(text).toMatch(/UNVERIFIED/);
    expect(text).toMatch(/awaiting maintainer review/);
    expect(text).toMatch(/never asks for Aadhaar/);
  });
});
