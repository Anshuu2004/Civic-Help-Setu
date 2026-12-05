import { describe, it, expect } from 'vitest';
import {
  evaluateFact,
  buildChecklist,
  createProgress,
  markStep,
  progressSummary,
  printableChecklist,
  freshnessReport,
  academicYearFor,
  isValidAcademicYear,
  parseDay,
  istDay,
  FACT_STATUS,
  STAGE_IDS,
  MAX_VERIFICATION_AGE_DAYS,
} from './issue2354SchoolToCollegeTransitionService.js';
import { TRANSITION_FACTS, TRANSITION_STAGES } from '../data/issue2354TransitionFacts.js';

// Fixtures marked TEST DATA are not real schemes; they use the placeholder year 2099-00 style and example.gov.in.
const base = {
  id: 'TEST_DATA_fact',
  kind: 'process',
  statement: 'TEST DATA statement',
  issuer: 'TEST DATA issuer',
  sourceUrl: 'https://example.gov.in/doc.pdf',
  publishedOn: '2026-11-01',
  academicYear: null,
  lastVerifiedOn: '2026-12-01',
};
const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2026-12-05');
const byId = (id) => TRANSITION_FACTS.find((f) => f.id === id);

describe('dates and academic year', () => {
  it('parses only real calendar days', () => {
    expect(parseDay('2026-02-28')).toBe('2026-02-28');
    expect(parseDay('2026-02-30')).toBeNull();
    expect(parseDay('30-11-2026')).toBeNull();
    expect(parseDay(null)).toBeNull();
  });
  it('converts to the Indian calendar day across midnight', () => {
    expect(istDay(new Date('2026-12-04T18:29:59.000Z'))).toBe('2026-12-04');
    expect(istDay(new Date('2026-12-04T18:30:00.000Z'))).toBe('2026-12-05');
    expect(() => istDay('nope')).toThrow(TypeError);
  });
  it('labels academic years from 1 June and validates labels', () => {
    expect(academicYearFor('2026-05-31')).toBe('2025-26');
    expect(academicYearFor('2026-06-01')).toBe('2026-27');
    expect(academicYearFor('2099-12-31')).toBe('2099-00');
    expect(isValidAcademicYear('2026-27')).toBe(true);
    expect(isValidAcademicYear('2026-28')).toBe(false);
    expect(isValidAcademicYear('2026')).toBe(false);
  });
});

describe('evaluateFact: showing as current', () => {
  it('shows a dated, recently verified official fact as current', () => {
    const r = evaluateFact(base, NOW);
    expect(r.status).toBe(FACT_STATUS.CURRENT);
    expect(r.showAsCurrent).toBe(true);
  });
  it('rejects a missing or non-https source', () => {
    for (const sourceUrl of [undefined, '', 'http://example.gov.in/x', 'not a url']) {
      const r = evaluateFact({ ...base, sourceUrl }, NOW);
      expect(r.status).toBe(FACT_STATUS.INVALID);
      expect(r.showAsCurrent).toBe(false);
      expect(r.reasons).toContain('source_missing_or_not_https');
    }
  });
  it('rejects non-official hosts including lookalikes', () => {
    for (const sourceUrl of ['https://example.com/x', 'https://fakegov.in/x', 'https://gov.in.evil.com/x']) {
      expect(evaluateFact({ ...base, sourceUrl }, NOW).reasons).toContain('source_not_official_domain');
    }
    expect(evaluateFact({ ...base, sourceUrl: 'https://a.b.nic.in/x' }, NOW).showAsCurrent).toBe(true);
  });
  it('requires statement, issuer and a verified date', () => {
    expect(evaluateFact({ ...base, statement: ' ' }, NOW).reasons).toContain('statement_missing');
    expect(evaluateFact({ ...base, issuer: '' }, NOW).reasons).toContain('issuer_missing');
    expect(evaluateFact({ ...base, lastVerifiedOn: undefined }, NOW).status).toBe(FACT_STATUS.INVALID);
    expect(evaluateFact({ ...base, lastVerifiedOn: '2026-12-06' }, NOW).reasons).toContain('last_verified_in_future');
    expect(evaluateFact(null, NOW).status).toBe(FACT_STATUS.INVALID);
  });
  it('treats a missing publication date as undated, never current', () => {
    const r = evaluateFact({ ...base, publishedOn: null }, NOW);
    expect(r.status).toBe(FACT_STATUS.UNDATED);
    expect(r.showAsCurrent).toBe(false);
    expect(evaluateFact({ ...base, publishedOn: '2026-12-06' }, NOW).reasons).toContain('published_in_future');
    expect(evaluateFact({ ...base, publishedOn: '2026-13-01' }, NOW).status).toBe(FACT_STATUS.INVALID);
  });
  it('marks a fact stale after the verification age limit, with the boundary day still current', () => {
    const f = { ...base, lastVerifiedOn: '2026-11-05' }; // 30 days before 2026-12-05
    expect(MAX_VERIFICATION_AGE_DAYS).toBe(30);
    expect(evaluateFact(f, NOW).status).toBe(FACT_STATUS.CURRENT);
    const next = evaluateFact(f, at('2026-12-06'));
    expect(next.status).toBe(FACT_STATUS.STALE);
    expect(next.showAsCurrent).toBe(false);
    expect(evaluateFact(f, at('2026-12-06'), { maxVerificationAgeDays: 31 }).status).toBe(FACT_STATUS.CURRENT);
  });
  it('never shows an unreviewed fact as current', () => {
    const r = evaluateFact({ ...base, reviewStatus: 'unverified' }, NOW);
    expect(r.status).toBe(FACT_STATUS.UNVERIFIED);
    expect(r.showAsCurrent).toBe(false);
  });
});

