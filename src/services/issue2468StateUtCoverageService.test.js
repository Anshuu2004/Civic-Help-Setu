import { describe, it, expect } from 'vitest';
import {
  buildCoverageMap,
  evaluateCell,
  lookupPlace,
  placesWithStatus,
  printableCoverage,
  summarizeCoverage,
  validateModel,
} from './issue2468StateUtCoverageService.js';
import {
  CATEGORY_PLAN,
  COVERAGE_CELLS,
  COVERAGE_MODEL,
  COVERAGE_SOURCES,
  PIB_TABLE_ROWS,
  PIB_TABLE_TOTALS,
  SCHEMES,
  SOURCE_ID,
  STATES_AND_UTS,
} from '../data/issue2468StateUtCoverageData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');

// TEST DATA ONLY: placeholder cell on an example host; not a real figure.
const place = { code: 'AP', name: 'Andhra Pradesh', type: 'state' };
const cell = (over = {}) => ({
  stateCode: 'AP',
  schemeId: 'nhdp-upgraded-looms',
  declaredStatus: 'covered',
  reason: 'units_delivered_in_period',
  units: 12,
  sourceLabel: 'Andhra Pradesh',
  sourceUrl: 'https://example.gov.in/test',
  publishedOn: '2026-07-28',
  lastVerifiedOn: '2026-12-01',
  locator: 'TEST DATA table row 1',
  quote: '1 Andhra Pradesh 12 0 0',
  periodLabel: 'test period',
  reviewStatus: 'pending_review',
  ...over,
});

describe('official list and model', () => {
  it('has 28 states and 8 UTs with unique codes', () => {
    expect(STATES_AND_UTS).toHaveLength(36);
    expect(STATES_AND_UTS.filter((p) => p.type === 'state')).toHaveLength(28);
    expect(STATES_AND_UTS.filter((p) => p.type === 'ut')).toHaveLength(8);
    expect(new Set(STATES_AND_UTS.map((p) => p.code)).size).toBe(36);
  });
  it('shipped model is well formed with one cell per state/UT per scheme', () => {
    expect(validateModel()).toEqual([]);
    expect(COVERAGE_CELLS).toHaveLength(36 * SCHEMES.length);
  });
  it('reports unknown codes, unknown schemes and duplicates', () => {
    const bad = { ...COVERAGE_MODEL, cells: [cell({ stateCode: 'ZZ' }), cell({ schemeId: 'nope' }), cell(), cell()] };
    const problems = validateModel(bad);
    expect(problems.some((p) => p.includes('unknown state/UT code'))).toBe(true);
    expect(problems.some((p) => p.includes('unknown scheme'))).toBe(true);
    expect(problems.some((p) => p.includes('duplicate cell'))).toBe(true);
  });
  it('flags a list that is not 28 states + 8 UTs', () => {
    expect(validateModel({ ...COVERAGE_MODEL, statesAndUts: STATES_AND_UTS.slice(1) })[0]).toMatch(/expected 28 states and 8 UTs/);
  });
});

describe('seeded data matches the printed table', () => {
  it('table rows add up to the printed totals', () => {
    const sum = (i) => PIB_TABLE_ROWS.reduce((s, r) => s + r[i], 0);
    expect(PIB_TABLE_ROWS).toHaveLength(27);
    expect([sum(2), sum(3), sum(4)]).toEqual([PIB_TABLE_TOTALS.looms, PIB_TABLE_TOTALS.worksheds, PIB_TABLE_TOTALS.lighting]);
  });
  it('every cell cites the PIB release with its dates, locator and quote', () => {
    const src = COVERAGE_SOURCES[SOURCE_ID];
    expect(src.publishedOn).toBe('2026-07-28');
    for (const c of COVERAGE_CELLS) {
      expect(c.sourceUrl).toBe('https://www.pib.gov.in/PressReleasePage.aspx?PRID=2290320');
      expect(c.publishedOn).toBe('2026-07-28');
      expect(c.lastVerifiedOn).toBe('2026-12-07');
      expect(c.locator.length).toBeGreaterThan(10);
      expect(c.quote.length).toBeGreaterThan(10);
      expect(c.quote.length).toBeLessThanOrEqual(300);
    }
  });
  it('uses the printed spellings in quotes', () => {
    const q = COVERAGE_CELLS.find((c) => c.stateCode === 'UT' && c.schemeId === 'nhdp-upgraded-looms').quote;
    expect(q).toBe('26 Uttrakhand 36 39 0');
  });
  it('is pending review, never approved', () => {
    expect(COVERAGE_CELLS.every((c) => c.reviewStatus === 'pending_review')).toBe(true);
  });
  it('lists the unresearched asset categories so the gap is visible', () => {
    expect(CATEGORY_PLAN.filter((c) => c.researched)).toHaveLength(1);
    expect(CATEGORY_PLAN.filter((c) => !c.researched).length).toBeGreaterThanOrEqual(6);
  });
});

