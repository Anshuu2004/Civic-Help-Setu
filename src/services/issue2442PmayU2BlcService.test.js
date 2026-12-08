import { describe, it, expect } from 'vitest';
import { buildGuide, buildJourney, guideStatus, printableGuide, readinessCheck, releaseEligibility } from './issue2442PmayU2BlcService.js';
import { checkSourceUrl } from './issue2441PmayU2OverviewService.js';
import { PMAY_U2_RECORDS } from '../data/issue2441PmayU2OverviewData.js';
import { PMAY_U2_BLC_RECORDS, BLC_JOURNEY, READINESS_ITEMS, CROSS_REFERENCES, FRAUD_WARNING, VERIFIED_ON } from '../data/issue2442PmayU2BlcData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const NOW = at('2026-12-07');
const allFacts = PMAY_U2_BLC_RECORDS.flatMap((r) => Object.entries(r.facts).map(([k, f]) => ({ rec: r, key: k, f })));

describe('researched records', () => {
  it('has five records and at least 45 sourced facts', () => {
    expect(PMAY_U2_BLC_RECORDS).toHaveLength(5);
    expect(allFacts.length).toBeGreaterThanOrEqual(45);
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
    for (const r of PMAY_U2_BLC_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.application.opensOn).toBeNull();
      expect(r.vertical).toBe('BLC');
    }
  });
  it('does not repeat a fact id already held in the overview record', () => {
    const existing = new Set(Object.keys(PMAY_U2_RECORDS.find((r) => r.id === 'pmay-u2-blc').facts));
    const mine = allFacts.map((x) => x.key).filter((k) => existing.has(k));
    // Shared names are allowed only where the content differs; none of these may copy the overview text.
    for (const k of mine) {
      const a = PMAY_U2_RECORDS.find((r) => r.id === 'pmay-u2-blc').facts[k].value;
      const b = allFacts.find((x) => x.key === k).f.value;
      expect(a).not.toBe(b);
    }
  });
  it('cross-references the existing records by id', () => {
    const ids = new Set(PMAY_U2_RECORDS.map((r) => r.id));
    for (const ref of CROSS_REFERENCES.filter((c) => c.file.includes('issue2441'))) {
      for (const id of ref.recordIds) expect(ids.has(id), id).toBe(true);
    }
  });
});

describe('status', () => {
  it('never shows open and says no date is promised', () => {
    const s = guideStatus(PMAY_U2_BLC_RECORDS, NOW);
    expect(s.showAsOpen).toBe(false);
    expect(s.label).toBe('no_open_window_announced');
    expect(s.explanation).toMatch(/3 or 6 months/);
  });
  it('shows open only with a dated notice and approval (synthetic record)', () => {
    // TEST DATA ONLY: placeholder host and dates, not a real notice.
    const rec = {
      id: 'test-blc', name: 'TEST DATA', kind: 'process', vertical: 'BLC', administeringBody: 'TEST DATA', sourceUrl: 'https://example.gov.in/t',
      lastVerifiedOn: '2099-03-01', reviewStatus: 'approved', application: { opensOn: '2099-03-01', closesOn: '2099-03-31', noticeUrl: 'https://example.gov.in/n' }, facts: {},
    };
    expect(guideStatus([rec], at('2099-03-10')).showAsOpen).toBe(true);
    expect(guideStatus([{ ...rec, reviewStatus: 'pending_review' }], at('2099-03-10')).showAsOpen).toBe(false);
  });
});