describe('evaluateFact: windows and academic years', () => {
  const win = { ...base, kind: 'window', academicYear: '2026-27', closesOn: '2026-12-10' };
  it('is valid through the whole closing day in IST and closed the next day', () => {
    expect(evaluateFact(win, at('2026-12-10', '23:59:59')).status).toBe(FACT_STATUS.CURRENT);
    expect(evaluateFact(win, at('2026-12-10', '23:59:59')).windowState).toBe('open');
    const closed = evaluateFact(win, at('2026-12-11', '00:00:00'));
    expect(closed.status).toBe(FACT_STATUS.CLOSED);
    expect(closed.windowState).toBe('closed');
    expect(closed.showAsCurrent).toBe(false);
  });
  it('uses the Indian day, not UTC, at the boundary', () => {
    // 2026-12-10T19:00Z is already 2026-12-11 00:30 IST
    expect(evaluateFact(win, new Date('2026-12-10T19:00:00Z')).status).toBe(FACT_STATUS.CLOSED);
    expect(evaluateFact(win, new Date('2026-12-10T18:00:00Z')).status).toBe(FACT_STATUS.CURRENT);
  });
  it('reports not_started before the opening day', () => {
    const f = { ...win, opensOn: '2026-12-08' };
    expect(evaluateFact(f, at('2026-12-07')).windowState).toBe('not_started');
    expect(evaluateFact(f, at('2026-12-08')).windowState).toBe('open');
  });
  it('does not read a missing closing day as a deadline or as open-ended current without dates', () => {
    const r = evaluateFact({ ...win, closesOn: null }, NOW);
    expect(r.windowState).toBeNull();
    expect(evaluateFact({ ...win, closesOn: '31-12-2026' }, NOW).status).toBe(FACT_STATUS.INVALID);
  });
  it('separates academic years: a past-year fact is historical', () => {
    const old = { ...base, academicYear: '2025-26' };
    expect(evaluateFact(old, NOW).status).toBe(FACT_STATUS.HISTORICAL);
    expect(evaluateFact(old, NOW, { currentAcademicYear: '2025-26' }).status).toBe(FACT_STATUS.CURRENT);
    expect(evaluateFact({ ...base, academicYear: '2026-29' }, NOW).status).toBe(FACT_STATUS.INVALID);
  });
});