describe('coverage on 2026-12-07', () => {
  const map = buildCoverageMap(COVERAGE_MODEL, TODAY);
  const summary = summarizeCoverage(map);

  it('covers 36 rows', () => {
    expect(map.rows).toHaveLength(36);
    expect(map.asOf).toBe('2026-12-07');
  });
  it('counts per scheme', () => {
    expect(summary.byScheme['nhdp-upgraded-looms']).toEqual({ covered: 22, not_found: 14, unverified: 0 });
    expect(summary.byScheme['nhdp-individual-workshed']).toEqual({ covered: 23, not_found: 13, unverified: 0 });
    expect(summary.byScheme['nhdp-lighting-units']).toEqual({ covered: 15, not_found: 21, unverified: 0 });
  });
  it('counts places covered for at least one scheme out of 36', () => {
    expect(summary.total).toBe(36);
    expect(summary.anyScheme).toEqual({ covered: 25, not_found: 11, unverified: 0 });
    expect(summary.headline).toMatch(/^25 of 36 states\/UTs/);
    expect(summary.headline).toMatch(/not a promise/);
  });
  it('lists the places the table shows with zero or leaves out', () => {
    expect(placesWithStatus(map, 'nhdp-individual-workshed', 'not_found')).toContain('GJ');
    expect(placesWithStatus(map, 'nhdp-upgraded-looms', 'not_found')).toContain('JK');
    const pb = lookupPlace(map, 'pb');
    expect(Object.values(pb.schemes).every((c) => c.status === 'not_found' && c.reasons[0] === 'zero_in_period')).toBe(true);
    const sk = lookupPlace(map, 'SK');
    expect(Object.values(sk.schemes).every((c) => c.reasons[0] === 'absent_from_table')).toBe(true);
  });
  it('shows evidence for a covered cell', () => {
    const c = lookupPlace(map, 'AP').schemes['nhdp-upgraded-looms'];
    expect(c.status).toBe('covered');
    expect(c.units).toBe(4184);
    expect(c.evidence.quote).toBe('1 Andhra Pradesh 4184 709 625');
    expect(c.evidence.publishedOn).toBe('2026-07-28');
    expect(c.evidence.reverifyBy).toBe('2027-03-07');
  });
  it('rejects unknown codes instead of guessing', () => {
    expect(() => lookupPlace(map, 'XX')).toThrow(/Unknown state\/UT code/);
    expect(() => placesWithStatus(map, 'nope', 'covered')).toThrow(/Unknown scheme/);
  });
  it('printable output carries source and dates and the denominator', () => {
    const lines = printableCoverage(map, SCHEMES);
    expect(lines[0]).toMatch(/of 36 states\/UTs/);
    const ap = lines.find((l) => l.startsWith('Andhra Pradesh | Upgraded looms'));
    expect(ap).toMatch(/covered/);
    expect(ap).toMatch(/PRID=2290320/);
    expect(ap).toMatch(/verified 2026-12-07/);
  });
});

