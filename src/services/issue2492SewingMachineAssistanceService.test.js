import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  diffRecords,
  evaluateFact,
  evaluateRecord,
  evaluateRecordStatus,
  evaluateWindow,
  indicativeMatches,
  listRecords,
  printableGuide,
} from './issue2492SewingMachineAssistanceService.js';
import {
  BENEFIT_TYPES,
  NOT_READ,
  OFFICIAL_LINKS,
  RESEARCH_NOTES,
  SAFETY_WARNINGS,
  SEWING_MACHINE_RECORDS,
} from '../data/issue2492SewingMachineAssistanceData.js';
import { ASSET_BENEFIT_RECORDS } from '../data/issue2439AssetBenefitData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => SEWING_MACHINE_RECORDS.find((r) => r.id === id);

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
  kind: 'district_notice',
  scheme: 'TEST DATA',
  benefitType: 'in-kind',
  regions: ['karnataka'],
  audiences: ['woman'],
  administeringBody: 'TEST DATA body',
  geographicCoverage: 'TEST DATA',
  programme: { statusKnownOn: '2026-11-01', historical: false },
  application: { route: 'online_notice', selfRegistration: 'not_found', window: null, note: 'TEST DATA' },
  reviewStatus: 'pending_review',
  version: 1,
  related: [],
  facts: { benefit: fact() },
  history: [],
  ...over,
});
const win = (opensOn, closesOn, noticeUrl = 'https://example.gov.in/notice') => ({ opensOn, closesOn, noticeUrl });

