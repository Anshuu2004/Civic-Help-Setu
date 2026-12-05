import { describe, it, expect } from 'vitest';
import {
  RULE_STATUS,
  STUDY_MODES,
  approveRule,
  buildMatrix,
  evaluateRule,
  indicativeCheck,
  isOfficialSource,
  istDay,
  parseDay,
  printableChecklist,
  resolveMode,
  schemesFor,
} from './issue2341StudyModeRulesService.js';
import { SCHOLARSHIP_DIRECTORY } from '../data/scholarshipDirectoryData.js';

// TEST DATA ONLY. Nothing below is a real rule about a real scheme. example.gov.in is a placeholder host.
const SCHEME = Object.freeze({ id: 'test_scheme_a', name: 'TEST DATA scheme A' });
const SCHEME_B = Object.freeze({ id: 'test_scheme_b', name: 'TEST DATA scheme B' });
const rule = (over = {}) => ({
  id: 'r1',
  schemeId: SCHEME.id,
  mode: 'distance',
  treatment: 'includes',
  academicYear: '2099-00',
  sourceUrl: 'https://example.gov.in/test-data/guideline',
  publishedOn: '2099-01-01',
  lastVerifiedOn: '2099-01-10',
  reviewStatus: 'approved',
  version: 1,
  history: [],
  ...over,
});
const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2099-02-01');

describe('dates and sources', () => {
  it('parses only real calendar days', () => {
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('2099-2-3')).toBeNull();
    expect(parseDay(null)).toBeNull();
  });
  it('uses the India calendar day around midnight', () => {
    expect(istDay(new Date('2099-01-01T18:29:59Z'))).toBe('2099-01-01');
    expect(istDay(new Date('2099-01-01T18:30:00Z'))).toBe('2099-01-02');
    expect(() => istDay('nope')).toThrow(TypeError);
  });
  it('accepts only https official hosts and real subdomains', () => {
    expect(isOfficialSource('https://scholarships.gov.in/x')).toBe(true);
    expect(isOfficialSource('http://scholarships.gov.in/x')).toBe(false);
    expect(isOfficialSource('https://fakegov.in')).toBe(false);
    expect(isOfficialSource('https://gov.in.evil.com')).toBe(false);
    expect(isOfficialSource('not a url')).toBe(false);
  });
});

describe('evaluateRule', () => {
  it('shows a complete approved recent rule as current', () => {
    const r = evaluateRule(rule(), NOW);
    expect(r.status).toBe(RULE_STATUS.CURRENT);
    expect(r.showAsFact).toBe(true);
  });
  it('treats a missing source as invalid, never current', () => {
    const r = evaluateRule(rule({ sourceUrl: undefined }), NOW);
    expect(r.status).toBe(RULE_STATUS.INVALID);
    expect(r.reasons).toContain('missing_source');
    expect(r.showAsFact).toBe(false);
  });
  it('rejects non-https and non-official sources', () => {
    expect(evaluateRule(rule({ sourceUrl: 'http://example.gov.in/x' }), NOW).reasons).toContain('source_not_https');
    expect(evaluateRule(rule({ sourceUrl: 'https://coaching-agent.com/x' }), NOW).reasons).toContain('source_not_official');
  });
  it('requires dates, academic year, known mode and treatment, and condition text', () => {
    expect(evaluateRule(rule({ publishedOn: undefined }), NOW).reasons).toContain('missing_or_invalid_published_date');
    expect(evaluateRule(rule({ lastVerifiedOn: '2099-13-01' }), NOW).reasons).toContain('missing_or_invalid_last_verified_date');
    expect(evaluateRule(rule({ academicYear: '' }), NOW).reasons).toContain('missing_academic_year');
    expect(evaluateRule(rule({ mode: 'hybrid' }), NOW).reasons).toContain('unknown_mode');
    expect(evaluateRule(rule({ treatment: 'maybe' }), NOW).reasons).toContain('unknown_treatment');
    expect(evaluateRule(rule({ treatment: 'conditional' }), NOW).reasons).toContain('missing_condition');
    expect(evaluateRule(rule({ treatment: 'conditional', condition: '  ' }), NOW).status).toBe(RULE_STATUS.INVALID);
  });
  it('rejects future and out-of-order dates', () => {
    expect(evaluateRule(rule({ publishedOn: '2099-03-01' }), NOW).reasons).toContain('published_in_future');
    expect(evaluateRule(rule({ lastVerifiedOn: '2099-03-01' }), NOW).reasons).toContain('verified_in_future');
    expect(evaluateRule(rule({ publishedOn: '2099-01-10', lastVerifiedOn: '2099-01-05' }), NOW).reasons).toContain('verified_before_published');
  });
  it('keeps an unreviewed rule unverified', () => {
    const r = evaluateRule(rule({ reviewStatus: 'pending' }), NOW);
    expect(r.status).toBe(RULE_STATUS.UNVERIFIED);
    expect(r.showAsFact).toBe(false);
  });
  it('is stale one day after the verification age limit, current on the limit', () => {
    const verified = '2099-01-01';
    expect(evaluateRule(rule({ lastVerifiedOn: verified }), at('2099-06-30'), { maxVerificationAgeDays: 180 }).status).toBe(RULE_STATUS.CURRENT);
    const r = evaluateRule(rule({ lastVerifiedOn: verified }), at('2099-07-01'), { maxVerificationAgeDays: 180 });
    expect(r.status).toBe(RULE_STATUS.STALE);
    expect(r.showAsFact).toBe(false);
  });
  it('allows the verification date to be today but not tomorrow', () => {
    expect(evaluateRule(rule({ lastVerifiedOn: '2099-02-01' }), at('2099-02-01', '00:00:00')).status).toBe(RULE_STATUS.CURRENT);
    expect(evaluateRule(rule({ lastVerifiedOn: '2099-02-02' }), at('2099-02-01', '23:59:59')).status).toBe(RULE_STATUS.INVALID);
  });
});

