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
} from './issue2540SbmuIhhlService.js';
import { BENEFIT_TYPES, EXTRA_OFFICIAL_HOSTS, NOT_READ, OFFICIAL_LINKS, SBMU_RECORDS, RESEARCH_NOTES, SAFETY_WARNINGS } from '../data/issue2540SbmuIhhlData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => SBMU_RECORDS.find((r) => r.id === id);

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
  it('has 4 records and 26 sourced facts, each with source, locator, short quote, verified date and a date or basis', () => {
    expect(SBMU_RECORDS).toHaveLength(4);
    expect(new Set(SBMU_RECORDS.map((r) => r.id)).size).toBe(4);
    let n = 0;
    for (const r of SBMU_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.sourceUrl).toMatch(/^https:\/\/([a-z.]+\.)?(gov\.in|nic\.in|sbmurban\.org)\//);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(26);
  });
  it('all records are pending review, use an allowed benefit type and have no application window', () => {
    for (const r of SBMU_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.window).toBeNull();
    }
  });
  it('states central and State shares as printed and does not invent a beneficiary contribution', () => {
    const c = byId('sbmu-ihhl-central-share');
    expect(c.facts.centralShare.value).toMatch(/4,000 for other States and for UTs, and 10,800 for North East/);
    expect(c.facts.stateShare.value).toMatch(/2,667 in other States/);
    expect(c.facts.assumedCost.value).toMatch(/30,000/);
    expect(c.facts.assumedCost.value).toMatch(/no beneficiary contribution is stated/);
    expect(RESEARCH_NOTES.find((n) => n.id === 'no-beneficiary-contribution-stated').text).toMatch(/No contribution is stated here/);
    expect(BENEFIT_TYPES.incentive).toMatch(/do not say it covers the whole cost/);
    expect(SAFETY_WARNINGS[0]).toMatch(/do not say that a free toilet is built for every household/);
  });
  it('covers eligibility, prior funds, tenure and the sewer rule, and separates community toilets', () => {
    const e = byId('sbmu-ihhl-eligibility-and-construction').facts;
    expect(e.priorFunds.value).toMatch(/not eligible to receive funds for a toilet again/);
    expect(e.tenure.value).toMatch(/authorised or unauthorised colonies/);
    expect(e.tenure.value).toMatch(/Tenure security issues are de-linked/);
    expect(e.sewer.value).toMatch(/30 metres/);
    expect(e.sewer.value).toMatch(/no minimum plot size/);
    expect(e.communityToilet.value).toMatch(/Community and public toilets are separate/);
    expect(e.upkeep.value).toMatch(/Beneficiaries are responsible/);
  });
  it('says the guideline sets no minimum space or document list and that state or ULB orders were not read', () => {
    expect(RESEARCH_NOTES.find((n) => n.id === 'no-minimum-space-or-document-list').text).toMatch(/no minimum plot size and no document list/);
    expect(NOT_READ.join(' ')).toMatch(/any ULB or State order/);
  });
  it('gives the application route as the UMANG or mSBM app without claiming either is open', () => {
    const a = byId('sbmu-ihhl-application-verification-payment');
    expect(a.facts.apply.value).toMatch(/UMANG app or the mSBM app/);
    expect(a.application.selfRegistration).toBe('apps_listed_not_opened');
    expect(a.application.note).toMatch(/Neither app was opened/);
    expect(a.facts.verification.value).toMatch(/7 working days/);
    expect(a.facts.aadhaarSeeding.value).toMatch(/this service does not take Aadhaar or bank details/);
  });
  it('is honest that the mission end date beyond 2025-26 is unconfirmed', () => {
    expect(RESEARCH_NOTES.find((n) => n.id === 'mission-period-unconfirmed').text).toMatch(/no end date later than 2025-26 is stated/);
    expect(byId('sbmu-status-and-grievance').facts.review.value).toMatch(/not an extension order/);
    expect(byId('sbmu-ihhl-central-share').programme.period).toMatch(/later end date not confirmed/);
  });
  it('labels the 1969 helpline as a public-toilet checklist item and lists the grievance portal without opening it', () => {
    const g = byId('sbmu-status-and-grievance').facts;
    expect(g.helpline.value).toMatch(/not in the household toilet section/);
    expect(g.pgPortal.value).toMatch(/not opened here/);
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    expect(OFFICIAL_LINKS[0].purpose).toMatch(/Not itself an application form/);
    const keys = new Set(SBMU_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
});

describe('status on 2026-12-07', () => {
  it('no application is ever shown as open', () => {
    for (const r of SBMU_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.applications.state).toBe('not_announced');
      expect(v.status.status).not.toBe(RECORD_STATUS.OPEN);
    }
  });
  it('records backed by May and June 2026 reports are ongoing per source, applications not announced', () => {
    for (const r of SBMU_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
      expect(v.statusText).toMatch(/Whether applications are open was not announced/);
    }
    expect(listRecords(SBMU_RECORDS, TODAY).current).toHaveLength(4);
  });
  it('a status source older than a year is not confirmed as running', () => {
    const r = { ...byId('sbmu-ihhl-central-share'), programme: { statusKnownOn: '2025-12-06', historical: false } };
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.SOURCE_OLD);
    expect(evaluateRecord(r, TODAY).showAsCurrent).toBe(false);
  });
  it('turns stale after 90 days and is never current then', () => {
    const v = evaluateRecord(byId('sbmu-ihhl-central-share'), at('2027-03-08'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(evaluateRecord(byId('sbmu-ihhl-central-share'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
  it('an unreviewed record with an in-range window is never open', () => {
    const r = rec({ application: { route: 'online', selfRegistration: 'x', window: { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/n' }, note: 'T' } });
    expect(evaluateWindow(r, TODAY).state).toBe('dates_in_range_pending_review');
    expect(evaluateRecord(r, TODAY).showAsCurrent).toBe(false);
  });
});

describe('application journey', () => {
  const r = byId('sbmu-ihhl-application-verification-payment');
  it('has six numbered steps and every sourced step points at existing facts', () => {
    expect(r.steps.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6]);
    for (const s of r.steps) for (const k of s.factKeys) expect(Object.keys(r.facts)).toContain(k);
  });
  it('marks guidance steps, sources the rest, and drops sources when stale', () => {
    const j = journeyFor(r, TODAY);
    expect(j.map((s) => s.basis)).toEqual(['guidance', 'sourced', 'sourced', 'guidance', 'sourced', 'sourced']);
    expect(j.filter((s) => s.basis === 'sourced').every((s) => s.fullySourced && s.sources.length > 0)).toBe(true);
    const stale = journeyFor(r, at('2027-03-08'));
    expect(stale[2].fullySourced).toBe(false);
    expect(stale[2].sources).toHaveLength(0);
  });
  it('tells people that nothing says applications are open, and not to upload documents here', () => {
    expect(r.steps[0].text).toMatch(/Nothing here says they are open/);
    expect(r.steps[1].text).toMatch(/do not upload them here/);
  });
});

describe('accepted hosts', () => {
  it('accepts sbmurban.org only as an exact host or subdomain, with a recorded reason and a note to confirm', () => {
    expect(Object.keys(EXTRA_OFFICIAL_HOSTS)).toEqual(['sbmurban.org']);
    expect(EXTRA_OFFICIAL_HOSTS['sbmurban.org']).toMatch(/maintainer to confirm/);
    expect(evaluateFact(fact({ sourceUrl: 'https://sbmurban.org/x' }), TODAY).shown).toBe(true);
    expect(evaluateFact(fact({ sourceUrl: 'https://www.sbmurban.org/x' }), TODAY).shown).toBe(true);
    expect(evaluateFact(fact({ sourceUrl: 'https://sbmurban.org.evil.com/x' }), TODAY).notes).toEqual(['non_official_domain']);
    expect(evaluateFact(fact({ sourceUrl: 'https://notsbmurban.org/x' }), TODAY).shown).toBe(false);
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
    const lines = printableGuide(SBMU_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    const tg = lines.find((l) => l.startsWith('- SBM-Urban 2.0: central and State shares'));
    expect(tg).toMatch(/Whether applications are open was not announced/);
    expect(tg).toMatch(/Awaiting maintainer review/);
    expect(lines.some((l) => l.includes('pib.gov.in') && l.includes('published 2021-10-12') && l.includes('verified 2026-12-07'))).toBe(true);
    expect(lines.some((l) => l.includes('sbmurban.org') && l.includes('published not printed'))).toBe(true);
    expect(lines.some((l) => l.includes('published not printed'))).toBe(true);
    expect(lines.some((l) => /Step 5:/.test(l))).toBe(true);
  });
});
