import { describe, it, expect } from 'vitest';
import { SCHOLARSHIP_DIRECTORY } from '../data/scholarshipDirectoryData.js';
import {
  GUIDE_STATUS,
  MAX_VERIFICATION_AGE_DAYS,
  buildGuide,
  diffRecords,
  evaluateRecord,
  findSensitiveIdentifiers,
  isOfficialHttpsUrl,
  istDay,
  parseDay,
  printableGuide,
  recordsFromDirectory,
  resolveEntryYear,
} from './issue2340CourseModeScholarshipGuide.js';

// TEST DATA ONLY: placeholder scheme, year 2099-00 and host example.gov.in. Not a real scheme, rule or contact.
const REC = Object.freeze({
  id: 'test:diploma', schemeId: 'test', schemeName: 'TEST DATA scheme', courseMode: 'diploma', entryPoint: 'any',
  benefitKind: 'scholarship', statement: 'Test data statement.', academicYear: '2099-00',
  provenance: { sourceUrl: 'https://example.gov.in/test', publishedOn: '2099-01-01', lastVerifiedOn: '2099-01-10', status: 'official-verified' },
  version: 1, changeLog: [],
});
const at = (day, t = '12:00:00') => new Date(`${day}T${t}+05:30`);
const NOW = at('2099-01-15');
const clone = (o) => JSON.parse(JSON.stringify(o));
const ANS = { courseMode: 'diploma', entryPoint: 'first_year', durationYears: 3, yearOfStudy: 1 };

describe('dates', () => {
  it('parses only real calendar days', () => {
    expect(parseDay('2096-02-29')).toBe('2096-02-29');
    expect(parseDay('2099-02-29')).toBeNull();
    expect(parseDay('2099-1-1')).toBeNull();
  });
  it('uses the India day, not UTC', () => {
    expect(istDay(new Date('2099-01-14T19:00:00Z'))).toBe('2099-01-15');
    expect(() => istDay('nope')).toThrow(TypeError);
  });
});

describe('evaluateRecord', () => {
  it('shows a verified, fresh, sourced record as current', () => {
    expect(evaluateRecord(REC, NOW)).toMatchObject({ status: GUIDE_STATUS.CURRENT, showAsCurrent: true });
  });
  it('is current on the last allowed day and stale the day after', () => {
    const last = at('2099-04-10'); // 90 days after 2099-01-10
    expect(evaluateRecord(REC, last).status).toBe('current');
    expect(evaluateRecord(REC, at('2099-04-11')).status).toBe('stale');
    expect(MAX_VERIFICATION_AGE_DAYS).toBe(90);
  });
  it('honours a custom freshness window', () => {
    expect(evaluateRecord(REC, NOW, { maxVerificationAgeDays: 2 }).status).toBe('stale');
  });
  it('never shows a record with a missing or non-official source', () => {
    const noSrc = clone(REC); delete noSrc.provenance.sourceUrl;
    expect(evaluateRecord(noSrc, NOW)).toMatchObject({ status: 'invalid', showAsCurrent: false });
    expect(evaluateRecord(noSrc, NOW).reasons).toContain('missing_source');
    for (const bad of ['http://example.gov.in/x', 'https://fakegov.in/x', 'https://gov.in.evil.com/x', 'https://a@example.gov.in/x']) {
      const r = clone(REC); r.provenance.sourceUrl = bad;
      expect(evaluateRecord(r, NOW).showAsCurrent).toBe(false);
    }
  });
  it('rejects missing, future and out-of-order dates', () => {
    const a = clone(REC); delete a.provenance.publishedOn;
    expect(evaluateRecord(a, NOW).reasons).toContain('missing_or_bad_published_date');
    const b = clone(REC); b.provenance.lastVerifiedOn = '2099-01-16';
    expect(evaluateRecord(b, NOW).reasons).toContain('verified_in_future');
    const c = clone(REC); c.provenance.publishedOn = '2099-01-20'; c.provenance.lastVerifiedOn = '2099-01-10';
    expect(evaluateRecord(c, at('2099-02-01')).reasons).toContain('verified_before_published');
  });
  it('does not show unverified records as current', () => {
    const r = clone(REC); r.provenance.status = 'unverified';
    expect(evaluateRecord(r, NOW)).toMatchObject({ status: 'unverified', showAsCurrent: false });
  });
  it('rejects unknown modes and benefit kinds, and sensitive text', () => {
    const a = clone(REC); a.courseMode = 'phd';
    const b = clone(REC); b.benefitKind = 'grant';
    const c = clone(REC); c.statement = 'Call 9876543210';
    expect(evaluateRecord(a, NOW).reasons).toContain('unknown_course_mode');
    expect(evaluateRecord(b, NOW).reasons).toContain('unknown_benefit_kind');
    expect(evaluateRecord(c, NOW).reasons).toContain('sensitive_text');
  });
  it('handles a missing record', () => {
    expect(evaluateRecord(null, NOW).status).toBe('invalid');
  });
});

