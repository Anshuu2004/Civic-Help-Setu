import { describe, it, expect } from 'vitest';
import {
  buildGuide,
  buildJourney,
  guideStatus,
  listGaps,
  maxRentSchedule,
  operatorListingGate,
  printableGuide,
  supersessionNotes,
} from './issue2444PmayU2ArhService.js';
import { checkSourceUrl } from './issue2441PmayU2OverviewService.js';
import { PMAY_U2_RECORDS } from '../data/issue2441PmayU2OverviewData.js';
import { PMAY_U2_ARH_RECORDS, ARH_JOURNEY, CROSS_REFERENCES, FRAUD_WARNING, VERIFIED_ON } from '../data/issue2444PmayU2ArhData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const NOW = at('2026-12-07');
const allFacts = PMAY_U2_ARH_RECORDS.flatMap((r) => Object.entries(r.facts).map(([k, f]) => ({ rec: r, key: k, f })));

// TEST DATA ONLY: placeholder host and names; not a real operator or page.
const listing = (over = {}) => ({
  name: 'TEST DATA rental housing',
  model: 'model2',
  operatorName: 'TEST DATA operator',
  pageUrl: 'https://example.gov.in/arh',
  verifiedOn: '2099-03-01',
  showsStock: true,
  showsRent: true,
  showsOccupancy: true,
  ...over,
});
const T = at('2099-03-10');

describe('researched records', () => {
  it('has three records and at least 25 sourced facts', () => {
    expect(PMAY_U2_ARH_RECORDS).toHaveLength(3);
    expect(allFacts.length).toBeGreaterThanOrEqual(25);
  });
  it('gives every fact provenance on an official host', () => {
    for (const { rec, key, f } of allFacts) {
      const label = `${rec.id}.${key}`;
      expect(checkSourceUrl(f.sourceUrl).ok, label).toBe(true);
      expect(f.quote.trim().split(/\s+/).length, label).toBeLessThanOrEqual(25);
      expect(f.locator, label).toBeTruthy();
      expect(f.lastVerifiedOn, label).toBe(VERIFIED_ON);
      expect(f.publishedOn === null ? Boolean(f.publicationBasis) : /^\d{4}-\d{2}(-\d{2})?$/.test(f.publishedOn), label).toBe(true);
    }
  });
  it('is pending review with no window announced', () => {
    for (const r of PMAY_U2_ARH_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.opensOn).toBeNull();
      expect(r.vertical).toBe('ARH');
    }
  });
  it('does not repeat overview text and cross-references existing ids', () => {
    const arh = PMAY_U2_RECORDS.find((r) => r.id === 'pmay-u2-arh').facts;
    const values = new Set(Object.values(arh).map((f) => f.value));
    expect(allFacts.every((x) => !values.has(x.f.value))).toBe(true);
    const ids = new Set(PMAY_U2_RECORDS.map((r) => r.id));
    for (const ref of CROSS_REFERENCES.filter((c) => c.file.includes('issue2441'))) for (const id of ref.recordIds) expect(ids.has(id), id).toBe(true);
  });
  it('lists unstated topics as unverified gaps, including tenant documents and a national form', () => {
    const gaps = listGaps(PMAY_U2_ARH_RECORDS);
    expect(gaps.some((g) => /documents a tenant must show/.test(g.topic))).toBe(true);
    expect(gaps.some((g) => /national tenant registration form/.test(g.topic))).toBe(true);
    expect(gaps.every((g) => g.status === 'unverified')).toBe(true);
  });
});

describe('status and guide', () => {
  it('never shows the guide as open or any home as available', () => {
    const s = guideStatus(PMAY_U2_ARH_RECORDS, NOW);
    expect(s.showAsOpen).toBe(false);
    expect(s.label).toBe('institution_mediated_no_window_announced');
    expect(s.explanation).toMatch(/shows none as open or available/);
  });
  it('returns the older ARHC facts as history with a caveat', () => {
    const g = buildGuide(PMAY_U2_ARH_RECORDS, NOW);
    const rec = g.records.find((r) => r.id === 'pmay-u2-arh-legacy-vs-current');
    const hist = rec.historicalFacts.map((f) => f.field).sort();
    expect(hist).toEqual(['legacyBeneficiaries', 'legacyConcession', 'legacyProgress', 'legacyScheme']);
    expect(rec.facts.some((f) => f.field.startsWith('legacy'))).toBe(false);
    expect(rec.historicalFacts.every((f) => /ARHC/.test(f.caveat))).toBe(true);
    expect(supersessionNotes(PMAY_U2_ARH_RECORDS).every((n) => n.historical)).toBe(true);
  });
  it('withholds stale facts and reports a missing record', () => {
    const old = buildGuide(PMAY_U2_ARH_RECORDS, at('2027-06-01'));
    expect(old.records.every((r) => r.facts.length === 0 && r.historicalFacts.length === 0)).toBe(true);
    expect(buildGuide(PMAY_U2_ARH_RECORDS.slice(0, 1), NOW).missingRecords).toHaveLength(2);
  });
});

