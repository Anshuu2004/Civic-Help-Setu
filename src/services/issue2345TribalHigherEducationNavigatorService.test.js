import { describe, it, expect } from 'vitest';
import {
  FACT_STATUS,
  WINDOW_STATE,
  MAX_VERIFICATION_AGE_DAYS,
  academicYearOf,
  applyReviewedChange,
  evaluateFact,
  evaluateScheme,
  findSensitiveIdentifiers,
  istDay,
  parseDay,
  printableChecklist,
  suggestPathways,
  windowState,
} from './issue2345TribalHigherEducationNavigatorService.js';
import { TRIBAL_HE_SCHEMES, TRIBAL_HE_WINDOWS } from '../data/tribalHigherEducationData.js';

// TEST DATA ONLY for the fixtures below. The real records are exercised separately from the data file.
const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const FACT = Object.freeze({
  id: 't1', label: 'TEST DATA', value: 'Test data value', sourceUrl: 'https://example.gov.in/test-data',
  publishedOn: '2099-01-01', publishedNote: null, lastVerifiedOn: '2099-01-10', status: 'verified',
});
const NOW = at('2099-01-15');
const byId = (id) => TRIBAL_HE_SCHEMES.find((s) => s.id === id);
const fs = (over, now = NOW, opts) => evaluateFact({ ...FACT, ...over }, now, opts).status;
const WIN = Object.freeze({
  schemeId: 's1', academicYear: '2099-00', opensOn: '2099-02-01', closesOn: '2099-02-28',
  noticeUrl: 'https://example.gov.in/test-data/notice', publishedOn: '2099-01-05', lastVerifiedOn: '2099-01-10',
});

describe('dates', () => {
  it('parses only real calendar days', () => {
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('2099-1-1')).toBeNull();
    expect(parseDay(20990101)).toBeNull();
  });
  it('uses the Indian calendar day', () => {
    expect(istDay(new Date('2099-01-14T19:00:00Z'))).toBe('2099-01-15');
    expect(istDay(new Date('2099-01-14T18:29:59Z'))).toBe('2099-01-14');
    expect(() => istDay('nope')).toThrow();
  });
  it('rolls the academic year over on 1 June', () => {
    expect(academicYearOf('2026-05-31')).toBe('2025-26');
    expect(academicYearOf('2026-06-01')).toBe('2026-27');
    expect(academicYearOf('2099-12-31')).toBe('2099-00');
  });
});

describe('fact freshness and provenance', () => {
  it('shows a sourced, verified, recent fact as current', () => {
    expect(fs({})).toBe(FACT_STATUS.CURRENT);
  });
  it('withholds a fact with a missing or non-https source', () => {
    expect(fs({ sourceUrl: null })).toBe(FACT_STATUS.NO_SOURCE);
    expect(fs({ sourceUrl: '' })).toBe(FACT_STATUS.NO_SOURCE);
    expect(fs({ sourceUrl: 'http://example.gov.in/x' })).toBe(FACT_STATUS.NO_SOURCE);
    expect(fs({ sourceUrl: 'not a url' })).toBe(FACT_STATUS.NO_SOURCE);
  });
  it('never shows unverified facts as current, with the reason', () => {
    const r = evaluateFact({ ...FACT, status: 'unverified', unverifiedReason: 'old guideline' }, NOW);
    expect(r.showAsCurrent).toBe(false);
    expect(r.reasons).toContain('old guideline');
  });
  it('rejects missing, malformed or future verification dates', () => {
    expect(fs({ lastVerifiedOn: null })).toBe(FACT_STATUS.UNVERIFIED);
    expect(fs({ lastVerifiedOn: '2099-02-30' })).toBe(FACT_STATUS.UNVERIFIED);
    expect(fs({ lastVerifiedOn: '2099-01-16' })).toBe(FACT_STATUS.UNVERIFIED);
  });
  it('requires a publication date or an explanatory note', () => {
    expect(fs({ publishedOn: null, publishedNote: null })).toBe(FACT_STATUS.UNVERIFIED);
    const r = evaluateFact({ ...FACT, publishedOn: null, publishedNote: 'Source states no date.' }, NOW);
    expect(r.status).toBe(FACT_STATUS.CURRENT);
    expect(r.warnings[0]).toMatch(/not stated/);
  });
  it('rejects a publication date after verification or in the future', () => {
    expect(fs({ publishedOn: '2099-01-11' })).toBe(FACT_STATUS.UNVERIFIED);
    expect(fs({ publishedOn: '2099-03-01', lastVerifiedOn: '2099-03-02' })).toBe(FACT_STATUS.UNVERIFIED);
  });
  it('flips from current to stale exactly after the age limit', () => {
    const last = at('2099-01-10');
    const edge = new Date(last.getTime() + MAX_VERIFICATION_AGE_DAYS * 86400000);
    const over = new Date(last.getTime() + (MAX_VERIFICATION_AGE_DAYS + 1) * 86400000);
    expect(fs({}, edge)).toBe(FACT_STATUS.CURRENT);
    expect(fs({}, over)).toBe(FACT_STATUS.STALE);
  });
  it('flags conflicting official documents as a warning', () => {
    expect(evaluateFact({ ...FACT, conflict: true }, NOW).warnings.join()).toMatch(/disagree/);
  });
});