describe('freshness: stale is never covered', () => {
  it('turns every cell unverified after 90 days', () => {
    const map = buildCoverageMap(COVERAGE_MODEL, at('2027-03-08'));
    const s = summarizeCoverage(map);
    expect(s.anyScheme).toEqual({ covered: 0, not_found: 0, unverified: 36 });
    expect(lookupPlace(map, 'AP').schemes['nhdp-upgraded-looms'].reasons).toEqual(['stale']);
  });
  it('is still covered on day 90 and unverified on day 91', () => {
    expect(evaluateCell(cell(), place, at('2027-03-01')).status).toBe('covered');
    expect(evaluateCell(cell(), place, at('2027-03-02')).status).toBe('unverified');
  });
});

describe('covered needs evidence that was read', () => {
  const eval1 = (over) => evaluateCell(cell(over), place, TODAY);
  it('accepts a complete cell', () => {
    expect(eval1({}).status).toBe('covered');
  });
  it('missing cell is unverified', () => {
    expect(evaluateCell(null, place, TODAY)).toMatchObject({ status: 'unverified', reasons: ['no_cell'] });
  });
  it.each([
    ['no locator', { locator: '' }, 'missing_locator'],
    ['no quote', { quote: '  ' }, 'missing_quote'],
    ['no source', { sourceUrl: '' }, 'missing_source'],
    ['http source', { sourceUrl: 'http://example.gov.in/x' }, 'source_not_https_or_invalid'],
    ['non-official host', { sourceUrl: 'https://example.com/x' }, 'non_official_domain'],
    ['lookalike host', { sourceUrl: 'https://gov.in.evil.com/x' }, 'non_official_domain'],
    ['no verified date', { lastVerifiedOn: null }, 'missing_or_invalid_last_verified_date'],
    ['future verified date', { lastVerifiedOn: '2026-12-08' }, 'verified_in_future'],
    ['verified before published', { publishedOn: '2026-12-02', lastVerifiedOn: '2026-12-01' }, 'verified_before_published'],
    ['zero count claimed covered', { units: 0, quote: '1 Andhra Pradesh 0 0 0' }, 'covered_without_positive_count'],
    ['quote omits the state', { quote: '1 Assam 12 0 0' }, 'quote_does_not_name_state'],
    ['quote omits the count', { quote: '1 Andhra Pradesh 99 0 0' }, 'quote_does_not_show_count'],
    ['reason mismatch', { reason: 'zero_in_period' }, 'reason_mismatch'],
    ['unsupported declared status', { declaredStatus: 'active' }, 'declared_status_not_supported'],
    ['quote too long', { quote: `1 Andhra Pradesh 12 ${'x'.repeat(300)}` }, 'quote_too_long'],
  ])('%s is unverified', (_name, over, reason) => {
    const v = eval1(over);
    expect(v.status).toBe('unverified');
    expect(v.reasons).toEqual([reason]);
    expect(v.evidence).toBeNull();
  });
  it('needs a publication date or an explicit basis', () => {
    expect(eval1({ publishedOn: null }).reasons).toEqual(['publication_date_basis_missing']);
    const ok = eval1({ publishedOn: null, publicationBasis: 'Not printed on the page; checked the page footer.' });
    expect(ok.status).toBe('covered');
    expect(ok.evidence.publicationBasis).toMatch(/Not printed/);
  });
  it('zero-in-period must really be zero and name the state', () => {
    const z = { declaredStatus: 'not_found', reason: 'zero_in_period', units: 0, quote: '1 Andhra Pradesh 0 0 0' };
    expect(eval1(z).status).toBe('not_found');
    expect(eval1({ ...z, units: 5 }).reasons).toEqual(['zero_reason_needs_zero_count']);
    expect(eval1({ ...z, quote: '1 Assam 0 0 0' }).reasons).toEqual(['quote_does_not_name_state']);
  });
  it('unknown not_found reason is unverified', () => {
    expect(eval1({ declaredStatus: 'not_found', reason: 'made_up' }).reasons).toEqual(['unknown_reason']);
  });
});

describe('no sensitive data is handled', () => {
  it('the model and engine take no personal fields', () => {
    const keys = new Set(COVERAGE_CELLS.flatMap((c) => Object.keys(c)));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|bank|account|phone|mobile|email/i);
  });
});