describe('real fact set', () => {
  it('has a source url, issuer, scope and verified date on every fact, and unique ids', () => {
    const ids = new Set();
    for (const f of TRANSITION_FACTS) {
      expect(ids.has(f.id)).toBe(false);
      ids.add(f.id);
      expect(f.sourceUrl.startsWith('https://scholarships.gov.in')).toBe(true);
      expect(f.issuer).toBeTruthy();
      expect(f.scope).toBeTruthy();
      expect(parseDay(f.lastVerifiedOn)).not.toBeNull();
      expect(f.publishedOn === null || parseDay(f.publishedOn) !== null).toBe(true);
      expect(evaluateFact(f, NOW).status).not.toBe(FACT_STATUS.INVALID);
    }
  });
  it('shows only the dated NSP SOP facts as current on the verification day', () => {
    const report = freshnessReport(NOW);
    const current = report.items.filter((i) => i.status === 'current').map((i) => i.id);
    expect(current.sort()).toEqual(TRANSITION_FACTS.filter((f) => f.publishedOn).map((f) => f.id).sort());
    expect(report.counts.undated).toBeGreaterThan(0);
  });
  it('never presents undated scheme facts or portal deadlines as current', () => {
    for (const id of ['csss_fresh_window_2026_27', 'csss_renewal_student_window_2026_27', 'csss_renewal_conditions', 'st_pm_renewal_year_to_year', 'moma_renewal_50_percent']) {
      expect(evaluateFact(byId(id), NOW).showAsCurrent).toBe(false);
    }
  });
  it('keeps every fact out of current once the verification is older than the limit', () => {
    const later = at('2027-01-05'); // 31 days after 2026-12-05
    expect(freshnessReport(later).items.every((i) => i.status !== 'current')).toBe(true);
  });
  it('treats the 2025-26 FAQ facts as historical in 2026-27', () => {
    expect(evaluateFact(byId('csss_renewal_conditions'), NOW).status).toBe(FACT_STATUS.HISTORICAL);
  });
  it('shows the 2026-27 portal windows as closed or not current after their closing day', () => {
    const r = evaluateFact(byId('csss_renewal_student_window_2026_27'), NOW);
    expect(r.windowState).toBe('closed');
    expect(r.showAsCurrent).toBe(false);
    const earlier = { ...byId('csss_renewal_student_window_2026_27'), lastVerifiedOn: '2026-10-01' };
    expect(evaluateFact(earlier, at('2026-10-31')).windowState).toBe('open');
    expect(evaluateFact(byId('csss_renewal_student_window_2026_27'), at('2026-10-31')).status).toBe(FACT_STATUS.INVALID);
  });
});

describe('buildChecklist', () => {
  it('builds every stage and references only known facts', () => {
    const known = new Set(TRANSITION_FACTS.map((f) => f.id));
    for (const stageId of STAGE_IDS) {
      const c = buildChecklist(stageId, NOW);
      expect(c.steps.length).toBeGreaterThan(0);
      for (const s of TRANSITION_STAGES[stageId].steps) s.factIds.forEach((id) => expect(known.has(id)).toBe(true));
    }
    expect(STAGE_IDS).toEqual(['school_to_post_matric', 'class12_to_degree', 'college_year_renewal']);
  });
  it('rejects an unknown stage', () => {
    expect(() => buildChecklist('nursery_to_school', NOW)).toThrow(/Unknown stage/);
  });
  it('holds back the text of facts that are not current', () => {
    const c = buildChecklist('college_year_renewal', NOW);
    for (const step of c.steps) {
      for (const f of step.facts) {
        if (!f.showAsCurrent) {
          expect(f.statement).toBeNull();
          expect(f.statementIfOfficiallyConfirmed).toBeTruthy();
          expect(f.reasons.length).toBeGreaterThan(0);
        } else {
          expect(f.statement).toBeTruthy();
          expect(f.publishedOn).toBeTruthy();
          expect(f.sourceUrl).toBeTruthy();
        }
      }
    }
  });
  it('flags steps with no current fact as needing an official check', () => {
    const c = buildChecklist('college_year_renewal', NOW);
    const conditions = c.steps.find((s) => s.id === 'cr_conditions');
    expect(conditions.needsOfficialCheck).toBe(true);
    const sameScheme = c.steps.find((s) => s.id === 'cr_same_scheme');
    expect(sameScheme.needsOfficialCheck).toBe(false);
  });
  it('marks every step as needing a check when all facts are stale', () => {
    const c = buildChecklist('school_to_post_matric', at('2027-03-01'));
    expect(c.steps.every((s) => s.needsOfficialCheck)).toBe(true);
  });
  it('reports a missing source fact instead of showing it', () => {
    const facts = TRANSITION_FACTS.map((f) => (f.id === 'nsp_fresh_vs_renewal' ? { ...f, sourceUrl: '' } : f));
    const c = buildChecklist('class12_to_degree', NOW, { facts });
    const f = c.steps[0].facts.find((x) => x.id === 'nsp_fresh_vs_renewal');
    expect(f.status).toBe(FACT_STATUS.INVALID);
    expect(f.statement).toBeNull();
    const gone = buildChecklist('class12_to_degree', NOW, { facts: [] });
    expect(gone.steps[0].facts[0].status).toBe('missing');
  });
  it('carries the privacy disclaimer and an IST as-of day', () => {
    const c = buildChecklist('class12_to_degree', new Date('2026-12-04T18:30:00Z'));
    expect(c.asOf).toBe('2026-12-05');
    expect(c.timezone).toBe('Asia/Kolkata');
    expect(c.disclaimer).toMatch(/never asks for Aadhaar/);
  });
});

