import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  diffRecords,
  evaluateProgrammeStatus,
  evaluateRecord,
  evaluateSupportFact,
  indicativeMatches,
  listRecords,
  printableGuide,
} from './issue2535HandloomHandicraftSupportService.js';
import { BENEFIT_TYPES, HANDLOOM_HANDICRAFT_RECORDS, SAFETY_WARNINGS } from '../data/issue2535HandloomHandicraftSupportData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => HANDLOOM_HANDICRAFT_RECORDS.find((r) => r.id === id);

// TEST DATA ONLY: placeholder host, dates and wording; not a real scheme or amount.
const fact = (over = {}) => ({
  value: 'Test data.',
  sourceUrl: 'https://example.gov.in/test',
  publishedOn: '2026-08-06',
  dateBasis: 'Test.',
  locator: 'TEST DATA section 1',
  quote: 'test quote',
  lastVerifiedOn: '2026-12-01',
  ...over,
});
const rec = (over = {}) => ({
  id: 'test-record',
  name: 'TEST DATA record',
  sector: 'handloom',
  scheme: 'TEST DATA',
  benefitType: 'grant',
  assetTypes: ['loom'],
  administeringBody: 'TEST DATA body',
  geographicCoverage: 'TEST DATA',
  programme: { period: '2021-22 to 2025-26', periodEndsOn: '2026-03-31', continuation: fact() },
  application: { route: 'office_mediated', selfRegistration: 'not_found', note: 'TEST DATA' },
  reviewStatus: 'pending_review',
  version: 1,
  facts: { benefit: fact() },
  history: [],
  ...over,
});

