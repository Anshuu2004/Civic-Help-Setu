import { describe, it, expect } from 'vitest';
import {
  FACT_STATUS,
  WINDOW_STATUS,
  MAX_FACT_AGE_DAYS,
  buildGuide,
  diffFacts,
  evaluateFact,
  evaluateWindow,
  indicativeCheck,
  isOfficialHttpsUrl,
  istDay,
  parseAcademicYear,
  parseDay,
  printableChecklist,
  publishRevision,
  staleSources,
} from './issue2344DntNtSntSupportGuideService.js';
import { DNT_SUPPORT_SCHEMES } from '../data/dntNtSntSupportData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);

// TEST DATA ONLY for the fixtures below. They use placeholder years and the host example.gov.in; they are not real notices.
const FACT = Object.freeze({
  id: 'f1',
  text: 'TEST DATA fact.',
  sourceUrl: 'https://example.gov.in/test-data/a',
  sourceTitle: 'TEST DATA',
  publishedOn: '2099-01-01',
  lastVerifiedOn: '2099-01-10',
  verification: 'verified',
});
const SCHEME = Object.freeze({ id: 's1', name: 'TEST DATA scheme', benefitCategory: 'scholarship', validThrough: '2099-12-31', version: 1, facts: [FACT], applicationWindows: [] });
const NOW = at('2099-01-15');
const WIN = Object.freeze({ academicYear: '2099-00', opensOn: '2099-02-01', closesOn: '2099-02-28', publishedOn: '2099-01-20', lastVerifiedOn: '2099-01-25', sourceUrl: 'https://example.gov.in/test-data/notice' });
const withWin = (...windows) => ({ ...SCHEME, applicationWindows: windows });

describe('dates and sources', () => {
  it('parses only real calendar days', () => {
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('28-02-2099')).toBeNull();
    expect(parseDay(20990228)).toBeNull();
  });
  it('maps instants to the Indian calendar day', () => {
    expect(istDay(new Date('2099-01-14T18:29:59.000Z'))).toBe('2099-01-14');
    expect(istDay(new Date('2099-01-14T18:30:00.000Z'))).toBe('2099-01-15');
    expect(() => istDay('nonsense')).toThrow();
  });
  it('checks academic year format', () => {
    expect(parseAcademicYear('2025-26')).toEqual({ start: 2025, label: '2025-26' });
    expect(parseAcademicYear('2099-00')).not.toBeNull();
    expect(parseAcademicYear('2025-27')).toBeNull();
    expect(parseAcademicYear('2025')).toBeNull();
  });
  it('accepts only https gov.in or nic.in hosts and subdomains', () => {
    expect(isOfficialHttpsUrl('https://scholarships.gov.in/x')).toBe(true);
    expect(isOfficialHttpsUrl('https://socialjustice.nic.in')).toBe(true);
    expect(isOfficialHttpsUrl('http://example.gov.in')).toBe(false);
    expect(isOfficialHttpsUrl('https://fakegov.in')).toBe(false);
    expect(isOfficialHttpsUrl('https://gov.in.evil.com')).toBe(false);
    expect(isOfficialHttpsUrl('https://user:pw@example.gov.in')).toBe(false);
    expect(isOfficialHttpsUrl(null)).toBe(false);
  });
});