describe('resolveMode', () => {
  it('gives not_stated when no rule exists and never guesses from other modes', () => {
    const rules = [rule({ mode: 'regular' })];
    const r = resolveMode(SCHEME, 'distance', rules, NOW);
    expect(r.outcome).toBe('not_stated');
    expect(r.message).toMatch(/Not verified/);
  });
  it('reports includes, excludes and conditional with their source', () => {
    const rules = [
      rule({ id: 'a', mode: 'distance', treatment: 'includes' }),
      rule({ id: 'b', mode: 'online', treatment: 'excludes' }),
      rule({ id: 'c', mode: 'part_time', treatment: 'conditional', condition: 'TEST DATA condition' }),
    ];
    expect(resolveMode(SCHEME, 'distance', rules, NOW)).toMatchObject({ outcome: 'includes', source: { url: 'https://example.gov.in/test-data/guideline', publishedOn: '2099-01-01', lastVerifiedOn: '2099-01-10' } });
    expect(resolveMode(SCHEME, 'online', rules, NOW).outcome).toBe('excludes');
    expect(resolveMode(SCHEME, 'part_time', rules, NOW)).toMatchObject({ outcome: 'conditional', condition: 'TEST DATA condition' });
  });
  it('never presents stale, unverified or invalid rules as the current answer', () => {
    expect(resolveMode(SCHEME, 'distance', [rule({ publishedOn: '2098-01-01', lastVerifiedOn: '2098-01-01' })], NOW).outcome).toBe('stale');
    expect(resolveMode(SCHEME, 'distance', [rule({ reviewStatus: 'pending' })], NOW).outcome).toBe('unverified');
    const bad = resolveMode(SCHEME, 'distance', [rule({ sourceUrl: '' })], NOW);
    expect(bad.outcome).toBe('invalid');
    expect(bad.reasons).toContain('missing_source');
  });
  it('does not carry a rule from another academic year', () => {
    const rules = [rule({ academicYear: '2098-99' })];
    expect(resolveMode(SCHEME, 'distance', rules, NOW, { academicYear: '2099-00' }).outcome).toBe('other_year_only');
    expect(resolveMode(SCHEME, 'distance', rules, NOW, { academicYear: '2098-99' }).outcome).toBe('includes');
  });
  it('uses the matching year when several years are on file', () => {
    const rules = [rule({ id: 'a', academicYear: '2098-99', treatment: 'excludes' }), rule({ id: 'b', academicYear: '2099-00', treatment: 'includes' })];
    expect(resolveMode(SCHEME, 'distance', rules, NOW, { academicYear: '2099-00' }).outcome).toBe('includes');
    expect(resolveMode(SCHEME, 'distance', rules, NOW, { academicYear: '2098-99' }).outcome).toBe('excludes');
  });
  it('reports a conflict when current rules disagree', () => {
    const rules = [rule({ id: 'a', treatment: 'includes' }), rule({ id: 'b', treatment: 'excludes' })];
    expect(resolveMode(SCHEME, 'distance', rules, NOW).outcome).toBe('conflict');
  });
  it('keeps schemes apart and rejects unknown modes', () => {
    expect(resolveMode(SCHEME_B, 'distance', [rule()], NOW).outcome).toBe('not_stated');
    expect(() => resolveMode(SCHEME, 'hybrid', [], NOW)).toThrow('Unknown study mode');
  });
  it('treats a student in two modes as two separate answers', () => {
    const rules = [rule({ mode: 'distance', treatment: 'includes' }), rule({ id: 'x', mode: 'part_time', treatment: 'excludes' })];
    const m = buildMatrix([SCHEME], rules, NOW)[0].modes;
    expect(m.find((x) => x.mode === 'distance').outcome).toBe('includes');
    expect(m.find((x) => x.mode === 'part_time').outcome).toBe('excludes');
  });
});

