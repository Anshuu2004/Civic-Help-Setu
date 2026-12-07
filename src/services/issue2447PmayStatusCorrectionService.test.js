import { describe, it, expect } from 'vitest';
import { guidanceForSituation, listSituations, printableGuide, findIntegrityProblems, evaluateRecord } from './issue2447PmayStatusCorrectionService.js';
import { STATUS_RECORDS, SITUATIONS, SAFETY_NOTES_2447, REFERENCE_HELP, TRACK_URL } from '../data/issue2447PmayStatusCorrectionData.js';
import { GRIEVANCE_RECORDS } from '../data/issue2460PmayGrievanceData.js';

const NOW = new Date('2026-12-08T12:00:00+05:30');
const FACTS = STATUS_RECORDS.flatMap((r) => Object.entries(r.facts).map(([k, f]) => [`${r.id}.${k}`, f]));

describe('records', () => {
  it('pass the shared integrity rules with no problems', () => {
    expect(findIntegrityProblems(STATUS_RECORDS, NOW)).toEqual([]);
  });
  it('are all pending_review and never an open window', () => {
    for (const r of STATUS_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.status).toBe('not_applicable');
      expect(r.application.opensOn).toBeNull();
    }
  });
  it('carry official-domain sources, a locator, a short quote and the verification date', () => {
    expect(FACTS.length).toBeGreaterThanOrEqual(25);
    for (const [id, f] of FACTS) {
      expect(f.sourceUrl, id).toMatch(/^https:\/\/pmaymis\.gov\.in\//);
      expect(f.locator.length, id).toBeGreaterThan(5);
      expect(f.quote.split(/\s+/).length, id).toBeLessThanOrEqual(25);
      expect(f.lastVerifiedOn).toBe('2026-12-07');
    }
  });
  it('become stale, not current, after 90 days', () => {
    const later = new Date('2027-04-01T12:00:00+05:30');
    expect(evaluateRecord(STATUS_RECORDS[0], later).status).toBe('stale');
    expect(evaluateRecord(STATUS_RECORDS[0], NOW).status).toBe('verified');
  });
  it('record unverified gaps rather than inventing processing times', () => {
    for (const r of STATUS_RECORDS) expect(r.gaps.length).toBeGreaterThan(0);
    const track = STATUS_RECORDS.find((r) => r.id === 'pmay-u2-status-tracking');
    expect(track.timelines).toEqual({});
    expect(track.facts.trackLink.value).toContain(TRACK_URL);
  });
});

describe('situations', () => {
  it('reference only existing records and existing #2460 grievance levels', () => {
    const ids = new Set(STATUS_RECORDS.map((r) => r.id));
    const levels = new Set(GRIEVANCE_RECORDS.map((r) => r.id));
    for (const [k, s] of Object.entries(SITUATIONS)) {
      s.records.forEach((id) => expect(ids.has(id), `${k}:${id}`).toBe(true));
      s.grievanceLevels.forEach((id) => expect(levels.has(id), `${k}:${id}`).toBe(true));
    }
    expect(listSituations(SITUATIONS)).toHaveLength(6);
  });
  it('returns guidance with provenance and no decision', () => {
    const g = guidanceForSituation(STATUS_RECORDS, SITUATIONS, { situation: 'rejected' }, NOW);
    expect(g.decision).toBe('none');
    expect(g.topics.map((t) => t.id)).toContain('pmay-u2-correction-path');
    expect(g.escalationLevelIds).toContain('pmay-u2-state-mission');
    expect(g.topics.flatMap((t) => t.facts).every((f) => f.sourceUrl && f.locator && f.quote)).toBe(true);
    expect(g.disclaimer).toMatch(/cannot say whether/);
  });
  it('rejects unknown situations, extra answers and identifiers', () => {
    expect(() => guidanceForSituation(STATUS_RECORDS, SITUATIONS, { situation: 'nope' }, NOW)).toThrow(/Unknown/);
    expect(() => guidanceForSituation(STATUS_RECORDS, SITUATIONS, { situation: 'rejected', aadhaar: '1' }, NOW)).toThrow(/not accepted/);
    expect(() => guidanceForSituation(STATUS_RECORDS, SITUATIONS, { situation: '123456789012' }, NOW)).toThrow(/identifiers/);
    expect(() => guidanceForSituation(STATUS_RECORDS, SITUATIONS, { situation: 'my otp' }, NOW)).toThrow(/identifiers/);
  });
  it('withholds stale facts from guidance', () => {
    const g = guidanceForSituation(STATUS_RECORDS, SITUATIONS, { situation: 'rejected' }, new Date('2027-06-01T12:00:00+05:30'));
    expect(g.topics.every((t) => t.facts.length === 0 && t.status === 'stale')).toBe(true);
  });
});

describe('printable guide and safety', () => {
  it('prints sources, marks gaps unverified and carries safety notes', () => {
    const lines = printableGuide(STATUS_RECORDS, NOW, { safetyNotes: SAFETY_NOTES_2447, referenceHelp: REFERENCE_HELP });
    const text = lines.join('\n');
    expect(text).toMatch(/UNVERIFIED/);
    expect(text).toMatch(/awaiting maintainer review/);
    expect(text).toMatch(/never asks for Aadhaar/);
    expect(text).toMatch(/2460/);
  });
});
