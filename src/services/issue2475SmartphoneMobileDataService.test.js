import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS,
  RECORD_STATUS,
  diffRecords,
  evaluateFact,
  evaluateRecord,
  evaluateRecordStatus,
  indicativeMatches,
  listRecords,
  printableGuide,
} from './issue2475SmartphoneMobileDataService.js';
import {
  BENEFIT_TYPES,
  FACT_CHECK_REPORTING,
  NOT_READ,
  OFFICIAL_LINKS,
  RESEARCH_NOTES,
  SAFETY_WARNINGS,
  SMARTPHONE_DATA_RECORDS,
} from '../data/issue2475SmartphoneMobileDataData.js';
import { ASSET_BENEFIT_RECORDS } from '../data/issue2439AssetBenefitData.js';
import { STUDENT_ASSET_RECORDS } from '../data/issue2461StudentAssetData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => SMARTPHONE_DATA_RECORDS.find((r) => r.id === id);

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
  kind: 'state_scheme',
  scheme: 'TEST DATA',
  benefitType: 'in-kind',
  deviceTypes: ['smartphone'],
  administeringBody: 'TEST DATA body',
  geographicCoverage: 'TEST DATA',
  programme: { statusKnownOn: '2026-11-01', historical: false },
  application: { route: 'office', selfRegistration: 'not_found', window: null, note: 'TEST DATA' },
  reviewStatus: 'pending_review',
  version: 1,
  facts: { benefit: fact() },
  history: [],
  ...over,
});