describe('official links and sensitive data', () => {
  it('accepts subdomains of official domains only', () => {
    expect(isOfficialHttpsUrl('https://scholarships.gov.in')).toBe(true);
    expect(isOfficialHttpsUrl('https://notgov.in')).toBe(false);
  });
  it('detects identifiers', () => {
    expect(findSensitiveIdentifiers('1234 5678 9012')).toContain('aadhaar_like');
    expect(findSensitiveIdentifiers('otp: 123456')).toContain('otp_or_password');
    expect(findSensitiveIdentifiers('plain text')).toEqual([]);
  });
});

describe('resolveEntryYear', () => {
  it('treats year 1 of a first-year entrant as a fresh application check', () => {
    expect(resolveEntryYear(ANS)).toMatchObject({ programmeYear: 1, yearsRemaining: 3, likelyStage: 'fresh_application', ruleStatus: 'check_scheme_guidelines' });
  });
  it('flags the lateral entry year without deciding fresh vs renewal', () => {
    const r = resolveEntryYear({ courseMode: 'lateral_entry', entryPoint: 'lateral_second_year', durationYears: 4, yearOfStudy: 2 });
    expect(r).toMatchObject({ yearsRemaining: 3, isFirstYearAtThisInstitution: true, likelyStage: 'entry_year_check_fresh_vs_renewal' });
  });
  it('treats later years as continuation checks, including the final year', () => {
    expect(resolveEntryYear({ ...ANS, yearOfStudy: 3 })).toMatchObject({ likelyStage: 'continuation_check', yearsRemaining: 1 });
  });
  it('rejects impossible combinations', () => {
    expect(() => resolveEntryYear({ ...ANS, yearOfStudy: 4 })).toThrow();
    expect(() => resolveEntryYear({ ...ANS, yearOfStudy: 0 })).toThrow();
    expect(() => resolveEntryYear({ ...ANS, durationYears: 2.5 })).toThrow();
    expect(() => resolveEntryYear({ ...ANS, courseMode: 'x' })).toThrow();
    expect(() => resolveEntryYear({ ...ANS, entryPoint: 'x' })).toThrow();
    expect(() => resolveEntryYear({ courseMode: 'lateral_entry', entryPoint: 'first_year', durationYears: 3, yearOfStudy: 1 })).toThrow();
    expect(() => resolveEntryYear({ ...ANS, entryPoint: 'lateral_second_year', yearOfStudy: 1 })).toThrow();
  });
});