describe('academic-year transitions', () => {
  const period = { fromAcademicYear: '2021-22', toAcademicYear: '2025-26' };
  it('accepts years inside the guideline period and refuses years after it', () => {
    expect(fs({}, NOW, { academicYear: '2025-26', guidelinePeriod: period })).toBe(FACT_STATUS.CURRENT);
    expect(fs({}, NOW, { academicYear: '2021-22', guidelinePeriod: period })).toBe(FACT_STATUS.CURRENT);
    expect(fs({}, NOW, { academicYear: '2026-27', guidelinePeriod: period })).toBe(FACT_STATUS.NOT_APPLICABLE_YEAR);
    expect(fs({}, NOW, { academicYear: '2020-21', guidelinePeriod: period })).toBe(FACT_STATUS.NOT_APPLICABLE_YEAR);
    expect(fs({}, NOW, { academicYear: 'bad', guidelinePeriod: period })).toBe(FACT_STATUS.NOT_APPLICABLE_YEAR);
  });
});

describe('application windows', () => {
  const state = (windows, now) => windowState('s1', '2099-00', now, { windows }).state;
  it('is not announced when no dated notice exists', () => {
    expect(state([], NOW)).toBe(WINDOW_STATE.NOT_ANNOUNCED);
    expect(windowState('s1', '2098-99', NOW, { windows: [WIN] }).state).toBe(WINDOW_STATE.NOT_ANNOUNCED);
  });
  it('is upcoming, open (inclusive of both ends) and closed', () => {
    expect(state([WIN], at('2099-01-31', '23:59:59'))).toBe(WINDOW_STATE.UPCOMING);
    expect(state([WIN], at('2099-02-01', '00:00:00'))).toBe(WINDOW_STATE.OPEN);
    expect(state([WIN], at('2099-02-28', '23:59:59'))).toBe(WINDOW_STATE.OPEN);
    expect(state([WIN], at('2099-03-01', '00:00:00'))).toBe(WINDOW_STATE.CLOSED);
  });
  it('treats a later notice as an extension', () => {
    const ext = { ...WIN, closesOn: '2099-03-15', publishedOn: '2099-02-20', lastVerifiedOn: '2099-02-21' };
    const now = at('2099-03-05');
    expect(state([WIN], now)).toBe(WINDOW_STATE.CLOSED);
    expect(state([WIN, ext], now)).toBe(WINDOW_STATE.OPEN);
    expect(windowState('s1', '2099-00', now, { windows: [WIN, ext] }).extended).toBe(true);
  });
  it('refuses to show dates without a source, publication date or recent verification', () => {
    expect(state([{ ...WIN, noticeUrl: null }], NOW)).toBe(WINDOW_STATE.UNVERIFIED);
    expect(state([{ ...WIN, noticeUrl: 'http://example.gov.in/x' }], NOW)).toBe(WINDOW_STATE.UNVERIFIED);
    expect(state([{ ...WIN, publishedOn: null }], NOW)).toBe(WINDOW_STATE.UNVERIFIED);
    expect(state([{ ...WIN, lastVerifiedOn: '2098-01-01' }], NOW)).toBe(WINDOW_STATE.UNVERIFIED);
    expect(state([{ ...WIN, opensOn: '2099-03-01', closesOn: '2099-02-01' }], NOW)).toBe(WINDOW_STATE.UNVERIFIED);
  });
  it('ships with no invented windows', () => {
    expect(TRIBAL_HE_WINDOWS).toHaveLength(0);
    expect(windowState('mota_national_fellowship_scholarship', '2026-27', at('2026-12-06')).state).toBe(WINDOW_STATE.NOT_ANNOUNCED);
  });
});

