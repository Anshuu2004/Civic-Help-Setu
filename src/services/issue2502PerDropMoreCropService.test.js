import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  evaluateFact,
  evaluateRecord,
  evaluateWindow,
  journeyFor,
  listRecords,
  printableGuide,
} from './issue2502PerDropMoreCropService.js';
import { BENEFIT_TYPES, NOT_READ, OFFICIAL_LINKS, PDMC_RECORDS, RESEARCH_NOTES, SAFETY_WARNINGS } from '../data/issue2502PerDropMoreCropData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => PDMC_RECORDS.find((r) => r.id === id);

// TEST DATA ONLY: placeholder host, dates and wording; not a real scheme or amount.
const fact = (over = {}) => ({
  value: 'Test data.', sourceUrl: 'https://example.gov.in/test', publishedOn: '2026-08-06', dateBasis: 'Test.',
  locator: 'TEST DATA section 1', quote: 'test quote', lastVerifiedOn: '2026-12-01', ...over,
});
const rec = (over = {}) => ({
  id: 'test-record', name: 'TEST DATA', kind: 'service', scheme: 'TEST DATA', benefitType: 'service',
  administeringBody: 'TEST DATA body', geographicCoverage: 'TEST DATA', programme: { statusKnownOn: '2026-11-01', historical: false },
  application: { route: 'online', selfRegistration: 'x', window: null, note: 'TEST DATA' }, reviewStatus: 'pending_review',
  version: 1, related: [], facts: { benefit: fact() }, steps: [], history: [], ...over,
});