describe('evaluateFact', () => {
  it('shows a verified, sourced, dated, fresh fact as current', () => {
    const r = evaluateFact(FACT, SCHEME, NOW);
    expect(r.status).toBe(FACT_STATUS.CURRENT);
    expect(r.showAsCurrent).toBe(true);
  });
  it('never shows a fact without a source as current', () => {
    for (const f of [{ ...FACT, sourceUrl: null }, { ...FACT, sourceUrl: '' }, { ...FACT, verification: 'unverified' }]) {
      const r = evaluateFact(f, SCHEME, NOW);
      expect(r.status).toBe(FACT_STATUS.UNVERIFIED);
      expect(r.showAsCurrent).toBe(false);
    }
  });
  it('rejects a non-official or insecure source', () => {
    expect(evaluateFact({ ...FACT, sourceUrl: 'https://blog.example.com/x' }, SCHEME, NOW).status).toBe(FACT_STATUS.INVALID);
    expect(evaluateFact({ ...FACT, sourceUrl: 'http://example.gov.in/x' }, SCHEME, NOW).status).toBe(FACT_STATUS.INVALID);
  });
  it('flags a missing publication date and does not show it as current', () => {
    const r = evaluateFact({ ...FACT, publishedOn: null }, SCHEME, NOW);
    expect(r.status).toBe(FACT_STATUS.DATE_MISSING);
    expect(r.showAsCurrent).toBe(false);
  });
  it('rejects malformed and future dates', () => {
    expect(evaluateFact({ ...FACT, publishedOn: '2099-13-01' }, SCHEME, NOW).status).toBe(FACT_STATUS.INVALID);
    expect(evaluateFact({ ...FACT, publishedOn: '2099-03-01' }, SCHEME, NOW).status).toBe(FACT_STATUS.INVALID);
    expect(evaluateFact({ ...FACT, lastVerifiedOn: '2099-03-01' }, SCHEME, NOW).status).toBe(FACT_STATUS.INVALID);
    expect(evaluateFact({ ...FACT, lastVerifiedOn: undefined }, SCHEME, NOW).status).toBe(FACT_STATUS.INVALID);
  });
  it('treats verification exactly at the age limit as current and one day later as stale', () => {
    const ok = at('2099-04-10'); // 90 days after 2099-01-10
    expect(MAX_FACT_AGE_DAYS).toBe(90);
    expect(evaluateFact(FACT, SCHEME, ok).status).toBe(FACT_STATUS.CURRENT);
    expect(evaluateFact(FACT, SCHEME, at('2099-04-11')).status).toBe(FACT_STATUS.STALE);
  });
  it('treats the scheme end day as valid until the end of that day, then period_ended', () => {
    const s = { ...SCHEME, validThrough: '2099-01-20' };
    expect(evaluateFact(FACT, s, at('2099-01-20', '23:59:59')).status).toBe(FACT_STATUS.CURRENT);
    expect(evaluateFact(FACT, s, at('2099-01-21', '00:00:00')).status).toBe(FACT_STATUS.PERIOD_ENDED);
  });
  it('period_ended takes precedence over stale and malformed validity is invalid', () => {
    expect(evaluateFact(FACT, { ...SCHEME, validThrough: '2099-02-01' }, at('2100-01-01')).status).toBe(FACT_STATUS.PERIOD_ENDED);
    expect(evaluateFact(FACT, { ...SCHEME, validThrough: 'soon' }, NOW).status).toBe(FACT_STATUS.INVALID);
  });
  it('rejects empty facts', () => {
    expect(evaluateFact(null, SCHEME, NOW).status).toBe(FACT_STATUS.INVALID);
    expect(evaluateFact({ ...FACT, text: '  ' }, SCHEME, NOW).status).toBe(FACT_STATUS.INVALID);
  });
});