describe('local progress', () => {
  it('records and clears steps, ignoring duplicates', () => {
    let p = createProgress();
    p = markStep(p, 'class12_to_degree', 'cd_fresh');
    p = markStep(p, 'class12_to_degree', 'cd_fresh');
    expect(progressSummary(p, 'class12_to_degree')).toMatchObject({ done: 1, total: 4 });
    p = markStep(p, 'class12_to_degree', 'cd_fresh', false);
    expect(progressSummary(p, 'class12_to_degree').done).toBe(0);
  });
  it('rejects unknown stages and steps, which is also how free text and identifiers are refused', () => {
    expect(() => markStep(createProgress(), 'nope', 'x')).toThrow(/Unknown stage/);
    expect(() => markStep(createProgress(), 'class12_to_degree', 'cd_nope')).toThrow(/Unknown step/);
    expect(() => markStep(createProgress(), 'class12_to_degree', '123412341234')).toThrow(/Unknown step/);
    expect(() => markStep(createProgress(), 'class12_to_degree', 'sp_note_scheme')).toThrow(/Unknown step/);
  });
  it('keeps progress per stage and does not leak between stages or inflate counts', () => {
    let p = markStep(createProgress(), 'class12_to_degree', 'cd_fresh');
    p = markStep(p, 'college_year_renewal', 'cr_missed');
    expect(progressSummary(p, 'class12_to_degree').done).toBe(0);
    expect(progressSummary(p, 'college_year_renewal').done).toBe(1);
    expect(progressSummary({ stageId: 'class12_to_degree', done: ['cd_fresh', 'old_removed_step'] }, 'class12_to_degree').done).toBe(1);
    expect(progressSummary(null, 'class12_to_degree')).toMatchObject({ done: 0, total: 4 });
  });
  it('stores nothing but stage and step ids', () => {
    const p = markStep(createProgress(), 'school_to_post_matric', 'sp_window');
    expect(Object.keys(p).sort()).toEqual(['done', 'stageId']);
  });
});

describe('printable output and content safety', () => {
  it('prints current facts with provenance and held-back facts as needing a check', () => {
    const text = printableChecklist(buildChecklist('school_to_post_matric', NOW));
    expect(text).toContain('published 2019-07-24');
    expect(text).toContain('verified 2026-12-05');
    expect(text).toContain('https://scholarships.gov.in/public/FAQ/NSP_SOP.pdf');
    expect(text).toContain('Not confirmed as current (undated');
    expect(text).not.toMatch(/Rs 2\.50 lakh/);
  });
  it('prints no stale statement text at all', () => {
    const text = printableChecklist(buildChecklist('school_to_post_matric', at('2027-03-01')));
    expect(text).not.toContain('NSP calls a student');
    expect(text).toContain('Not confirmed as current (stale');
  });
  it('does not describe any programme as a cash scholarship beyond what the source says, and invents no amounts', () => {
    const moneyOrContact = /(?:Rs\.?\s?\d[\d,]*)|(?:\b\d{10}\b)|@|(?:\b0\d{2,4}-\d{6,8}\b)/;
    const allowedMoney = new Set(['st_pm_entry_conditions']);
    for (const f of TRANSITION_FACTS) {
      if (allowedMoney.has(f.id)) continue;
      expect(f.statement).not.toMatch(moneyOrContact);
    }
  });
  it('never asks for sensitive identifiers in its own guidance text', () => {
    for (const stage of Object.values(TRANSITION_STAGES)) {
      for (const s of stage.steps) expect(`${s.title} ${s.action}`).not.toMatch(/enter your (aadhaar|otp|password|bank)/i);
    }
  });
});