describe('researched records', () => {
  it('has 9 records: 1 central scheme, 2 state schemes, 1 district page and 5 district notices', () => {
    expect(SEWING_MACHINE_RECORDS).toHaveLength(9);
    expect(new Set(SEWING_MACHINE_RECORDS.map((r) => r.id)).size).toBe(9);
    const kinds = SEWING_MACHINE_RECORDS.reduce((a, r) => ({ ...a, [r.kind]: (a[r.kind] ?? 0) + 1 }), {});
    expect(kinds).toEqual({ central_scheme: 1, state_scheme: 2, district_page: 1, district_notice: 5 });
  });
  it('every fact has an official source, locator, quote of at most 25 words, last-verified date and a date or basis', () => {
    let n = 0;
    for (const r of SEWING_MACHINE_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(35);
  });
  it('all records are pending review and use an allowed benefit type', () => {
    for (const r of SEWING_MACHINE_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('states amounts and limits only as printed in the sources', () => {
    expect(byId('pm-vishwakarma-tailor-darzi').facts.toolkit.value).toMatch(/up to Rs\. 15,000.*e-vouchers.*not cash/);
    expect(byId('pm-vishwakarma-tailor-darzi').benefitType).toBe('e-voucher');
    expect(byId('tn-sathiyavanimuthu-ammaiyar-free-sewing-machine').facts.incomeLimit.value).toMatch(/Rs\.1,20,000/);
    expect(byId('hr-hbocww-sewing-machine-women-workers').facts.amount.value).toMatch(/Rs\.4500.*unknown/);
    expect(byId('ka-kalaburagi-power-sewing-machine-2023-24').facts.benefit.value).toMatch(/550/);
  });
  it('window dates match the day/month/year printed on each notice', () => {
    expect(byId('ka-raichur-power-sewing-machine-2025-26').application.window).toMatchObject({ opensOn: '2025-08-08', closesOn: '2025-09-08' });
    expect(byId('ka-bangalore-rural-electric-sewing-machine-2026-27').application.window).toMatchObject({ opensOn: '2026-11-13', closesOn: '2026-11-30' });
    expect(byId('ka-bidar-electric-sewing-machine-2026-27').application.window).toMatchObject({ opensOn: '2026-09-16', closesOn: '2026-10-09' });
    expect(byId('mh-jalna-zp-sewing-machine-sc-women-2024-25').application.window).toMatchObject({ opensOn: '2025-07-01', closesOn: '2025-07-30' });
  });
  it('explains the application route, including that registration is through CSCs for PM Vishwakarma', () => {
    const a = byId('pm-vishwakarma-tailor-darzi').application;
    expect(a.route).toBe('csc_only');
    expect(a.note).toMatch(/Common Service Centres only/);
    expect(byId('hr-hbocww-sewing-machine-women-workers').application.note).toMatch(/form was not opened/);
  });
  it('is honest about what was not read and about the national claim', () => {
    expect(NOT_READ.length).toBeGreaterThanOrEqual(5);
    expect(RESEARCH_NOTES.find((n) => n.id === 'no-pib-free-silai-fact-check-found').basis).toMatch(/not proof/);
    expect(SAFETY_WARNINGS[0]).toMatch(/national "free silai machine" scheme/);
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    expect(OFFICIAL_LINKS[0].purpose).toMatch(/Not a registration form/);
    const keys = new Set(SEWING_MACHINE_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
  it('points to the #2439 PM Vishwakarma record instead of repeating it', () => {
    const ref = byId('pm-vishwakarma-tailor-darzi').related[0];
    expect(ref.id).toBe('pm-vishwakarma-toolkit');
    expect(ASSET_BENEFIT_RECORDS.map((r) => r.id)).toContain(ref.id);
    expect(SEWING_MACHINE_RECORDS.map((r) => r.id)).not.toContain(ref.id);
  });
});

describe('status on 2026-12-07', () => {
  it('every Karnataka and Maharashtra window has closed and none is shown as open', () => {
    for (const id of ['ka-raichur-power-sewing-machine-2025-26', 'ka-bangalore-rural-electric-sewing-machine-2026-27', 'ka-bidar-electric-sewing-machine-2026-27', 'mh-jalna-zp-sewing-machine-sc-women-2024-25']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.CLOSED);
      expect(v.applications.state).toBe('closed');
      expect(v.showAsCurrent).toBe(false);
      expect(v.statusText).toMatch(/has closed/);
    }
  });
  it('old district pages are historical, even with a closed window', () => {
    for (const id of ['tn-krishnagiri-backward-classes-sewing-machine-2018', 'ka-kalaburagi-power-sewing-machine-2023-24']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.HISTORICAL);
      expect(v.showAsCurrent).toBe(false);
      expect(v.statusText).toMatch(/Do not treat as available/);
    }
  });
  it('the undated Haryana page is not confirmed as running', () => {
    const v = evaluateRecord(byId('hr-hbocww-sewing-machine-women-workers'), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.SOURCE_UNDATED);
    expect(v.showAsCurrent).toBe(false);
    expect(v.applications.state).toBe('not_announced');
  });
  it('PM Vishwakarma and the Tamil Nadu page are ongoing per dated sources, but applications stay not announced', () => {
    for (const id of ['pm-vishwakarma-tailor-darzi', 'tn-sathiyavanimuthu-ammaiyar-free-sewing-machine']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
      expect(v.applications.state).toBe('not_announced');
      expect(v.statusText).toMatch(/Whether applications are open was not announced/);
    }
  });
  it('groups records so only dated, verified ones are current', () => {
    const g = listRecords(SEWING_MACHINE_RECORDS, TODAY);
    expect(g.current.map((v) => v.id).sort()).toEqual(['pm-vishwakarma-tailor-darzi', 'tn-sathiyavanimuthu-ammaiyar-free-sewing-machine']);
    expect(g.closed).toHaveLength(4);
    expect(g.historical).toHaveLength(2);
    expect(g.unconfirmed.map((v) => v.id)).toEqual(['hr-hbocww-sewing-machine-women-workers']);
    expect(g.needsAttention).toHaveLength(0);
  });
  it('filters by region and audience', () => {
    const g = listRecords(SEWING_MACHINE_RECORDS, TODAY, { region: 'karnataka', audience: 'tailor-artisan' });
    const ids = [...g.current, ...g.closed, ...g.historical, ...g.unconfirmed].map((v) => v.id);
    expect(ids).toEqual(['ka-bidar-electric-sewing-machine-2026-27']);
  });
});

describe('application window rules', () => {
  const r = (w, extra = {}) => rec({ application: { route: 'online_notice', selfRegistration: 'x', window: w, note: 'TEST DATA' }, ...extra });
  it('no window is not announced and never a guess', () => {
    expect(evaluateWindow(rec(), TODAY)).toEqual({ state: 'not_announced', opensOn: null, closesOn: null });
  });
  it('the closing day is still inside the window, the next day is closed', () => {
    const w = win('2026-11-13', '2026-11-30');
    expect(evaluateWindow(r(w), at('2026-11-30', '23:59:00')).state).toBe('dates_in_range_pending_review');
    expect(evaluateWindow(r(w), at('2026-12-01', '00:01:00')).state).toBe('closed');
  });
  it('an unreviewed record is never open; an approved one is open inside the window', () => {
    const w = win('2026-12-01', '2026-12-31');
    const pending = evaluateRecord(r(w), TODAY);
    expect(pending.status.status).toBe(RECORD_STATUS.DATES_IN_RANGE_PENDING_REVIEW);
    expect(pending.showAsCurrent).toBe(false);
    const approved = evaluateRecord(r(w, { reviewStatus: 'approved' }), TODAY);
    expect(approved.status.status).toBe(RECORD_STATUS.OPEN);
    expect(approved.showAsCurrent).toBe(true);
  });
  it('a window that has not started is upcoming and not current', () => {
    const v = evaluateRecord(r(win('2026-12-08', '2026-12-31'), { reviewStatus: 'approved' }), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.UPCOMING);
    expect(v.showAsCurrent).toBe(false);
  });
  it('a closed window stays closed when the record is approved', () => {
    expect(evaluateRecord(r(win('2026-10-01', '2026-10-31'), { reviewStatus: 'approved' }), TODAY).status.status).toBe(RECORD_STATUS.CLOSED);
  });
  it.each([
    ['one date missing', { opensOn: '2026-12-01', closesOn: null, noticeUrl: 'https://example.gov.in/n' }],
    ['impossible date', win('2026-02-30', '2026-12-31')],
    ['closes before it opens', win('2026-12-31', '2026-12-01')],
    ['no notice link', { opensOn: '2026-12-01', closesOn: '2026-12-31' }],
  ])('%s is invalid and the record is unverified, not open', (_n, w) => {
    expect(evaluateWindow(r(w), TODAY).state).toBe('invalid');
    expect(evaluateRecord(r(w, { reviewStatus: 'approved' }), TODAY).status.status).toBe(RECORD_STATUS.UNVERIFIED);
  });
});

describe('freshness: stale is never current', () => {
  it('withholds every fact and shows stale after the 90-day limit', () => {
    const v = evaluateRecord(byId('pm-vishwakarma-tailor-darzi'), at('2027-03-08'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('is still shown on day 90', () => {
    expect(evaluateRecord(byId('pm-vishwakarma-tailor-darzi'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
  it('one stale fact keeps the record from being called current', () => {
    const r = rec({ facts: { a: fact(), b: fact({ lastVerifiedOn: '2026-01-01', publishedOn: '2025-12-01' }) } });
    const v = evaluateRecord(r, TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(1);
    expect(v.withheld).toHaveLength(1);
  });
  it('a status source older than one year is not enough, but one exactly a year old is', () => {
    expect(evaluateRecordStatus(rec({ programme: { statusKnownOn: '2025-12-07' } }), TODAY).status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
    expect(evaluateRecordStatus(rec({ programme: { statusKnownOn: '2025-12-06' } }), TODAY).status).toBe(RECORD_STATUS.SOURCE_OLD);
  });
  it('a status date in the future or invalid is unverified', () => {
    expect(evaluateRecordStatus(rec({ programme: { statusKnownOn: '2026-12-08' } }), TODAY).status).toBe(RECORD_STATUS.UNVERIFIED);
    expect(evaluateRecordStatus(rec({ programme: { statusKnownOn: '2026-02-30' } }), TODAY).status).toBe(RECORD_STATUS.UNVERIFIED);
  });
});

describe('fact checks', () => {
  it('accepts a complete fact', () => {
    expect(evaluateFact(fact(), TODAY)).toEqual({ shown: true, state: 'verified', notes: [] });
  });
  it.each([
    ['no locator', { locator: '' }, 'missing_locator'],
    ['no quote', { quote: ' ' }, 'missing_quote'],
    ['http source', { sourceUrl: 'http://example.gov.in/x' }, 'source_not_https_or_invalid'],
    ['non-official host', { sourceUrl: 'https://example.com/x' }, 'non_official_domain'],
    ['look-alike host', { sourceUrl: 'https://nic.in.evil.com/x' }, 'non_official_domain'],
    ['no verified date', { lastVerifiedOn: null }, 'missing_or_invalid_last_verified_date'],
    ['future verified date', { lastVerifiedOn: '2026-12-08' }, 'verified_in_future'],
    ['quote over 25 words', { quote: Array(26).fill('word').join(' ') }, 'quote_over_25_words'],
    ['no date and no basis', { publishedOn: null, dateBasis: '' }, 'publication_date_basis_missing'],
  ])('%s is withheld', (_n, over, note) => {
    const e = evaluateFact(fact(over), TODAY);
    expect(e.shown).toBe(false);
    expect(e.notes).toEqual([note]);
  });
  it('a quote of exactly 25 words is accepted', () => {
    expect(evaluateFact(fact({ quote: Array(25).fill('word').join(' ') }), TODAY).shown).toBe(true);
  });
  it('allows a missing publication date only with an explicit basis', () => {
    const e = evaluateFact(fact({ publishedOn: null, dateBasis: 'Not printed; update stamp shown.' }), TODAY);
    expect(e.shown).toBe(true);
    expect(e.notes).toEqual(['publication_date_not_printed']);
  });
  it('a record with no shown fact is unverified and not current', () => {
    const v = evaluateRecord(rec({ facts: { a: fact({ sourceUrl: 'https://example.com' }) } }), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.UNVERIFIED);
    expect(v.showAsCurrent).toBe(false);
  });
});

describe('indicative flow', () => {
  it('accepts only region and audience from fixed lists', () => {
    const out = indicativeMatches(SEWING_MACHINE_RECORDS, { region: 'haryana', audience: 'construction-worker' });
    expect(out.filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id)).toEqual(['hr-hbocww-sewing-machine-women-workers']);
    expect(out.every((o) => /not an eligibility decision/.test(o.disclaimer))).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/eligible"/);
  });
  it('a central record is relevant to every region; unsure matches all', () => {
    const out = indicativeMatches(SEWING_MACHINE_RECORDS, { region: 'karnataka', audience: 'tailor-artisan' });
    expect(out.filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id).sort()).toEqual([
      'ka-bidar-electric-sewing-machine-2026-27',
      'pm-vishwakarma-tailor-darzi',
    ]);
    const all = indicativeMatches(SEWING_MACHINE_RECORDS, { region: 'unsure', audience: 'unsure' });
    expect(all.every((o) => o.relevance === 'may_be_relevant')).toBe(true);
  });
  it('rejects extra fields, free text and identifiers', () => {
    expect(() => indicativeMatches([], { region: 'haryana', audience: 'woman', aadhaar: '123412341234' })).toThrow(/not accepted: aadhaar/);
    expect(() => indicativeMatches([], { region: '9876543210', audience: 'woman' })).toThrow(/region must be one of/);
    expect(() => indicativeMatches([], { region: 'haryana', audience: 'someone@example.com' })).toThrow(/audience must be one of/);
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
  it('printable lines carry source, locator, window and dates and do not call closed or historical records current', () => {
    const lines = printableGuide(SEWING_MACHINE_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    const bidar = lines.find((l) => l.startsWith('- Karnataka (Bidar)'));
    expect(bidar).toMatch(/has closed/);
    expect(bidar).toMatch(/Awaiting maintainer review/);
    const bidarWindow = lines[lines.indexOf(bidar) + 1];
    expect(bidarWindow).toMatch(/closed \(2026-09-16 to 2026-10-09\)/);
    expect(lines.find((l) => l.startsWith('- Tamil Nadu (Krishnagiri'))).toMatch(/Do not treat as available/);
    expect(lines.some((l) => l.includes('pmvishwakarma.gov.in/Home/ContactUs') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
  });
});