describe('buildGuide', () => {
  it('lists current records for the matching mode only', () => {
    const other = { ...clone(REC), id: 'test:int', courseMode: 'integrated' };
    const g = buildGuide([REC, other], ANS, NOW);
    expect(g.shown.map((i) => i.id)).toEqual(['test:diploma']);
    expect(g.notAnnounced).toBeNull();
  });
  it('separates stale and withheld records and says not announced when nothing is current', () => {
    const bad = { ...clone(REC), id: 'bad' }; delete bad.provenance.sourceUrl;
    const g = buildGuide([REC, bad], ANS, at('2099-06-01'));
    expect(g.shown).toHaveLength(0);
    expect(g.history.map((i) => i.id)).toEqual(['test:diploma']);
    expect(g.withheld.map((i) => i.id)).toEqual(['bad']);
    expect(g.notAnnounced.message).toMatch(/nothing is assumed/);
  });
  it('filters by entry point and keeps lateral entry separate', () => {
    const lat = { ...clone(REC), id: 'lat', courseMode: 'lateral_entry', entryPoint: 'lateral_second_year' };
    const a = { courseMode: 'lateral_entry', entryPoint: 'lateral_second_year', durationYears: 4, yearOfStudy: 2 };
    expect(buildGuide([REC, lat], a, NOW).shown.map((i) => i.id)).toEqual(['lat']);
    const firstOnly = { ...clone(REC), entryPoint: 'first_year' };
    expect(buildGuide([firstOnly], { ...ANS, entryPoint: 'later_year', yearOfStudy: 2 }, NOW).notAnnounced).not.toBeNull();
  });
  it('reports not announced when there are no records at all', () => {
    expect(buildGuide([], ANS, NOW).notAnnounced).not.toBeNull();
  });
  it('refuses extra answer keys and identifier-like values', () => {
    expect(() => buildGuide([REC], { ...ANS, aadhaar: '1' }, NOW)).toThrow(/not accepted/);
    expect(() => buildGuide([REC], { ...ANS, courseMode: 'diploma 123456789012' }, NOW)).toThrow();
  });
  it('treats a year transition as a new freshness check', () => {
    expect(buildGuide([REC], ANS, at('2099-04-10')).shown).toHaveLength(1);
    expect(buildGuide([REC], ANS, at('2099-04-11')).shown).toHaveLength(0);
  });
});

describe('directory import', () => {
  it('derives diploma and integrated records from repo data and withholds them until a published date is supplied', () => {
    const recs = recordsFromDirectory(SCHOLARSHIP_DIRECTORY);
    expect(recs.some((r) => r.courseMode === 'diploma')).toBe(true);
    expect(recs.some((r) => r.courseMode === 'integrated')).toBe(true);
    for (const r of recs) expect(evaluateRecord(r, at('2026-04-01'))).toMatchObject({ showAsCurrent: false, status: 'invalid' });
  });
  it('shows a repo-recorded record once an editor supplies dates, and marks it stale later', () => {
    const recs = recordsFromDirectory(SCHOLARSHIP_DIRECTORY, {
      publishedOnBySchemeId: { sch_post_matric_sc_st: '2026-01-01' }, academicYearBySchemeId: { sch_post_matric_sc_st: '2026-27' },
    });
    const r = recs.find((x) => x.schemeId === 'sch_post_matric_sc_st');
    expect(evaluateRecord(r, at('2026-04-01')).status).toBe('current');
    expect(evaluateRecord(r, at('2026-12-05')).status).toBe('stale');
    expect(r.statement).toMatch(/not recorded/);
  });
  it('does not invent lateral-entry records', () => {
    expect(recordsFromDirectory(SCHOLARSHIP_DIRECTORY).some((r) => r.courseMode === 'lateral_entry')).toBe(false);
    expect(recordsFromDirectory(undefined)).toEqual([]);
  });
});

describe('change history and printing', () => {
  it('reports field and provenance changes', () => {
    const next = clone(REC); next.statement = 'Changed.'; next.provenance.lastVerifiedOn = '2099-02-01';
    const d = diffRecords(REC, next).map((c) => c.field);
    expect(d).toEqual(['statement', 'provenance.lastVerifiedOn']);
    expect(diffRecords(REC, REC)).toEqual([]);
  });
  it('labels stale and withheld items and never prints them as current', () => {
    const text = printableGuide(buildGuide([REC], ANS, at('2099-06-01')));
    expect(text).toContain('[STALE - re-check]');
    expect(text).not.toContain('[current]');
    expect(text).toContain('[not announced]');
    expect(printableGuide(buildGuide([REC], ANS, NOW))).toContain('[current]');
  });
});