describe('researched records', () => {
  it('has 10 records: 3 fact-checks, 2 infrastructure, 4 state schemes and 1 worker-only tool', () => {
    expect(SMARTPHONE_DATA_RECORDS).toHaveLength(10);
    const kinds = SMARTPHONE_DATA_RECORDS.reduce((a, r) => ({ ...a, [r.kind]: (a[r.kind] ?? 0) + 1 }), {});
    expect(kinds).toEqual({ fake_claim: 3, infrastructure: 2, state_scheme: 4, official_tool: 1 });
    expect(new Set(SMARTPHONE_DATA_RECORDS.map((r) => r.id)).size).toBe(10);
  });
  it('every fact has an official source, locator, quote of at most 25 words, last-verified date and a date or basis', () => {
    let n = 0;
    for (const r of SMARTPHONE_DATA_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(29);
    expect(evaluateFact(FACT_CHECK_REPORTING, TODAY).shown).toBe(true);
  });
  it('all records are pending review and use an allowed benefit type', () => {
    for (const r of SMARTPHONE_DATA_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('states amounts only as printed in the sources', () => {
    expect(byId('wb-taruner-swapna-device-grant').facts.benefit.value).toMatch(/Rs\. 10,000/);
    expect(byId('wb-taruner-swapna-device-grant').benefitType).toBe('cash-dbt');
    expect(byId('gujarat-namo-e-tablet').facts.contribution.value).toMatch(/Rs 1000/);
    expect(byId('gujarat-namo-e-tablet').benefitType).toBe('concession');
    expect(byId('anganwadi-worker-smartphones-poshan-2').facts.data.value).toMatch(/Rs 2000 per annum/);
  });
  it('never invents an application window: no record carries dates and all say not announced or not applicable', () => {
    for (const r of SMARTPHONE_DATA_RECORDS) {
      expect(r.application.window).toBeNull();
      const state = evaluateRecord(r, TODAY).application.state;
      expect(['not_announced', 'not_applicable']).toContain(state);
    }
  });
  it('is honest about what could not be read', () => {
    expect(byId('wb-taruner-swapna-device-grant').application.note).toMatch(/could not be reached/);
    expect(byId('rajasthan-mukhyamantri-digital-seva-smartphone').application.note).toMatch(/not read from any official page/);
    expect(NOT_READ.length).toBeGreaterThanOrEqual(4);
    expect(RESEARCH_NOTES.find((n) => n.id === 'no-national-free-phone-scheme').basis).toMatch(/not proof/);
  });
  it('has anti-fraud warnings, labelled official links and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(OFFICIAL_LINKS.every((l) => l.url.startsWith('https://') && l.purpose.length > 10 && l.httpStatusOn20261207 === 200)).toBe(true);
    expect(OFFICIAL_LINKS[0].purpose).toMatch(/Not a registration form/);
    const keys = new Set(SMARTPHONE_DATA_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
  it('cross-references point to real records in the #2439 and #2461 directories instead of repeating them', () => {
    const refs = RESEARCH_NOTES.filter((n) => n.kind === 'cross_reference').map((n) => n.relatedRecordId);
    expect(refs).toHaveLength(2);
    expect(STUDENT_ASSET_RECORDS.map((r) => r.id)).toContain('up-digishakti-tablet-smartphone-2021-22');
    expect(ASSET_BENEFIT_RECORDS.map((r) => r.id)).toContain('adip-aids-and-appliances');
    const ours = new Set(SMARTPHONE_DATA_RECORDS.map((r) => r.id));
    for (const ref of refs) expect(ours.has(ref)).toBe(false);
  });
});

describe('status on 2026-12-07', () => {
  it('fact-check records are warnings and never shown as an ongoing benefit', () => {
    for (const id of ['fake-free-recharge-school-children-video', 'fake-free-three-month-recharge-video', 'fake-freebies-gold-mobile-vehicles-video']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.WARNING);
      expect(v.isWarning).toBe(true);
      expect(v.showAsOngoing).toBe(false);
      expect(v.application.state).toBe('not_applicable');
    }
  });
  it('a 2018 source makes the Gujarat tablet scheme historical, not current', () => {
    const v = evaluateRecord(byId('gujarat-namo-e-tablet'), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.HISTORICAL);
    expect(v.showAsOngoing).toBe(false);
    expect(v.statusText).toMatch(/Do not treat as available/);
  });
  it('undated sources (K-FON FAQ, Rajasthan tender and list) are never shown as current', () => {
    for (const id of ['kerala-kfon-free-internet-economically-backward', 'rajasthan-mukhyamantri-digital-seva-smartphone']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.status.status).toBe(RECORD_STATUS.SOURCE_UNDATED);
      expect(v.showAsOngoing).toBe(false);
    }
  });
  it('West Bengal is ongoing per a February 2026 source but applications stay not announced', () => {
    const v = evaluateRecord(byId('wb-taruner-swapna-device-grant'), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.ONGOING_PER_SOURCE);
    expect(v.application.state).toBe('not_announced');
    expect(v.statusText).toMatch(/Whether applications are open was not announced/);
  });
  it('infrastructure records are not benefits to apply for', () => {
    for (const id of ['pm-wani-public-wifi', 'bharatnet-gram-panchayat-connectivity']) {
      expect(evaluateRecord(byId(id), TODAY).application.state).toBe('not_applicable');
    }
  });
  it('Anganwadi smartphones are worker-only and never offered to the public', () => {
    const out = indicativeMatches(SMARTPHONE_DATA_RECORDS, { need: 'smartphone', region: 'unsure' });
    expect(out.find((o) => o.id === 'anganwadi-worker-smartphones-poshan-2').relevance).toBe('not_matching');
    expect(byId('anganwadi-worker-smartphones-poshan-2').application.route).toBe('not_open_to_public');
  });
  it('groups records so only dated, verified ones are ongoing', () => {
    const g = listRecords(SMARTPHONE_DATA_RECORDS, TODAY);
    expect(g.warnings).toHaveLength(3);
    expect(g.historical.map((v) => v.id)).toEqual(['gujarat-namo-e-tablet']);
    expect(g.unconfirmed.map((v) => v.id).sort()).toEqual(['kerala-kfon-free-internet-economically-backward', 'rajasthan-mukhyamantri-digital-seva-smartphone']);
    expect(g.ongoing.map((v) => v.id)).toContain('wb-taruner-swapna-device-grant');
    expect(g.ongoing.map((v) => v.id)).not.toContain('gujarat-namo-e-tablet');
    expect(g.ongoing.length + g.warnings.length + g.historical.length + g.unconfirmed.length + g.needsAttention.length).toBe(10);
  });
  it('filters by device type', () => {
    const g = listRecords(SMARTPHONE_DATA_RECORDS, TODAY, { deviceType: 'tablet' });
    const ids = [...g.ongoing, ...g.historical, ...g.unconfirmed, ...g.warnings, ...g.needsAttention].map((v) => v.id).sort();
    expect(ids).toEqual(['gujarat-namo-e-tablet', 'wb-taruner-swapna-device-grant']);
  });
});

describe('freshness: stale is never current', () => {
  it('withholds every fact and shows stale after the 90-day limit', () => {
    const v = evaluateRecord(byId('wb-taruner-swapna-device-grant'), at('2027-03-08'));
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsOngoing).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('is still shown on day 90', () => {
    expect(evaluateRecord(byId('pm-wani-public-wifi'), at('2027-03-07')).showAsOngoing).toBe(true);
  });
  it('the West Bengal record stops being ongoing once its February 2026 source is over a year old', () => {
    expect(evaluateRecord(byId('wb-taruner-swapna-device-grant'), at('2027-02-05')).showAsOngoing).toBe(true);
    expect(evaluateRecord(byId('wb-taruner-swapna-device-grant'), at('2027-02-06')).status.status).toBe(RECORD_STATUS.SOURCE_OLD);
  });
  it('one stale fact keeps the record from being called ongoing', () => {
    const r = rec({ facts: { a: fact(), b: fact({ lastVerifiedOn: '2026-01-01', publishedOn: '2025-12-01' }) } });
    const v = evaluateRecord(r, TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.STALE);
    expect(v.showAsOngoing).toBe(false);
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
    ['look-alike host', { sourceUrl: 'https://gov.in.evil.com/x' }, 'non_official_domain'],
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
    const e = evaluateFact(fact({ publishedOn: null, dateBasis: 'Not printed; page update date shown.' }), TODAY);
    expect(e.shown).toBe(true);
    expect(e.notes).toEqual(['publication_date_not_printed']);
  });
  it('a record with no shown fact is unverified and not ongoing', () => {
    const v = evaluateRecord(rec({ facts: { a: fact({ sourceUrl: 'https://example.com' }) } }), TODAY);
    expect(v.status.status).toBe(RECORD_STATUS.UNVERIFIED);
    expect(v.showAsOngoing).toBe(false);
  });
  it('a fake_claim kind is a warning even when marked with a recent status date', () => {
    expect(evaluateRecordStatus(rec({ kind: 'fake_claim' }), TODAY).status).toBe(RECORD_STATUS.WARNING);
  });
});

describe('indicative flow', () => {
  it('accepts only need and region from fixed lists', () => {
    const out = indicativeMatches(SMARTPHONE_DATA_RECORDS, { need: 'tablet', region: 'west-bengal' });
    expect(out.filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id)).toEqual(['wb-taruner-swapna-device-grant']);
    expect(out.every((o) => /not an eligibility decision/.test(o.disclaimer))).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/eligible"/);
  });
  it('flags fake-claim records as warnings when the need matches', () => {
    const out = indicativeMatches(SMARTPHONE_DATA_RECORDS, { need: 'recharge', region: 'unsure' });
    expect(out.filter((o) => o.relevance === 'warning')).toHaveLength(2);
    expect(out.filter((o) => o.relevance === 'may_be_relevant')).toHaveLength(0);
  });
  it('rejects extra fields, free text and identifiers', () => {
    expect(() => indicativeMatches([], { need: 'data', region: 'kerala', aadhaar: '123412341234' })).toThrow(/not accepted: aadhaar/);
    expect(() => indicativeMatches([], { need: '9876543210', region: 'kerala' })).toThrow(/need must be one of/);
    expect(() => indicativeMatches([], { need: 'data', region: 'someone@example.com' })).toThrow(/region must be one of/);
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
  it('printable lines carry source, locator and dates and do not call historical or undated schemes current', () => {
    const lines = printableGuide(SMARTPHONE_DATA_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    const guj = lines.find((l) => l.startsWith('- Gujarat: NAMO'));
    expect(guj).toMatch(/Do not treat as available/);
    expect(guj).toMatch(/Awaiting maintainer review/);
    const kfon = lines.find((l) => l.startsWith('- Kerala: K-FON'));
    expect(kfon).toMatch(/prints no date/);
    expect(lines.some((l) => l.includes('kfon.kerala.gov.in/en/faq/') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
  });
});
