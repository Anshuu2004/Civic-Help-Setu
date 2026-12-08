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
} from './issue2539SbmgIhhlService.js';
import { BENEFIT_TYPES, NOT_READ, OFFICIAL_LINKS, SBMG_RECORDS, RESEARCH_NOTES, SAFETY_WARNINGS } from '../data/issue2539SbmgIhhlData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => SBMG_RECORDS.find((r) => r.id === id);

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
  it('has 4 records and 31 sourced facts, each with source, locator, short quote, verified date and a date or basis', () => {
    expect(SBMG_RECORDS).toHaveLength(4);
    expect(new Set(SBMG_RECORDS.map((r) => r.id)).size).toBe(4);
    let n = 0;
    for (const r of SBMG_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.sourceUrl).toMatch(/^https:\/\/([a-z.]+\.)?(gov\.in|nic\.in)\//);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(31);
  });
  it('all records are pending review, use an allowed benefit type and have no application window', () => {
    for (const r of SBMG_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.window).toBeNull();
    }
  });
  it('states Rs 12,000 as "up to" and as an incentive toward a toilet the household builds, not a free bathroom', () => {
    const b = byId('sbmg-ihhl-incentive');
    expect(b.benefitType).toBe('incentive');
    expect(b.facts.amount.value).toMatch(/up to Rs\. 12,000/);
    expect(b.facts.notFullCost.value).toMatch(/not meant to cover the full cost/);
    expect(b.facts.faqNotReimbursement.value).toMatch(/not a reimbursement/);
    expect(b.facts.dbt.value).toMatch(/Direct Benefit Transfer/);
    expect(BENEFIT_TYPES.incentive).toMatch(/not a free bathroom/);
    expect(SAFETY_WARNINGS[0]).toMatch(/not a free toilet built for you/);
  });
  it('does not use the Phase I FAQ shares for Phase II and keeps a state\'s higher amount as the state\'s decision', () => {
    expect(RESEARCH_NOTES.find((n) => n.id === 'faq-phase-one-figures').text).toMatch(/not used here for Phase II/);
    expect(JSON.stringify(SBMG_RECORDS)).not.toMatch(/7,?200/);
    expect(byId('sbmg-ihhl-incentive').facts.higher.value).toMatch(/the state's decision/);
  });
  it('keeps eligibility separate from priority order and lists the groups as printed', () => {
    const e = byId('sbmg-ihhl-eligibility-and-priority').facts;
    expect(e.eligible.value).toMatch(/BPL households/);
    expect(e.eligible.value).toMatch(/women-headed households/);
    expect(e.order.value).toMatch(/priority order, not an extra eligibility test/);
    expect(e.newOnly.value).toMatch(/Only new eligible households/);
    expect(e.repair.value).toMatch(/No incentive amount for repair is stated/);
  });
  it('says the guideline gives no evidence list or payment stage percentages', () => {
    expect(RESEARCH_NOTES.find((n) => n.id === 'no-central-evidence-list').text).toMatch(/no list of documents/);
    expect(byId('sbmg-ihhl-process-evidence-and-portal').facts.stagePayment.value).toMatch(/not given in the central guideline/);
  });
  it('shows the portal listing without claiming a direct registration link is open', () => {
    const p = byId('sbmg-ihhl-process-evidence-and-portal');
    expect(p.application.selfRegistration).toBe('portal_listed_not_opened');
    expect(p.facts.portalSignIn.value).toMatch(/official site only/);
    expect(OFFICIAL_LINKS.find((l) => l.url.includes('sbm_dbt')).purpose).toMatch(/were not opened/);
  });
  it('records the grievance link as not working and the academy number as the academy\'s', () => {
    const c = byId('sbmg-contacts-and-status').facts;
    expect(c.grievanceListing.value).toMatch(/HTTP 500/);
    expect(c.grievanceListing.value).toMatch(/not recorded as working/);
    expect(c.academy.value).toMatch(/does not say it takes household incentive complaints/);
    expect(NOT_READ.join(' ')).toMatch(/returned HTTP 500/);
  });
  it('is honest that Phase II was approved to 2024-25 and no extension was found', () => {
    const n = RESEARCH_NOTES.find((x) => x.id === 'phase-period-ended');
    expect(n.text).toMatch(/formal period unconfirmed/);
    expect(n.basis).toMatch(/not proof/);
    expect(byId('sbmg-contacts-and-status').facts.phasePeriod.value).toMatch(/not confirmed beyond/);
    expect(byId('sbmg-ihhl-incentive').programme.period).toMatch(/extension not found/);
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    expect(OFFICIAL_LINKS[0].purpose).toMatch(/Not itself an application form/);
    const keys = new Set(SBMG_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
});

describe('status on 2026-12-07', () => {
  it('no application is ever shown as open', () => {
    for (const r of SBMG_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.applications.state).toBe('not_announced');
      expect(v.status.status).not.toBe(RECORD_STATUS.OPEN);
    }
  });
  it('records backed by the December 2025 review are ongoing per source, applications not announced', () => {
    for (const r of SBMG_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
      expect(v.statusText).toMatch(/Whether applications are open was not announced/);
    }
    expect(listRecords(SBMG_RECORDS, TODAY).current).toHaveLength(4);
  });
  it('the same records are no longer "ongoing" after the status source passes one year (2025-12-16 + 365 days)', () => {
    const r = byId('sbmg-ihhl-incentive');
    const old = { ...r, facts: Object.fromEntries(Object.entries(r.facts).map(([k, f]) => [k, { ...f, lastVerifiedOn: '2026-12-17' }])) };
    expect(evaluateRecord(old, at('2026-12-17')).status.status).toBe(RECORD_STATUS.SOURCE_OLD);
    expect(evaluateRecord(old, at('2026-12-17')).showAsCurrent).toBe(false);
  });
  it('turns stale after 90 days and is never current then', () => {
    const v = evaluateRecord(byId('sbmg-ihhl-incentive'), at('2027-03-08'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    const day90 = evaluateRecord(byId('sbmg-ihhl-incentive'), at('2027-03-07'));
    expect(day90.facts.length).toBeGreaterThan(0);
    expect(day90.status.status).toBe(RECORD_STATUS.SOURCE_OLD);
    expect(day90.showAsCurrent).toBe(false);
  });
  it('an unreviewed record with an in-range window is never open', () => {
    const r = rec({ application: { route: 'online', selfRegistration: 'x', window: { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/n' }, note: 'T' } });
    expect(evaluateWindow(r, TODAY).state).toBe('dates_in_range_pending_review');
    expect(evaluateRecord(r, TODAY).showAsCurrent).toBe(false);
  });
});

describe('application journey', () => {
  const r = byId('sbmg-ihhl-process-evidence-and-portal');
  it('has five numbered steps and every sourced step points at existing facts', () => {
    expect(r.steps.map((s) => s.n)).toEqual([1, 2, 3, 4, 5]);
    for (const s of r.steps) for (const k of s.factKeys) expect(Object.keys(r.facts)).toContain(k);
  });
  it('marks guidance steps, sources the rest, and drops sources when stale', () => {
    const j = journeyFor(r, TODAY);
    expect(j[0].basis).toBe('guidance');
    expect(j[1].basis).toBe('guidance');
    expect(j.slice(2).every((s) => s.basis === 'sourced' && s.fullySourced && s.sources.length > 0)).toBe(true);
    const stale = journeyFor(r, at('2027-03-08'));
    expect(stale[2].fullySourced).toBe(false);
    expect(stale[2].sources).toHaveLength(0);
  });
  it('tells people that nothing says the incentive is open, and not to upload documents here', () => {
    expect(r.steps[1].text).toMatch(/Nothing here says the incentive is open now/);
    expect(r.steps[4].text).toMatch(/do not upload them here/);
    expect(r.steps[0].text).toMatch(/not an eligibility decision/);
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
    const lines = printableGuide(SBMG_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    const tg = lines.find((l) => l.startsWith('- SBM-Gramin: the Rs 12,000 incentive'));
    expect(tg).toMatch(/Whether applications are open was not announced/);
    expect(tg).toMatch(/Awaiting maintainer review/);
    expect(lines.some((l) => l.includes('pib.gov.in') && l.includes('published 2020-02-19') && l.includes('verified 2026-12-07'))).toBe(true);
    expect(lines.some((l) => l.includes('swachhbharatmission.ddws.gov.in') && l.includes('published not printed'))).toBe(true);
    expect(lines.some((l) => l.includes('published not printed'))).toBe(true);
    expect(lines.some((l) => /Step 4:/.test(l))).toBe(true);
  });
});