describe('real records', () => {
  const scheme = byId('mota_national_fellowship_scholarship');
  const nowReal = at('2026-12-06');
  it('every verified fact has an https source and a last-verified date', () => {
    for (const s of TRIBAL_HE_SCHEMES) {
      for (const f of s.facts) {
        if (f.status === 'verified') {
          expect(f.sourceUrl).toMatch(/^https:\/\//);
          expect(parseDay(f.lastVerifiedOn)).not.toBeNull();
          expect(f.publishedOn !== null || Boolean(f.publishedNote)).toBe(true);
        }
      }
    }
  });
  it('withholds fellowship rules and coaching from current output', () => {
    const ev = evaluateScheme(scheme, nowReal, { academicYear: '2025-26' });
    const withheld = ev.withheld.map((w) => w.fact.id);
    expect(withheld).toEqual(expect.arrayContaining(['fellowship_eligibility', 'fellowship_tenure']));
    const coaching = evaluateScheme(byId('mota_coaching_and_other_pathways'), nowReal);
    expect(coaching.current).toHaveLength(0);
  });
  it('does not present 2021-26 guideline facts as current for 2026-27', () => {
    const ev = evaluateScheme(scheme, nowReal, { academicYear: '2026-27' });
    expect(ev.current).toHaveLength(0);
  });
  it('shows them for 2025-26 while fresh, and as stale a year later', () => {
    expect(evaluateScheme(scheme, nowReal, { academicYear: '2025-26' }).current.length).toBeGreaterThan(5);
    const later = evaluateScheme(scheme, at('2027-06-01'), { academicYear: '2025-26' });
    expect(later.current).toHaveLength(0);
    expect(later.withheld.some((w) => w.evaluation.status === FACT_STATUS.STALE)).toBe(true);
  });
  it('covers post-matric and overseas schemes with sources and flags the old coaching document unverified', () => {
    expect(TRIBAL_HE_SCHEMES.length).toBeGreaterThanOrEqual(4);
    const pms = evaluateScheme(byId('mota_post_matric_scholarship_st'), nowReal, { academicYear: '2026-27' });
    expect(pms.current.map((c) => c.fact.id)).toContain('pms_stipend_group_i');
    const timeline = byId('mota_post_matric_scholarship_st').facts.find((f) => f.id === 'pms_timeline');
    expect(timeline.suggestiveOnly).toBe(true);
    const nos = evaluateScheme(byId('mota_national_overseas_scholarship_st'), nowReal, { academicYear: '2026-27' });
    expect(nos.current).toHaveLength(0);
    expect(evaluateScheme(byId('mota_national_overseas_scholarship_st'), nowReal, { academicYear: '2025-26' }).withheld.map((w) => w.fact.id)).toContain('nos_amendment');
    const coach = byId('mota_coaching_and_other_pathways').facts[0];
    expect(evaluateFact(coach, nowReal).showAsCurrent).toBe(false);
  });
  it('flags the 252 vs 265 institution conflict', () => {
    const f = scheme.facts.find((x) => x.id === 'scholarship_institutes');
    expect(f.conflict).toBe(true);
  });
  it('prints a checklist with sources and the withheld reasons', () => {
    const text = printableChecklist(scheme, nowReal, { academicYear: '2025-26' });
    expect(text).toMatch(/Source: https:\/\/scholarships\.gov\.in/);
    expect(text).toMatch(/Not shown as current/);
    expect(text).toMatch(/Indicative information only/);
  });
});

describe('indicative navigator', () => {
  const now = at('2026-12-06');
  const pick = (a, p) => suggestPathways(a, now).pathways.find((x) => x.pathway === p);
  it('never returns an eligibility decision and always lists coaching as not verified', () => {
    const r = suggestPathways({ studyLevel: 'graduate', institutionStatus: 'on_ministry_list', admissionRoute: 'merit' }, now);
    expect(r.indicative).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/\beligible\b.*\byou are\b/i);
    expect(pick({ studyLevel: 'graduate' }, 'coaching').fit).toBe('not_verified');
    expect(pick({ studyLevel: 'graduate', institutionStatus: 'on_ministry_list', admissionRoute: 'merit' }, 'scholarship').fit).toBe('worth_reading');
  });
  it('handles unsure answers, off-list institutions and management quota', () => {
    expect(pick({ studyLevel: 'postgraduate' }, 'scholarship').fit).toBe('check_details');
    expect(pick({ studyLevel: 'graduate', institutionStatus: 'not_on_ministry_list' }, 'scholarship').fit).toBe('does_not_match');
    expect(pick({ studyLevel: 'graduate', admissionRoute: 'management_quota' }, 'scholarship').fit).toBe('does_not_match');
  });
  it('points non-listed institutions to the State-run post-matric scheme and postgraduates to overseas as a check only', () => {
    expect(pick({ studyLevel: 'graduate', institutionStatus: 'not_on_ministry_list' }, 'post_matric_st').fit).toBe('check_details');
    expect(pick({ studyLevel: 'graduate', institutionStatus: 'on_ministry_list' }, 'post_matric_st')).toBeUndefined();
    expect(pick({ studyLevel: 'postgraduate' }, 'overseas').fit).toBe('check_details');
    expect(pick({ studyLevel: 'graduate' }, 'overseas')).toBeUndefined();
  });
  it('treats part-time and distance modes as not matching the fellowship and unknown for scholarship', () => {
    expect(pick({ studyLevel: 'mphil_phd', courseMode: 'part_time' }, 'fellowship').fit).toBe('does_not_match');
    expect(pick({ studyLevel: 'mphil_phd', courseMode: 'distance_online' }, 'fellowship').fit).toBe('does_not_match');
    expect(pick({ studyLevel: 'mphil_phd', courseMode: 'regular_full_time' }, 'fellowship').fit).toBe('worth_reading');
    expect(pick({ studyLevel: 'mphil_phd' }, 'fellowship').fit).toBe('check_details');
    const r = suggestPathways({ studyLevel: 'graduate', courseMode: 'distance_online' }, now);
    expect(r.notes.join(' ')).toMatch(/part-time or distance/);
  });
  it('says other study levels are outside the recorded pathways', () => {
    const r = suggestPathways({ studyLevel: 'other' }, now);
    expect(r.pathways.map((p) => p.pathway)).toEqual(['coaching']);
  });
  it('refuses sensitive, unknown or malformed answers', () => {
    expect(() => suggestPathways({ studyLevel: 'graduate', aadhaar: '1234 5678 9012' }, now)).toThrow(/not allowed/);
    expect(() => suggestPathways({ studyLevel: '123456789012' }, now)).toThrow(/sensitive/);
    expect(() => suggestPathways({ studyLevel: 'doctor' }, now)).toThrow(/Unknown value/);
    expect(() => suggestPathways(null, now)).toThrow();
  });
  it('warns against sharing credentials and paying agents', () => {
    expect(suggestPathways({}, now).notes.join(' ')).toMatch(/never pay an agent/i);
  });
  it('detects sensitive identifiers', () => {
    expect(findSensitiveIdentifiers('1234 5678 9012')).toContain('aadhaar_like');
    expect(findSensitiveIdentifiers('OTP 482913')).toContain('otp_or_password');
    expect(findSensitiveIdentifiers('plain text')).toEqual([]);
    expect(findSensitiveIdentifiers(5)).toEqual([]);
  });
});

