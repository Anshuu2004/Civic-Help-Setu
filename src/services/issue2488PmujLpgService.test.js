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
} from './issue2488PmujLpgService.js';
import { BENEFIT_TYPES, NOT_READ, OFFICIAL_LINKS, PMUY_RECORDS, RESEARCH_NOTES, SAFETY_WARNINGS } from '../data/issue2488PmujLpgData.js';
import { ASSET_SCHEME_RECORDS } from '../data/issue2465AssetEligibilityData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => PMUY_RECORDS.find((r) => r.id === id);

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
  it('has 6 records and 32 sourced facts, each with source, locator, short quote, verified date and a date or basis', () => {
    expect(PMUY_RECORDS).toHaveLength(6);
    expect(new Set(PMUY_RECORDS.map((r) => r.id)).size).toBe(6);
    let n = 0;
    for (const r of PMUY_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.sourceUrl).toMatch(/^https:\/\/(www\.)?(pmuy|pib)\.gov\.in\//);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(32);
  });
  it('all records are pending review, use an allowed benefit type and have no application window', () => {
    for (const r of PMUY_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.window).toBeNull();
    }
  });
  it('states amounts only as printed, and records the cash-assistance conflict instead of choosing', () => {
    const b = byId('pmuy-connection-benefit').facts;
    expect(b.cashAssistanceAbout.value).toMatch(/Rs\. 1600/);
    expect(b.cashAssistanceHome.value).toMatch(/2050/);
    expect(b.cashAssistanceHome.value).toMatch(/disagree/);
    expect(RESEARCH_NOTES.find((n) => n.id === 'cash-assistance-figures-conflict').text).toMatch(/neither is chosen/);
    expect(b.free.value).toMatch(/Beneficiaries pay nothing/);
  });
  it('distinguishes an in-kind connection from a bank-credited subsidy', () => {
    expect(byId('pmuy-connection-benefit').benefitType).toBe('in-kind');
    expect(byId('pmuy-refill-subsidy-june-2026-description').benefitType).toBe('subsidy');
    expect(BENEFIT_TYPES.subsidy).toMatch(/after you buy a refill/);
  });
  it('covers exclusions that the #2465 questionnaire does not hold', () => {
    const e = byId('pmuy-eligibility-and-exclusions').facts;
    expect(Object.keys(e)).toEqual(expect.arrayContaining(['womenOnly', 'pngHolders', 'existingHolder', 'noSale', 'categories']));
    expect(e.pngHolders.value).toMatch(/non-subsidised/);
  });
  it('cross-references #2465 instead of repeating its rules', () => {
    expect(ASSET_SCHEME_RECORDS.map((x) => x.id)).toContain('pmuy-lpg-connection');
    for (const id of ['pmuy-connection-benefit', 'pmuy-eligibility-and-exclusions', 'pmuy-application-and-verification']) {
      expect(byId(id).related[0]).toMatchObject({ directory: '#2465', id: 'pmuy-lpg-connection' });
    }
    expect(PMUY_RECORDS.map((r) => r.id)).not.toContain('pmuy-lpg-connection');
    expect(RESEARCH_NOTES.map((n) => n.relatedRecordId)).toContain('pmuy-lpg-connection');
  });
  it('is honest about what was not read', () => {
    expect(NOT_READ.join(' ')).toMatch(/Contact Us page/);
    expect(NOT_READ.join(' ')).toMatch(/FY 2026-27/);
    expect(RESEARCH_NOTES.find((n) => n.id === 'refill-count-differs').basis).toMatch(/not proof/);
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    expect(OFFICIAL_LINKS[0].purpose).toMatch(/Not itself an application form/);
    const keys = new Set(PMUY_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
});

describe('status on 2026-12-07', () => {
  it('no application is ever shown as open: every window is not announced', () => {
    for (const r of PMUY_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.applications.state).toBe('not_announced');
      expect(v.status.status).not.toBe(RECORD_STATUS.OPEN);
    }
  });
  it('the FY 2025-26 subsidy approval is historical and not current', () => {
    const v = evaluateRecord(byId('pmuy-refill-subsidy-fy2025-26'), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.HISTORICAL);
    expect(v.showAsCurrent).toBe(false);
    expect(v.statusText).toMatch(/Do not treat as available/);
  });
  it('records backed by a June 2026 source are ongoing per source, with applications not announced', () => {
    const v = evaluateRecord(byId('pmuy-connection-benefit'), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
    expect(v.statusText).toMatch(/Whether applications are open was not announced/);
  });
  it('groups 5 as current-per-source and 1 as historical', () => {
    const g = listRecords(PMUY_RECORDS, TODAY);
    expect(g.current).toHaveLength(5);
    expect(g.historical.map((v) => v.id)).toEqual(['pmuy-refill-subsidy-fy2025-26']);
    expect(g.closed).toHaveLength(0);
  });
  it('turns stale after 90 days and is never current then', () => {
    const v = evaluateRecord(byId('pmuy-connection-benefit'), at('2027-03-08'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(evaluateRecord(byId('pmuy-connection-benefit'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
  it('a status source older than a year is not confirmed as running', () => {
    const r = { ...byId('pmuy-connection-benefit'), programme: { statusKnownOn: '2025-12-06', historical: false } };
    expect(evaluateRecord(r, TODAY).status.status).toBe(RECORD_STATUS.SOURCE_OLD);
  });
  it('an unreviewed record with an in-range window is never open', () => {
    const r = rec({ application: { route: 'online', selfRegistration: 'x', window: { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://example.gov.in/n' }, note: 'T' } });
    expect(evaluateWindow(r, TODAY).state).toBe('dates_in_range_pending_review');
    expect(evaluateRecord(r, TODAY).showAsCurrent).toBe(false);
  });
});

describe('application journey', () => {
  const r = byId('pmuy-application-and-verification');
  it('has five numbered steps and every sourced step points at an existing fact', () => {
    expect(r.steps.map((s) => s.n)).toEqual([1, 2, 3, 4, 5]);
    for (const s of r.steps) for (const k of s.factKeys) expect(Object.keys(r.facts)).toContain(k);
  });
  it('marks sourced steps and guidance steps and keeps them fully sourced when facts are fresh', () => {
    const j = journeyFor(r, TODAY);
    expect(j[0].basis).toBe('guidance');
    expect(j.slice(1).every((s) => s.basis === 'sourced' && s.fullySourced && s.sources.length > 0)).toBe(true);
  });
  it('withholds a step source when its fact is stale', () => {
    const j = journeyFor(r, at('2027-03-08'));
    expect(j[2].fullySourced).toBe(false);
    expect(j[2].sources).toHaveLength(0);
  });
  it('states the CSC fee and that the connection itself is free, and never takes Aadhaar on this service', () => {
    expect(r.facts.routes.value).toMatch(/Rs 20/);
    expect(r.facts.noFee.value).toMatch(/does not pay anything/);
    expect(r.steps[1].text).toMatch(/do not upload them here/);
    expect(r.facts.selfEkyc.value).toMatch(/never on this service/);
  });
  it('gives status, helpline and correction routes as printed', () => {
    const g = byId('pmuy-status-corrections-grievance').facts;
    expect(g.status.value).toMatch(/1800 266 6696/);
    expect(g.helplines.value).toMatch(/14438/);
    expect(g.missingSubsidy.value).toMatch(/NPCI/);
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
  it('carries source, locator and dates, labels unreviewed records and does not call historical records current', () => {
    const lines = printableGuide(PMUY_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    const hist = lines.find((l) => l.startsWith('- PM Ujjwala Yojana: Rs 300 targeted refill subsidy approved for 2025-26'));
    expect(hist).toMatch(/Do not treat as available/);
    expect(hist).toMatch(/Awaiting maintainer review/);
    expect(lines.some((l) => l.includes('pib.gov.in') && l.includes('published 2025-08-08') && l.includes('verified 2026-12-07'))).toBe(true);
    expect(lines.some((l) => /Step 3:/.test(l))).toBe(true);
  });
});