describe('evaluateWindow', () => {
  it('is not_announced when there is no notice for the year, even if another year has one', () => {
    expect(evaluateWindow(SCHEME, '2099-00', NOW).status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
    const s = withWin({ ...WIN, academicYear: '2098-99' });
    const r = evaluateWindow(s, '2099-00', NOW);
    expect(r.status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
    expect(r.showAsOpen).toBe(false);
  });
  it('rejects a malformed academic year', () => {
    expect(evaluateWindow(SCHEME, '2099', NOW).status).toBe(WINDOW_STATUS.INVALID);
  });
  it('handles upcoming, open on both boundary days, and closed', () => {
    const s = withWin({ ...WIN, lastVerifiedOn: '2099-01-25' });
    const late = withWin({ ...WIN, lastVerifiedOn: '2099-02-20' });
    const n = (d, t) => at(d, t);
    expect(evaluateWindow(s, '2099-00', n('2099-01-31', '23:59:59')).status).toBe(WINDOW_STATUS.UPCOMING);
    expect(evaluateWindow(s, '2099-00', n('2099-02-01', '00:00:00')).status).toBe(WINDOW_STATUS.OPEN);
    expect(evaluateWindow(late, '2099-00', n('2099-02-28', '23:59:59')).showAsOpen).toBe(true);
    expect(evaluateWindow(s, '2099-00', n('2099-03-01', '00:00:00')).status).toBe(WINDOW_STATUS.CLOSED);
  });
  it('marks a window invalid without an official https source, dates or in the wrong order', () => {
    expect(evaluateWindow(withWin({ ...WIN, sourceUrl: null }), '2099-00', at('2099-02-10')).status).toBe(WINDOW_STATUS.INVALID);
    expect(evaluateWindow(withWin({ ...WIN, sourceUrl: 'https://agent.example.com/x' }), '2099-00', at('2099-02-10')).status).toBe(WINDOW_STATUS.INVALID);
    expect(evaluateWindow(withWin({ ...WIN, publishedOn: undefined }), '2099-00', at('2099-02-10')).status).toBe(WINDOW_STATUS.INVALID);
    expect(evaluateWindow(withWin({ ...WIN, closesOn: '2099-01-15' }), '2099-00', at('2099-02-10')).status).toBe(WINDOW_STATUS.INVALID);
    expect(evaluateWindow(withWin({ ...WIN, publishedOn: '2099-06-01' }), '2099-00', at('2099-02-10')).status).toBe(WINDOW_STATUS.INVALID);
  });
  it('does not show a stale notice as open', () => {
    const r = evaluateWindow(withWin(WIN), '2099-00', at('2099-02-25')); // verified 2099-01-25 -> 31 days
    expect(r.status).toBe(WINDOW_STATUS.STALE);
    expect(r.showAsOpen).toBe(false);
    expect(evaluateWindow(withWin(WIN), '2099-00', at('2099-02-24')).status).toBe(WINDOW_STATUS.OPEN);
  });
  it('applies an officially sourced extension and reopens a closed window', () => {
    const ext = { closesOn: '2099-03-15', publishedOn: '2099-02-26', sourceUrl: 'https://example.gov.in/test-data/ext' };
    const s = withWin({ ...WIN, lastVerifiedOn: '2099-03-05', extensions: [ext] });
    const r = evaluateWindow(s, '2099-00', at('2099-03-10'));
    expect(r.status).toBe(WINDOW_STATUS.OPEN);
    expect(r.closesOn).toBe('2099-03-15');
    expect(evaluateWindow(s, '2099-00', at('2099-03-16')).status).toBe(WINDOW_STATUS.CLOSED);
  });
  it('ignores extensions that are unsourced, earlier, or not yet published', () => {
    const bad = [
      { closesOn: '2099-03-15', publishedOn: '2099-02-26', sourceUrl: null },
      { closesOn: '2099-02-20', publishedOn: '2099-02-10', sourceUrl: 'https://example.gov.in/e' },
      { closesOn: '2099-03-15', publishedOn: '2099-03-12', sourceUrl: 'https://example.gov.in/e' },
    ];
    const r = evaluateWindow(withWin({ ...WIN, lastVerifiedOn: '2099-03-05', extensions: bad }), '2099-00', at('2099-03-05'));
    expect(r.status).toBe(WINDOW_STATUS.CLOSED);
    expect(r.closesOn).toBe('2099-02-28');
    expect(r.warnings.length).toBe(3);
  });
  it('keeps academic years separate across a year transition and uses the newest notice for a year', () => {
    const s = withWin(
      { ...WIN, academicYear: '2098-99', opensOn: '2098-07-01', closesOn: '2098-09-30', publishedOn: '2098-06-20', lastVerifiedOn: '2098-06-25' },
      WIN,
      { ...WIN, opensOn: '2099-02-05', closesOn: '2099-03-31', publishedOn: '2099-01-22', lastVerifiedOn: '2099-01-25' },
    );
    expect(evaluateWindow(s, '2098-99', at('2099-02-10')).status).toBe(WINDOW_STATUS.CLOSED);
    const cur = evaluateWindow(s, '2099-00', at('2099-02-10'));
    expect(cur.status).toBe(WINDOW_STATUS.OPEN);
    expect(cur.opensOn).toBe('2099-02-05');
  });
});

describe('buildGuide and staleSources', () => {
  it('puts confirmed facts and not-current facts in separate lists', () => {
    const s = { ...SCHEME, facts: [FACT, { ...FACT, id: 'f2', sourceUrl: null }, { ...FACT, id: 'f3', publishedOn: null }] };
    const [g] = buildGuide([s], NOW, { academicYear: '2099-00' });
    expect(g.confirmed.map((f) => f.id)).toEqual(['f1']);
    expect(g.notCurrent.map((f) => f.id)).toEqual(['f2', 'f3']);
    expect(g.window.status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
  });
  it('reports stale verified facts only', () => {
    const s = { ...SCHEME, facts: [FACT, { ...FACT, id: 'u', verification: 'unverified', sourceUrl: null }] };
    expect(staleSources([s], at('2099-06-01'))).toEqual([{ schemeId: 's1', factId: 'f1', lastVerifiedOn: '2099-01-10' }]);
    expect(staleSources([s], NOW)).toEqual([]);
  });
  it('handles empty input', () => {
    expect(buildGuide([], NOW)).toEqual([]);
    expect(buildGuide(undefined, NOW)).toEqual([]);
  });
});

describe('change alerts and human review', () => {
  const next = { ...SCHEME, facts: [{ ...FACT, text: 'TEST DATA changed' }, { ...FACT, id: 'new' }] };
  it('detects added, changed and removed facts', () => {
    const d = diffFacts({ ...SCHEME, facts: [FACT, { ...FACT, id: 'gone' }] }, next);
    expect(d.find((c) => c.factId === 'f1')).toMatchObject({ kind: 'changed', fields: ['text'], requiresReview: true });
    expect(d.find((c) => c.factId === 'new').kind).toBe('added');
    expect(d.find((c) => c.factId === 'gone').kind).toBe('removed');
  });
  it('detects a source URL change even when the text is identical', () => {
    const d = diffFacts(SCHEME, { ...SCHEME, facts: [{ ...FACT, sourceUrl: 'https://example.gov.in/other' }] });
    expect(d[0].fields).toEqual(['sourceUrl']);
  });
  it('needs a different reviewer, a note and a real change, and does not mutate inputs', () => {
    const base = { editor: 'asha', reviewer: 'ravi', note: 'checked notice', now: NOW };
    expect(() => publishRevision(SCHEME, next, { ...base, reviewer: ' ASHA ' })).toThrow(/different person/);
    expect(() => publishRevision(SCHEME, next, { ...base, reviewer: '' })).toThrow(/required/);
    expect(() => publishRevision(SCHEME, next, { ...base, note: ' ' })).toThrow(/note/);
    expect(() => publishRevision(SCHEME, SCHEME, base)).toThrow(/Nothing changed/);
    const out = publishRevision(SCHEME, next, base);
    expect(out.version).toBe(2);
    expect(out.changeHistory.at(-1)).toMatchObject({ version: 2, editor: 'asha', reviewer: 'ravi', on: '2099-01-15' });
    expect(SCHEME.version).toBe(1);
    expect(SCHEME.changeHistory).toBeUndefined();
  });
});

describe('indicativeCheck', () => {
  it('is incomplete with no answers and never says eligible', () => {
    const r = indicativeCheck({});
    expect(r.outcome).toBe('incomplete');
    expect(r.nonBinding).toBe(true);
    expect(r.stored).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/"eligible"/);
  });
  it('matches indicatively for class 9-10 in a government school with income at the limit and a certificate', () => {
    const r = indicativeCheck({ studyStage: 'class_9_10', institutionType: 'government_school', familyIncomeBand: 'up_to_2_5_lakh', hasValidCategoryCertificate: 'yes' });
    expect(r.outcome).toBe('indicative_match');
  });
  it('flags a mismatch for a private school at the pre-matric stage but not at the later stage', () => {
    const base = { familyIncomeBand: 'up_to_2_5_lakh', hasValidCategoryCertificate: 'yes', institutionType: 'other_institution' };
    expect(indicativeCheck({ ...base, studyStage: 'class_9_10' }).outcome).toBe('indicative_mismatch');
    expect(indicativeCheck({ ...base, studyStage: 'after_class_10' }).outcome).toBe('indicative_match');
  });
  it('flags a mismatch for income above the limit and stays incomplete when an answer is unsure', () => {
    expect(indicativeCheck({ studyStage: 'after_class_10', familyIncomeBand: 'above_2_5_lakh' }).outcome).toBe('indicative_mismatch');
    expect(indicativeCheck({ studyStage: 'after_class_10', familyIncomeBand: 'up_to_2_5_lakh', hasValidCategoryCertificate: 'unsure' }).outcome).toBe('incomplete');
  });
  it('refuses any field outside the four coarse answers, including identifiers', () => {
    for (const key of ['aadhaar', 'phone', 'bankAccount', 'otp', 'community', 'name']) {
      expect(() => indicativeCheck({ [key]: 'x' })).toThrow(/not accepted/);
    }
    expect(() => indicativeCheck({ studyStage: 'phd' })).toThrow(/Invalid answer/);
  });
});

describe('printableChecklist', () => {
  it('prints unconfirmed items under their own heading with their status', () => {
    const s = { ...SCHEME, facts: [FACT, { ...FACT, id: 'f2', text: 'TEST DATA unverified', sourceUrl: null, verification: 'unverified' }] };
    const text = printableChecklist(buildGuide([s], NOW, { academicYear: '2099-00' }));
    expect(text).toContain('Confirmed from an official source');
    expect(text).toContain('NOT confirmed as current');
    expect(text).toContain('[unverified] TEST DATA unverified');
    expect(text).toContain('not_announced');
    expect(text).toMatch(/Never share Aadhaar/);
  });
});

describe('recorded scheme data (real records)', () => {
  const TODAY = at('2026-12-05');
  const guide = buildGuide(DNT_SUPPORT_SCHEMES, TODAY, { academicYear: '2026-27' });
  const byId = Object.fromEntries(guide.map((g) => [g.id, g]));

  it('records the PM YASASVI sub-schemes plus SEED and SHREYAS placeholders', () => {
    expect(Object.keys(byId)).toEqual(['pm_yasasvi', 'pm_yasasvi_pre_matric', 'pm_yasasvi_post_matric', 'seed', 'shreyas']);
    expect(byId.seed.benefitCategory).toBe('coaching');
    expect(byId.pm_yasasvi_pre_matric.benefitCategory).toBe('scholarship');
  });
  it('shows nothing as current on 2026-12-05 because the recorded period ended 2026-03-31 and continuation is unverified', () => {
    for (const g of guide) expect(g.confirmed).toEqual([]);
    const post = byId.pm_yasasvi_post_matric.notCurrent;
    expect(post.filter((f) => f.status === 'period_ended').length).toBeGreaterThan(5);
    expect(post.find((f) => f.id === 'pmpm_continuation').status).toBe('unverified');
  });
  it('would show a dated fact as current on the last valid day, which proves the guard is the period and not a hardcoded block', () => {
    const post = DNT_SUPPORT_SCHEMES.find((s) => s.id === 'pm_yasasvi_post_matric');
    const day = at('2026-03-31', '23:00:00');
    const early = (f) => ({ ...f, lastVerifiedOn: '2026-03-01' });
    expect(evaluateFact(early(post.facts.find((f) => f.id === 'pmpm_income')), post, day).status).toBe(FACT_STATUS.DATE_MISSING);
    expect(evaluateFact(early(post.facts.find((f) => f.id === 'pmy_post_matric_amount')), post, day).status).toBe(FACT_STATUS.CURRENT);
  });
  it('reports no application window for 2026-27 and no invented dates', () => {
    for (const g of guide) expect(g.window.status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
    for (const s of DNT_SUPPORT_SCHEMES) expect(s.applicationWindows).toEqual([]);
  });
  it('gives every verified fact an official https source and a last-verified day, and no unverified fact a source', () => {
    for (const s of DNT_SUPPORT_SCHEMES) {
      for (const f of s.facts) {
        expect(parseDay(f.lastVerifiedOn)).not.toBeNull();
        if (f.verification === 'verified') {
          expect(isOfficialHttpsUrl(f.sourceUrl)).toBe(true);
          expect(f.publishedOn === null || parseDay(f.publishedOn) !== null).toBe(true);
        } else {
          expect(f.sourceUrl).toBeNull();
        }
      }
    }
  });
  it('carries no Aadhaar-like, phone, e-mail or account numbers in fact text', () => {
    for (const s of DNT_SUPPORT_SCHEMES) {
      for (const f of s.facts) {
        expect(f.text).not.toMatch(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/);
        expect(f.text).not.toMatch(/[^\s@]+@[^\s@]+\.[^\s@]+/);
        expect(f.text).not.toMatch(/\b[6-9]\d{9}\b/);
      }
    }
  });
  it('keeps SEED and SHREYAS fully unverified', () => {
    for (const id of ['seed', 'shreyas']) {
      expect(byId[id].confirmed).toEqual([]);
      expect(byId[id].notCurrent.every((f) => f.status === 'unverified')).toBe(true);
    }
  });
  it('prints a checklist for the real data with the not-announced window', () => {
    const text = printableChecklist(guide);
    expect(text).toContain('Application window 2026-27: not_announced');
    expect(text).toContain('[period_ended]');
  });
});
