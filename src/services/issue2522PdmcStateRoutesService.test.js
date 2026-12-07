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
} from './issue2522PdmcStateRoutesService.js';
import { BENEFIT_TYPES, NOT_READ, OFFICIAL_LINKS, PDMC_STATE_RECORDS, RESEARCH_NOTES, SAFETY_WARNINGS } from '../data/issue2522PdmcStateRoutesData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => PDMC_STATE_RECORDS.find((r) => r.id === id);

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
  it('has 4 records and 39 sourced facts, each with source, locator, short quote, verified date and a date or basis', () => {
    expect(PDMC_STATE_RECORDS).toHaveLength(4);
    expect(new Set(PDMC_STATE_RECORDS.map((r) => r.id)).size).toBe(4);
    let n = 0;
    for (const r of PDMC_STATE_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.sourceUrl).toMatch(/^https:\/\/([a-z.]+\.)?(gov\.in|nic\.in)\//);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(39);
  });
  it('all records are pending review, use an allowed benefit type and have no farmer application window', () => {
    for (const r of PDMC_STATE_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.window).toBeNull();
    }
  });
  it('states the 2025 central rates and what the farmer pays, and that credit is a separate repayable loan', () => {
    const c = byId('pdmc-2025-central-assistance');
    expect(c.benefitType).toBe('subsidy');
    expect(c.facts.rates.value).toMatch(/55% for small and marginal farmers and 45% for other farmers/);
    expect(c.facts.gst.value).toMatch(/includes the applicable GST/);
    expect(c.facts.deviation.value).toMatch(/borne by the farmer/);
    expect(c.facts.creditGap.value).toMatch(/loan to be repaid, separate from the subsidy/);
    expect(c.facts.priority.value).toMatch(/not an eligibility bar/);
    expect(BENEFIT_TYPES.subsidy).toMatch(/not a free system/);
    expect(SAFETY_WARNINGS[0]).toMatch(/not a free irrigation system/);
  });
  it('shows Puducherry 100% and 90% as the UT top-up and not as a central or other-state rate', () => {
    const p = byId('puducherry-pdmc-2025-gazette');
    expect(p.facts.pattern.value).toMatch(/100% subsidy to small and marginal farmers and 90% to other farmers/);
    expect(p.facts.topUp.value).toMatch(/State top-up|State adds a top-up/);
    expect(p.regions).toEqual(['puducherry']);
    expect(RESEARCH_NOTES.find((n) => n.id === 'state-rates-differ').text).toMatch(/not shown as the rate for any other state/);
    expect(p.facts.limit.value).toMatch(/farmer bears any cost above/);
  });
  it('lists the Puducherry land and water conditions and documents as a state rule, separate from the central rule', () => {
    const p = byId('puducherry-pdmc-2025-gazette').facts;
    expect(p.land.value).toMatch(/own or leased tubewell/);
    expect(p.minLand.value).toMatch(/0\.20 hectare for drip/);
    expect(p.documents.value).toMatch(/does not collect them/);
    expect(RESEARCH_NOTES.find((n) => n.id === 'no-central-land-water-rule').text).toMatch(/not shown as central rules/);
  });
  it('treats the Tamil Nadu firm-registration deadline as a company notice that has passed, not a farmer window', () => {
    const t = byId('tamil-nadu-tanhoda-micro-irrigation-notices');
    expect(t.facts.firms.value).toMatch(/for companies, not farmers/);
    expect(t.application.note).toMatch(/not a farmer window/);
    expect(t.application.window).toBeNull();
    expect(t.facts.listing.value).toMatch(/not to a gov\.in page/);
  });
  it('is honest about states that could not be read', () => {
    expect(NOT_READ.join(' ')).toMatch(/Uttar Pradesh and Haryana/);
    expect(NOT_READ.join(' ')).toMatch(/certificate checks on nothing was read/);
    expect(RESEARCH_NOTES.map((n) => n.id)).toContain('sibling-2502');
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    expect(OFFICIAL_LINKS[0].purpose).toMatch(/not a farmer form/);
    const keys = new Set(PDMC_STATE_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
});

describe('status on 2026-12-07', () => {
  it('no application is ever shown as open', () => {
    for (const r of PDMC_STATE_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.applications.state).toBe('not_announced');
      expect(v.status.status).not.toBe(RECORD_STATUS.OPEN);
    }
  });
  it('central records are ongoing per a June 2026 source, applications not announced', () => {
    for (const id of ['pdmc-2025-central-assistance', 'pdmc-2025-process-inspection-grievance']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
      expect(v.statusText).toMatch(/Whether applications are open was not announced/);
    }
  });
  it('Puducherry (March 2025 gazette) is older than a year and Tamil Nadu has no dated source: neither is confirmed', () => {
    expect(evaluateRecord(byId('puducherry-pdmc-2025-gazette'), TODAY).status.status).toBe(RECORD_STATUS.SOURCE_OLD);
    expect(evaluateRecord(byId('tamil-nadu-tanhoda-micro-irrigation-notices'), TODAY).status.status).toBe(RECORD_STATUS.SOURCE_UNDATED);
    const g = listRecords(PDMC_STATE_RECORDS, TODAY);
    expect(g.current.map((v) => v.id)).toEqual(['pdmc-2025-central-assistance', 'pdmc-2025-process-inspection-grievance']);
    expect(g.unconfirmed.map((v) => v.id)).toEqual(['puducherry-pdmc-2025-gazette', 'tamil-nadu-tanhoda-micro-irrigation-notices']);
  });
  it('turns stale after 90 days and is never current then', () => {
    const v = evaluateRecord(byId('pdmc-2025-central-assistance'), at('2027-03-08'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(evaluateRecord(byId('pdmc-2025-central-assistance'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
  it('an unreviewed record with an in-range window is never open', () => {
    const r = rec({ application: { route: 'online', selfRegistration: 'x', window: { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/n' }, note: 'T' } });
    expect(evaluateWindow(r, TODAY).state).toBe('dates_in_range_pending_review');
    expect(evaluateRecord(r, TODAY).showAsCurrent).toBe(false);
  });
});

describe('application journeys', () => {
  it('central and Puducherry journeys are numbered and every step points at existing facts', () => {
    for (const [id, count] of [['pdmc-2025-process-inspection-grievance', 6], ['puducherry-pdmc-2025-gazette', 5]]) {
      const r = byId(id);
      expect(r.steps.map((s) => s.n)).toEqual(Array.from({ length: count }, (_, i) => i + 1));
      for (const s of r.steps) for (const k of s.factKeys) expect(Object.keys(r.facts)).toContain(k);
      expect(journeyFor(r, TODAY).every((s) => s.fullySourced && s.sources.length > 0)).toBe(true);
    }
  });
  it('drops step sources when facts are stale', () => {
    const j = journeyFor(byId('puducherry-pdmc-2025-gazette'), at('2027-03-08'));
    expect(j[2].fullySourced).toBe(false);
    expect(j[2].sources).toHaveLength(0);
  });
  it('covers inspection within 60 days, QR code, toll-free grievance number and state-specific numbers', () => {
    const f = byId('pdmc-2025-process-inspection-grievance').facts;
    expect(f.inspection.value).toMatch(/within 60 days/);
    expect(f.qr.value).toMatch(/QR code/);
    expect(f.tollFree.value).toMatch(/not given in the guideline/);
  });
  it('tells people that nothing says the scheme is open and not to upload documents here', () => {
    expect(byId('pdmc-2025-process-inspection-grievance').steps[0].text).toMatch(/Nothing here says it is open/);
    expect(byId('puducherry-pdmc-2025-gazette').steps[2].text).toMatch(/do not upload them here/);
    expect(byId('pdmc-2025-process-inspection-grievance').facts.aadhaar.value).toMatch(/never on this service/);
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
    const lines = printableGuide(PDMC_STATE_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    const tg = lines.find((l) => l.startsWith('- Puducherry (UT)'));
    expect(tg).toMatch(/Not confirmed as running/);
    expect(tg).toMatch(/Awaiting maintainer review/);
    expect(lines.some((l) => l.includes('pib.gov.in') && l.includes('published 2026-06-30') && l.includes('verified 2026-12-07'))).toBe(true);
    expect(lines.some((l) => l.includes('styandptg.py.gov.in') && l.includes('published 2025-03-19'))).toBe(true);
    expect(lines.some((l) => l.includes('published not printed'))).toBe(true);
    expect(lines.some((l) => /Step 5:/.test(l))).toBe(true);
  });
});