describe('human-reviewed change', () => {
  const scheme = byId('mota_national_fellowship_scholarship');
  const change = { factId: 'fellowship_tenure', fields: { status: 'verified' }, proposer: 'editor-1', reviewer: 'reviewer-1', note: 'checked' };
  it('applies an approved change, keeps history and does not mutate the input', () => {
    const next = applyReviewedChange(scheme, change, { now: at('2026-12-06') });
    expect(next.facts.find((f) => f.id === 'fellowship_tenure').status).toBe('verified');
    expect(scheme.facts.find((f) => f.id === 'fellowship_tenure').status).toBe('unverified');
    const last = next.changeHistory.at(-1);
    expect(last.changed[0]).toEqual({ field: 'status', before: 'unverified', after: 'verified' });
    expect(last.reviewer).toBe('reviewer-1');
  });
  it('refuses self-review, missing note, unknown fact and disallowed fields', () => {
    const now = at('2026-12-06');
    expect(() => applyReviewedChange(scheme, { ...change, reviewer: 'editor-1' }, { now })).toThrow(/different person/);
    expect(() => applyReviewedChange(scheme, { ...change, note: ' ' }, { now })).toThrow(/note/);
    expect(() => applyReviewedChange(scheme, { ...change, factId: 'nope' }, { now })).toThrow(/Unknown fact/);
    expect(() => applyReviewedChange(scheme, { ...change, fields: { id: 'x' } }, { now })).toThrow(/not allowed/);
    expect(() => applyReviewedChange(scheme, { ...change, fields: { value: 'send OTP 123456' } }, { now })).toThrow(/sensitive/);
  });
});