describe('journey', () => {
  it('resolves eight ordered steps, withheld when stale, throws on a missing reference', () => {
    const steps = buildJourney(PMAY_U2_ARH_RECORDS, ARH_JOURNEY, NOW);
    expect(steps.map((s) => s.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(steps.every((s) => s.state === 'shown')).toBe(true);
    expect(buildJourney(PMAY_U2_ARH_RECORDS, ARH_JOURNEY, at('2027-06-01')).every((s) => s.state === 'withheld')).toBe(true);
    expect(() => buildJourney(PMAY_U2_ARH_RECORDS, [{ order: 1, id: 'x', title: 'x', where: 'x', refs: [['pmay-u2-arh-find-and-apply', 'nope']] }], NOW)).toThrow(/missing fact/);
  });
});

describe('operatorListingGate', () => {
  it('links an official, recently verified page but never asserts availability', () => {
    const r = operatorListingGate(listing(), T);
    expect(r.linkable).toBe(true);
    expect(r.status).toBe('linkable_official_page');
    expect(r.availabilityAsserted).toBe(false);
    expect(r.pageGaps).toEqual([]);
  });
  it('refuses non-official, non-https, shortened, stale or future-verified pages', () => {
    for (const bad of [{ pageUrl: 'https://example.com/arh' }, { pageUrl: 'http://example.gov.in/arh' }, { pageUrl: 'https://bit.ly/x' }, { pageUrl: undefined }, { verifiedOn: '2099-03-11' }, { verifiedOn: undefined }]) {
      expect(operatorListingGate(listing(bad), T).linkable).toBe(false);
    }
    const stale = operatorListingGate(listing({ verifiedOn: '2098-01-01' }), T);
    expect(stale.status).toBe('stale');
    expect(stale.reasons).toContain('verification_too_old');
  });
  it('reports what the page does not show', () => {
    expect(operatorListingGate(listing({ showsRent: false }), T).pageGaps).toEqual(['showsRent_false']);
    expect(operatorListingGate(listing({ showsStock: 'yes' }), T).linkable).toBe(false);
  });
  it('rejects unknown fields and identifiers', () => {
    expect(() => operatorListingGate({ ...listing(), aadhaar: '1' }, T)).toThrow(/not accepted/);
    expect(() => operatorListingGate(listing({ operatorName: '9876543210' }), T)).toThrow(/identifiers/);
    expect(() => operatorListingGate(listing({ name: 'a@b.com' }), T)).toThrow(/identifiers/);
  });
});

describe('maxRentSchedule', () => {
  it('Model-1: 8% every two years, capped at 20% in aggregate', () => {
    const r = maxRentSchedule(10000, 'model1');
    expect(r.rows.map((x) => x.ceilingMonthlyRent)).toEqual([10000, 10800, 11664]);
    expect(r.rows.every((x) => x.ceilingMonthlyRent <= 12000)).toBe(true);
    expect(r.aggregateCapPercent).toBe(20);
  });
  it('Model-2: no aggregate cap stated', () => {
    const r = maxRentSchedule(10000, 'model2');
    expect(r.rows).toHaveLength(4);
    expect(r.aggregateCapPercent).toBeNull();
  });
  it('rejects bad input', () => {
    for (const bad of [0, -5, NaN, '100', 2e6]) expect(() => maxRentSchedule(bad, 'model1')).toThrow();
    expect(() => maxRentSchedule(100, 'model3')).toThrow();
  });
});

describe('printable sheet', () => {
  it('prints history, gaps and the fraud warning', () => {
    const text = printableGuide(PMAY_U2_ARH_RECORDS, NOW, FRAUD_WARNING).join('\n');
    expect(text).toMatch(/not an application, a booking or an offer of a home/);
    expect(text).toMatch(/HISTORY ONLY legacyScheme/);
    expect(text).toMatch(/NOT STATED \(documents a tenant must show/);
    expect(FRAUD_WARNING).toMatch(/does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee/);
    expect(FRAUD_WARNING).toMatch(/no national ARH tenant registration form/);
  });
});