describe('matrix over the real directory', () => {
  it('gives every directory scheme not_stated for every mode, since the repo data records no study-mode rule', () => {
    const matrix = buildMatrix(SCHOLARSHIP_DIRECTORY, [], NOW);
    expect(matrix).toHaveLength(SCHOLARSHIP_DIRECTORY.length);
    for (const row of matrix) {
      expect(row.modes.map((m) => m.mode)).toEqual(STUDY_MODES);
      expect(row.modes.every((m) => m.outcome === 'not_stated')).toBe(true);
    }
    expect(schemesFor('distance', SCHOLARSHIP_DIRECTORY, [], NOW)).toEqual([]);
  });
  it('lists only schemes with a current includes or conditional answer', () => {
    const rules = [rule({ schemeId: SCHEME.id }), rule({ id: 'z', schemeId: SCHEME_B.id, treatment: 'excludes' })];
    expect(schemesFor('distance', [SCHEME, SCHEME_B], rules, NOW).map((s) => s.scheme.id)).toEqual([SCHEME.id]);
  });
});

describe('indicativeCheck', () => {
  it('refuses sensitive or extra fields', () => {
    expect(() => indicativeCheck({ studyMode: 'distance', schemeId: SCHEME.id, aadhaar: '1234 5678 9012' }, [SCHEME], [], NOW)).toThrow('Fields not accepted: aadhaar');
    expect(() => indicativeCheck({ studyMode: 'distance', schemeId: SCHEME.id, bankAccount: '1' }, [SCHEME], [], NOW)).toThrow(/bankAccount/);
  });
  it('rejects unknown schemes and returns a non-binding notice', () => {
    expect(() => indicativeCheck({ studyMode: 'distance', schemeId: 'nope' }, [SCHEME], [], NOW)).toThrow('Unknown scheme');
    const r = indicativeCheck({ studyMode: 'distance', schemeId: SCHEME.id, academicYear: '2099-00' }, [SCHEME], [rule()], NOW);
    expect(r.outcome).toBe('includes');
    expect(r.notice).toMatch(/not an eligibility decision/);
  });
});

describe('approveRule and printable checklist', () => {
  it('needs a different reviewer and a note, and does not mutate the input', () => {
    const base = [];
    expect(() => approveRule(base, { rule: rule(), proposer: 'a', reviewer: 'a', note: 'ok', now: NOW })).toThrow(/different person/);
    expect(() => approveRule(base, { rule: rule(), proposer: 'a', reviewer: 'b', note: ' ', now: NOW })).toThrow(/note/);
    const next = approveRule(base, { rule: rule({ reviewStatus: 'pending' }), proposer: 'a', reviewer: 'b', note: 'checked source', now: NOW });
    expect(base).toEqual([]);
    expect(next[0]).toMatchObject({ reviewStatus: 'approved', version: 1 });
    expect(next[0].history[0]).toMatchObject({ proposer: 'a', reviewer: 'b' });
  });
  it('bumps the version on update and refuses an incomplete rule', () => {
    const first = approveRule([], { rule: rule(), proposer: 'a', reviewer: 'b', note: 'n', now: NOW });
    const second = approveRule(first, { rule: rule({ treatment: 'excludes' }), proposer: 'a', reviewer: 'b', note: 'n2', now: NOW });
    expect(second).toHaveLength(1);
    expect(second[0].version).toBe(2);
    expect(second[0].history).toHaveLength(2);
    expect(() => approveRule([], { rule: rule({ sourceUrl: '' }), proposer: 'a', reviewer: 'b', note: 'n', now: NOW })).toThrow(/incomplete/);
  });
  it('prints a source only for current facts and a warning otherwise', () => {
    const lines = printableChecklist(SCHEME, [rule()], NOW);
    expect(lines).toHaveLength(1 + STUDY_MODES.length);
    expect(lines.find((l) => l.includes('Distance'))).toMatch(/source https:\/\/example\.gov\.in/);
    expect(lines.find((l) => l.includes('Online'))).toMatch(/not stated/);
  });
});
