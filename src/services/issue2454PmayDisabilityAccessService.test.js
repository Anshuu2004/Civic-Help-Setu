import { describe, it, expect } from 'vitest';
import { guidanceForSituation, listSituations, printableGuide, findIntegrityProblems, evaluateRecord, checkSourceUrl } from './issue2454PmayDisabilityAccessService.js';
import { DISABILITY_RECORDS, SITUATIONS, CROSS_REFERENCES, SAFETY_NOTES_2454 } from '../data/issue2454PmayDisabilityAccessData.js';
import { PMAY_U2_RECORDS } from '../data/issue2441PmayU2OverviewData.js';

const NOW = new Date('2026-12-08T12:00:00+05:30');
const FACTS = DISABILITY_RECORDS.flatMap((r) => Object.entries(r.facts).map(([k, f]) => [`${r.id}.${k}`, f]));
const rec = (id) => DISABILITY_RECORDS.find((r) => r.id === id);

describe('records', () => {
  it('pass the shared integrity rules', () => {
    expect(findIntegrityProblems(DISABILITY_RECORDS, NOW)).toEqual([]);
  });
  it('are pending_review, never an open window, and carry gaps', () => {
    for (const r of DISABILITY_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.status).toBe('not_applicable');
      expect(r.gaps.length).toBeGreaterThan(0);
    }
  });
  it('have official gov.in sources, locators, short quotes and the verification date', () => {
    expect(FACTS.length).toBeGreaterThanOrEqual(13);
    for (const [id, f] of FACTS) {
      expect(checkSourceUrl(f.sourceUrl).ok, id).toBe(true);
      expect(f.locator.length, id).toBeGreaterThan(5);
      expect(f.quote.split(/\s+/).length, id).toBeLessThanOrEqual(25);
      expect(f.lastVerifiedOn).toBe('2026-12-07');
    }
  });
  it('prints real publication dates only where a date is printed', () => {
    expect(rec('rpwd-reasonable-accommodation').facts.reasonableAccommodation.publishedOn).toBe('2016-12-28');
    expect(rec('rpwd-housing-reservation-and-standards').facts.harmonisedGuidelinesNotified.publishedOn).toBe('2023-06-14');
    expect(rec('pmay-u2-disability-provisions-extra').facts.qualityIncludesRamps.publishedOn).toBeNull();
  });
  it('never claims PMAY-U 2.0 has a 5% disability reservation', () => {
    const r = rec('rpwd-housing-reservation-and-standards');
    expect(r.facts.housingReservationDuty.value).toMatch(/requires the appropriate Government/);
    expect(r.gaps.map((g) => g.note).join(' ')).toMatch(/Do not tell anyone that PMAY-U 2.0 reserves 5%/);
    for (const [, f] of FACTS) expect(f.value).not.toMatch(/PMAY-U 2\.0 reserves/i);
  });
  it('gives no accessibility dimension because the standard document was not read', () => {
    const text = JSON.stringify(DISABILITY_RECORDS);
    expect(text).not.toMatch(/\b1:12\b|\b900 ?mm\b|\b1200 ?mm\b/);
  });
  it('go stale after 90 days', () => {
    expect(evaluateRecord(DISABILITY_RECORDS[0], NOW).status).toBe('verified');
    expect(evaluateRecord(DISABILITY_RECORDS[0], new Date('2027-04-01T12:00:00+05:30')).status).toBe('stale');
  });
});

describe('situations and cross references', () => {
  it('reference only existing records', () => {
    const ids = new Set(DISABILITY_RECORDS.map((r) => r.id));
    for (const s of Object.values(SITUATIONS)) s.records.forEach((id) => expect(ids.has(id)).toBe(true));
    expect(listSituations(SITUATIONS)).toHaveLength(6);
  });
  it('cross-reference, not copy, the PMAY-U overview', () => {
    expect(PMAY_U2_RECORDS.length).toBeGreaterThan(0);
    expect(CROSS_REFERENCES.priorityAndAllotment.recordIds).toContain('pmay-u2-priority-accessibility-allotment');
  });
  it('returns guidance with provenance, no decision and a disclaimer', () => {
    const g = guidanceForSituation(DISABILITY_RECORDS, SITUATIONS, { situation: 'is_there_a_quota' }, NOW);
    expect(g.decision).toBe('none');
    expect(g.topics.flatMap((t) => t.facts).every((f) => f.sourceUrl && f.quote)).toBe(true);
    expect(g.disclaimer).toMatch(/not legal advice/);
  });
  it('rejects unknown situations, extra answers and identifiers', () => {
    expect(() => guidanceForSituation(DISABILITY_RECORDS, SITUATIONS, { situation: 'x' }, NOW)).toThrow(/Unknown/);
    expect(() => guidanceForSituation(DISABILITY_RECORDS, SITUATIONS, { situation: 'proof_needed', udid: 'a' }, NOW)).toThrow(/not accepted/);
    expect(() => guidanceForSituation(DISABILITY_RECORDS, SITUATIONS, { situation: '987654321012' }, NOW)).toThrow(/identifiers/);
  });
  it('withholds stale facts', () => {
    const g = guidanceForSituation(DISABILITY_RECORDS, SITUATIONS, { situation: 'proof_needed' }, new Date('2027-06-01T12:00:00+05:30'));
    expect(g.topics.every((t) => t.facts.length === 0)).toBe(true);
  });
});

describe('printable guide', () => {
  it('prints unverified gaps, review status and safety notes', () => {
    const text = printableGuide(DISABILITY_RECORDS, NOW, { safetyNotes: SAFETY_NOTES_2454, crossReferences: ['issue 2448 priority guide'] }).join('\n');
    expect(text).toMatch(/UNVERIFIED/);
    expect(text).toMatch(/awaiting maintainer review/);
    expect(text).toMatch(/never asks for Aadhaar/);
  });
});