describe('guide and journey', () => {
  it('orders records and withholds stale facts', () => {
    const g = buildGuide(PMAY_U2_BLC_RECORDS, NOW);
    expect(g.records[0].id).toBe('pmay-u2-blc-online-application');
    expect(g.missingRecords).toEqual([]);
    const old = buildGuide(PMAY_U2_BLC_RECORDS, at('2027-06-01'));
    expect(old.records.every((r) => r.facts.length === 0 && r.withheld.every((w) => w.state === 'stale'))).toBe(true);
  });
  it('resolves ten ordered journey steps, all shown now and withheld when stale', () => {
    const steps = buildJourney(PMAY_U2_BLC_RECORDS, BLC_JOURNEY, NOW);
    expect(steps.map((s) => s.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(steps.every((s) => s.state === 'shown')).toBe(true);
    expect(buildJourney(PMAY_U2_BLC_RECORDS, BLC_JOURNEY, at('2027-06-01')).every((s) => s.state === 'withheld')).toBe(true);
  });
  it('throws on a missing reference', () => {
    expect(() => buildJourney(PMAY_U2_BLC_RECORDS, [{ order: 1, id: 'x', title: 'x', where: 'x', refs: [['pmay-u2-blc-pipeline', 'nope']] }], NOW)).toThrow(/missing fact/);
  });
});

describe('release eligibility (para 9.7.8)', () => {
  it('reproduces the guideline example of 100, 75 and 50', () => {
    const r = releaseEligibility({ total: 100, atLintelOrBeyond: 75, completed: 50 });
    expect([r.firstInstalment.beneficiaries, r.secondInstalment.beneficiaries, r.thirdInstalment.beneficiaries]).toEqual([100, 75, 50]);
    expect([r.firstInstalment.share, r.secondInstalment.share, r.thirdInstalment.share]).toEqual([40, 40, 20]);
    expect(r.independentOfOtherHouses).toBe(true);
    expect(r.paymentDatePromised).toBe(false);
  });
  it('rejects impossible counts', () => {
    expect(() => releaseEligibility({ total: 10, atLintelOrBeyond: 11, completed: 0 })).toThrow();
    expect(() => releaseEligibility({ total: 10, atLintelOrBeyond: 5, completed: 6 })).toThrow();
    expect(() => releaseEligibility({ total: -1, atLintelOrBeyond: 0, completed: 0 })).toThrow();
    expect(() => releaseEligibility({ total: 1.5, atLintelOrBeyond: 0, completed: 0 })).toThrow();
  });
});

describe('readiness check', () => {
  const allYes = Object.fromEntries(READINESS_ITEMS.map((i) => [i.key, 'yes']));
  it('never says eligible and flags conflicts and unsure answers', () => {
    const ok = readinessCheck(PMAY_U2_BLC_RECORDS, READINESS_ITEMS, allYes, NOW);
    expect(ok.summary).toBe('no_conflicts_with_stated_answers');
    expect(JSON.stringify(ok)).not.toMatch(/"eligible"/);
    const no = readinessCheck(PMAY_U2_BLC_RECORDS, READINESS_ITEMS, { ...allYes, noPuccaAnywhere: 'no' }, NOW);
    expect(no.summary).toBe('conflicts_found');
    expect(no.results[0].status).toBe('conflicts_with_declaration');
    expect(no.results[0].clause.locator).toMatch(/Annexure-2A/);
    const unsure = readinessCheck(PMAY_U2_BLC_RECORDS, READINESS_ITEMS, { ...allYes, ownsLandWithDocuments: 'unsure' }, NOW);
    expect(unsure.summary).toBe('some_to_confirm');
  });
  it('rejects extra keys, bad values and identifiers', () => {
    expect(() => readinessCheck(PMAY_U2_BLC_RECORDS, READINESS_ITEMS, { ...allYes, aadhaar: '1234 5678 9012' }, NOW)).toThrow(/not accepted/);
    expect(() => readinessCheck(PMAY_U2_BLC_RECORDS, READINESS_ITEMS, { ...allYes, noPuccaAnywhere: 'maybe' }, NOW)).toThrow();
    expect(() => readinessCheck(PMAY_U2_BLC_RECORDS, READINESS_ITEMS, { ...allYes, noPuccaAnywhere: '9876543210' }, NOW)).toThrow();
    expect(() => readinessCheck(PMAY_U2_BLC_RECORDS, READINESS_ITEMS, {}, NOW)).toThrow();
  });
  it('marks a clause withheld once its source is stale', () => {
    const r = readinessCheck(PMAY_U2_BLC_RECORDS, READINESS_ITEMS, allYes, at('2027-06-01'));
    expect(r.results.every((x) => x.clause === null && x.clauseState === 'stale')).toBe(true);
  });
});

describe('printable sheet', () => {
  it('prints locators, review state and the fraud warning', () => {
    const text = printableGuide(PMAY_U2_BLC_RECORDS, NOW, FRAUD_WARNING).join('\n');
    expect(text).toMatch(/not an approval or an application/);
    expect(text).toMatch(/Annexure-2A/);
    expect(text).toMatch(/awaiting maintainer review/);
    expect(FRAUD_WARNING).toMatch(/does not collect Aadhaar numbers, OTPs, passwords, bank details or any fee/);
  });
});