describe('researched records', () => {
  it('has 6 records and 43 sourced facts, each with source, locator, short quote, verified date and a date or basis', () => {
    expect(PDMC_RECORDS).toHaveLength(6);
    expect(new Set(PDMC_RECORDS.map((r) => r.id)).size).toBe(6);
    let n = 0;
    for (const r of PDMC_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.sourceUrl).toMatch(/^https:\/\/([a-z.]+\.)?(gov\.in|nic\.in)\//);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(43);
  });
  it('all records are pending review, use an allowed benefit type and have no application window', () => {
    for (const r of PDMC_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.window).toBeNull();
    }
  });
  it('states rates as printed and says the farmer pays the balance, so it is a subsidy and not a free system', () => {
    const c = byId('pdmc-central-assistance-rules');
    expect(c.benefitType).toBe('subsidy');
    expect(c.facts.rates.value).toMatch(/55% for small and marginal farmers and 45% for other farmers/);
    expect(c.facts.lowerOfTwo.value).toMatch(/pays the balance/);
    expect(c.facts.ceiling.value).toMatch(/five hectares/);
    expect(c.facts.repeat.value).toMatch(/seven years/);
    expect(c.facts.fundingShare.value).toMatch(/60:40/);
    expect(BENEFIT_TYPES.subsidy).toMatch(/not a free system/);
    expect(SAFETY_WARNINGS[0]).toMatch(/not a free irrigation system/);
  });
  it('keeps eligibility separate from priority', () => {
    const e = byId('pdmc-eligibility-and-priority').facts;
    expect(e.allocationPriority.value).toMatch(/priority for state allocation, not an eligibility bar/);
    expect(e.scpTsp.value).toMatch(/priority/);
    expect(e.leased.value).toMatch(/seven years/);
    expect(RESEARCH_NOTES.find((n) => n.id === 'no-land-or-water-eligibility-found').text).toMatch(/not stated as central requirements/);
  });
  it('does not present Telangana rates as the central or another state rate', () => {
    const t = byId('telangana-tgmip-micro-irrigation');
    expect(t.facts.scst.value).toMatch(/90%/);
    expect(t.facts.scst.value).toMatch(/higher than the central 55% and 45%/);
    expect(t.regions).toEqual(['telangana']);
    expect(RESEARCH_NOTES.find((n) => n.id === 'central-rates-vs-state-rates').text).toMatch(/Neither is shown as the rate for another state/);
  });
  it('is honest that the guideline is old and that nothing was read for most states', () => {
    expect(RESEARCH_NOTES.find((n) => n.id === 'guideline-age').text).toMatch(/not confirmed as the current ones/);
    expect(NOT_READ.join(' ')).toMatch(/PM-RKVY operational guidelines/);
    expect(NOT_READ.join(' ')).toMatch(/no state-wise registration link beyond Telangana/);
    expect(byId('maharashtra-mahadbt-pdmc-listing').application.note).toMatch(/were not read/);
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    expect(OFFICIAL_LINKS[0].purpose).toMatch(/Not a farmer registration form/);
    const keys = new Set(PDMC_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
});

describe('status on 2026-12-07', () => {
  it('no application is ever shown as open', () => {
    for (const r of PDMC_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.applications.state).toBe('not_announced');
      expect(v.status.status).not.toBe(RECORD_STATUS.OPEN);
    }
  });
  it('central records are ongoing per a June 2026 source, with applications not announced', () => {
    for (const id of ['pdmc-central-assistance-rules', 'pdmc-eligibility-and-priority', 'pdmc-application-and-release-journey', 'pdmc-programme-status']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
      expect(v.statusText).toMatch(/Whether applications are open was not announced/);
    }
  });
  it('the undated state pages are not confirmed as running', () => {
    for (const id of ['telangana-tgmip-micro-irrigation', 'maharashtra-mahadbt-pdmc-listing']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.SOURCE_UNDATED);
      expect(v.showAsCurrent).toBe(false);
    }
  });
  it('groups 4 as current-per-source and 2 as unconfirmed', () => {
    const g = listRecords(PDMC_RECORDS, TODAY);
    expect(g.current).toHaveLength(4);
    expect(g.unconfirmed.map((v) => v.id)).toEqual(['telangana-tgmip-micro-irrigation', 'maharashtra-mahadbt-pdmc-listing']);
    expect(g.closed).toHaveLength(0);
    expect(g.historical).toHaveLength(0);
  });
  it('turns stale after 90 days and is never current then', () => {
    const v = evaluateRecord(byId('pdmc-central-assistance-rules'), at('2027-03-08'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(evaluateRecord(byId('pdmc-central-assistance-rules'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
  it('a status source older than a year is not confirmed as running', () => {
    const r = { ...byId('pdmc-central-assistance-rules'), programme: { statusKnownOn: '2025-12-06', historical: false } };
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.SOURCE_OLD);
  });
  it('an unreviewed record with an in-range window is never open', () => {
    const r = rec({ application: { route: 'online', selfRegistration: 'x', window: { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/n' }, note: 'T' } });
    expect(evaluateWindow(r, TODAY).state).toBe('dates_in_range_pending_review');
    expect(evaluateRecord(r, TODAY).showAsCurrent).toBe(false);
  });
});

describe('application journey', () => {
  const r = byId('pdmc-application-and-release-journey');
  it('has seven numbered steps and every step points at existing facts', () => {
    expect(r.steps.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const s of r.steps) for (const k of s.factKeys) expect(Object.keys(r.facts)).toContain(k);
  });
  it('sources every step when facts are fresh and drops sources when stale', () => {
    expect(journeyFor(r, TODAY).every((s) => s.basis === 'sourced' && s.fullySourced && s.sources.length > 0)).toBe(true);
    const j = journeyFor(r, at('2027-03-08'));
    expect(j[2].fullySourced).toBe(false);
    expect(j[2].sources).toHaveLength(0);
  });
  it('covers supplier choice, pre-approval estimate, inspection and subsidy release', () => {
    expect(r.facts.choice.value).toMatch(/free to buy from any manufacturer/);
    expect(r.facts.design.value).toMatch(/approves the estimate, issues a work order/);
    expect(r.facts.release.value).toMatch(/after physical verification/);
    expect(r.facts.inspection.value).toMatch(/joint inspection teams/);
  });
  it('gives Telangana status tracking as printed and says the central step is not an open window', () => {
    expect(byId('telangana-tgmip-micro-irrigation').facts.tracking.value).toMatch(/five SMS alerts/);
    expect(r.steps[0].text).toMatch(/Nothing here says it is open/);
    expect(r.steps[2].text).toMatch(/do not upload them here/);
  });
});

describe('fact checks', () => {
  it('accepts a complete fact and withholds incomplete ones', () => {
    expect(evaluateFact(fact(), TODAY)).toEqual({ shown: true, state: 'verified', notes: [] });
    expect(evaluateFact(fact({ locator: '' }), TODAY).shown).toBe(false);
    expect(evaluateFact(fact({ sourceUrl: 'https://example.com/x' }), TODAY).shown).toBe(false);
    expect(evaluateFact(fact({ quote: Array(26).fill('w').join(' ') }), TODAY).notes).toEqual(['quote_over_25_words']);
    expect(evaluateFact(fact({ publishedOn: null, dateBasis: '' }), TODAY).shown).toBe(false);
  });
  it('a record with no shown fact is unverified and not current', () => {
    const v = evaluateRecord(rec({ facts: { a: fact({ sourceUrl: 'https://example.com' }) } }), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.UNVERIFIED);
    expect(v.showAsCurrent).toBe(false);
  });
});

describe('printable guide', () => {
  it('carries source, locator and dates and labels unconfirmed and unreviewed records', () => {
    const lines = printableGuide(PDMC_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    const tg = lines.find((l) => l.startsWith('- Telangana: Micro Irrigation Project'));
    expect(tg).toMatch(/Ask the official office/);
    expect(tg).toMatch(/Awaiting maintainer review/);
    expect(lines.some((l) => l.includes('pib.gov.in') && l.includes('published 2026-06-30') && l.includes('verified 2026-12-07'))).toBe(true);
    expect(lines.some((l) => l.includes('published not printed'))).toBe(true);
    expect(lines.some((l) => /Step 6:/.test(l))).toBe(true);
  });
});