describe('researched records', () => {
  it('has 11 records: 7 handloom and 4 handicraft', () => {
    expect(HANDLOOM_HANDICRAFT_RECORDS).toHaveLength(11);
    expect(HANDLOOM_HANDICRAFT_RECORDS.filter((r) => r.sector === 'handloom')).toHaveLength(7);
    expect(HANDLOOM_HANDICRAFT_RECORDS.filter((r) => r.sector === 'handicraft')).toHaveLength(4);
    expect(new Set(HANDLOOM_HANDICRAFT_RECORDS.map((r) => r.id)).size).toBe(11);
  });
  it('every fact has official source, locator, short quote, last-verified date and a date or basis', () => {
    let n = 0;
    for (const r of HANDLOOM_HANDICRAFT_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.length).toBeLessThanOrEqual(300);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(34);
  });
  it('all records are pending review and use an allowed benefit type', () => {
    for (const r of HANDLOOM_HANDICRAFT_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('states the worked-out amounts only as printed', () => {
    expect(byId('handloom-nhdp-individual-workshed').facts.benefit.value).toMatch(/Rs\. 1,20,000 per unit of 25 square metres/);
    expect(byId('handloom-nhdp-hss-looms').facts.contribution.value).toMatch(/90%.*10%/);
    expect(byId('handicraft-nhdp-improved-toolkit').facts.benefit.value).toMatch(/Rs\. 10,000 per toolkit/);
  });
  it('labels loans as repayable and says no self-registration was found where none was read', () => {
    expect(byId('handloom-concessional-credit-weaver-mudra').benefitType).toBe('loan');
    expect(byId('handloom-nhdp-hss-looms').application.selfRegistration).toBe('not_found');
    expect(byId('handicraft-nhdp-improved-toolkit').application.route).toBe('agency_mediated');
  });
  it('has the anti-fraud warnings and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    const keys = new Set(HANDLOOM_HANDICRAFT_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
});

describe('programme status on 2026-12-07', () => {
  it('handloom records are continued per the official 2026 source', () => {
    for (const id of ['handloom-nhdp-hss-looms', 'handloom-nhdp-individual-workshed', 'handloom-nhdp-lighting-units', 'handloom-concessional-credit-weaver-mudra']) {
      expect(evaluateProgrammeStatus(byId(id), TODAY).status).toBe(PROGRAMME_STATUS.CONTINUED);
    }
  });
  it('handicraft records with an ended period and no continuation source are not shown as current', () => {
    const v = evaluateRecord(byId('handicraft-nhdp-improved-toolkit'), TODAY);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(v.showAsCurrent).toBe(false);
    expect(v.programmeText).toMatch(/no official source read confirms/);
  });
  it('records with no stated period are shown without a period claim', () => {
    expect(evaluateProgrammeStatus(byId('handloom-helpline'), TODAY).status).toBe(PROGRAMME_STATUS.NO_PERIOD);
  });
  it('groups records so only verified ones are current', () => {
    const g = listRecords(HANDLOOM_HANDICRAFT_RECORDS, TODAY);
    expect(g.current.map((v) => v.id)).toContain('handloom-nhdp-hss-looms');
    expect(g.current.map((v) => v.id)).not.toContain('handicraft-nhdp-improved-toolkit');
    expect(g.endedUnconfirmed.map((v) => v.id)).toContain('handicraft-nhdp-improved-toolkit');
    expect(g.current.length + g.endedUnconfirmed.length + g.needsAttention.length).toBe(11);
  });
  it('filters by sector and asset', () => {
    const g = listRecords(HANDLOOM_HANDICRAFT_RECORDS, TODAY, { sector: 'handicraft', assetType: 'toolkit' });
    expect(g.endedUnconfirmed.map((v) => v.id)).toEqual(['handicraft-nhdp-improved-toolkit']);
    expect(g.current).toHaveLength(0);
  });
});

describe('freshness: stale is never current', () => {
  it('withholds every fact and shows stale after the 90-day limit', () => {
    const later = at('2027-03-08');
    const v = evaluateRecord(byId('handloom-nhdp-hss-looms'), later);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(v.withheld.every((w) => w.state === 'stale')).toBe(true);
  });
  it('is still shown on day 90', () => {
    expect(evaluateRecord(byId('handloom-nhdp-hss-looms'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
  it('one stale fact keeps the record from being called current', () => {
    const r = rec({ facts: { a: fact(), b: fact({ lastVerifiedOn: '2026-01-01', publishedOn: '2025-12-01' }) } });
    const v = evaluateRecord(r, TODAY);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(1);
    expect(v.withheld).toHaveLength(1);
  });
  it('a stale continuation source does not confirm continuation', () => {
    const r = rec({ programme: { period: 'x', periodEndsOn: '2026-03-31', continuation: fact({ lastVerifiedOn: '2026-01-01', publishedOn: '2025-12-01' }) } });
    const s = evaluateProgrammeStatus(r, TODAY);
    expect(s.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(s.reasons).toEqual(['continuation_stale']);
  });
});

describe('fact checks', () => {
  it('accepts a complete fact', () => {
    expect(evaluateSupportFact(fact(), TODAY)).toEqual({ shown: true, state: 'verified', notes: [] });
  });
  it.each([
    ['no locator', { locator: '' }, 'missing_locator'],
    ['no quote', { quote: ' ' }, 'missing_quote'],
    ['no source', { sourceUrl: '' }, 'missing_source'],
    ['http source', { sourceUrl: 'http://example.gov.in/x' }, 'source_not_https_or_invalid'],
    ['non-official host', { sourceUrl: 'https://example.com/x' }, 'non_official_domain'],
    ['look-alike host', { sourceUrl: 'https://gov.in.evil.com/x' }, 'non_official_domain'],
    ['no verified date', { lastVerifiedOn: null }, 'missing_or_invalid_last_verified_date'],
    ['future verified date', { lastVerifiedOn: '2026-12-08' }, 'verified_in_future'],
    ['quote too long', { quote: 'x'.repeat(301) }, 'quote_too_long'],
    ['no date and no basis', { publishedOn: null, dateBasis: '' }, 'publication_date_basis_missing'],
  ])('%s is withheld', (_n, over, note) => {
    const e = evaluateSupportFact(fact(over), TODAY);
    expect(e.shown).toBe(false);
    expect(e.notes).toEqual([note]);
  });
  it('allows a missing publication date only with an explicit basis', () => {
    const e = evaluateSupportFact(fact({ publishedOn: null, dateBasis: 'Not printed; effective date shown.' }), TODAY);
    expect(e.shown).toBe(true);
    expect(e.notes).toEqual(['publication_date_not_printed']);
  });
  it('a missing fact is withheld', () => {
    expect(evaluateSupportFact(null, TODAY).state).toBe('missing');
  });
  it('a record with no shown fact is unverified and not current', () => {
    const v = evaluateRecord(rec({ facts: { a: fact({ sourceUrl: 'https://example.com' }) } }), TODAY);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.UNVERIFIED);
    expect(v.showAsCurrent).toBe(false);
  });
  it('an unset period end gives no period claim, an invalid one is unverified', () => {
    expect(evaluateProgrammeStatus(rec({ programme: { periodEndsOn: null } }), TODAY).status).toBe(PROGRAMME_STATUS.NO_PERIOD);
    expect(evaluateProgrammeStatus(rec({ programme: { periodEndsOn: '2026-02-30' } }), TODAY).status).toBe(PROGRAMME_STATUS.UNVERIFIED);
  });
  it('inside the period is current without needing a continuation source', () => {
    const r = rec({ programme: { periodEndsOn: '2027-03-31', continuation: null } });
    expect(evaluateProgrammeStatus(r, TODAY).status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
  });
});

describe('indicative flow', () => {
  it('accepts only sector and need from fixed lists', () => {
    const out = indicativeMatches(HANDLOOM_HANDICRAFT_RECORDS, { sector: 'handloom', need: 'workshed' });
    expect(out.filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id)).toEqual(['handloom-nhdp-individual-workshed']);
    expect(out.every((o) => /not an eligibility decision/.test(o.disclaimer))).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/eligible"/);
  });
  it('unsure sector matches both sectors', () => {
    const out = indicativeMatches(HANDLOOM_HANDICRAFT_RECORDS, { sector: 'unsure', need: 'loan' });
    expect(out.filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id)).toEqual([
      'handloom-concessional-credit-weaver-mudra',
      'handicraft-nhdp-interest-subvention-margin-money',
    ]);
  });
  it('rejects extra fields, free text and identifiers', () => {
    expect(() => indicativeMatches([], { sector: 'handloom', need: 'loom', aadhaar: '123412341234' })).toThrow(/not accepted: aadhaar/);
    expect(() => indicativeMatches([], { sector: 'handloom', need: '9876543210' })).toThrow(/need must be one of/);
    expect(() => indicativeMatches([], { sector: 'someone@example.com', need: 'loom' })).toThrow(/sector must be one of/);
    expect(() => indicativeMatches([], undefined)).toThrow();
  });
});

describe('change detection and printable guide', () => {
  it('reuses the #2346 diff: needs a higher version and flags value changes for review', () => {
    const a = rec();
    const b = { ...rec({ facts: { benefit: fact({ value: 'Changed.' }) } }), version: 2 };
    const d = diffRecords(a, b);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes[0]).toMatchObject({ field: 'facts.benefit', from: 'Test data.', to: 'Changed.' });
    expect(() => diffRecords(a, rec())).toThrow(/higher version/);
  });
  it('printable lines carry source, locator and dates and do not call ended schemes current', () => {
    const lines = printableGuide(HANDLOOM_HANDICRAFT_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    const toolkit = lines.find((l) => l.startsWith('- Handicrafts: Improved Toolkit'));
    expect(toolkit).toMatch(/no official source read confirms it continues/);
    expect(toolkit).toMatch(/Awaiting maintainer review/);
    expect(lines.some((l) => l.includes('indian.handicrafts.gov.in/static-pdf/scheme-guideline.pdf') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
  });
});
