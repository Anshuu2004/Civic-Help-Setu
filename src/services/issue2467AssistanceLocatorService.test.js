import { describe, it, expect } from 'vitest';
import {
  DISPLAY_STATE,
  evaluateCentre,
  evaluateFact,
  evaluateProvenance,
  evaluateRecord,
  lookupAssistance,
  printableGuide,
  validateQuery,
} from './issue2467AssistanceLocatorService.js';
import { ASSISTANCE_RECORDS, NEEDS, OFFICIAL_CENTRES, ROUTES, STATES } from '../data/issue2467AssistanceLocatorData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2026-12-07');
const T_NOW = at('2099-03-10');

// TEST DATA ONLY: placeholder host, address, phone and dates; not a real office or contact.
const testFact = (over = {}) => ({
  field: 'helpline', type: 'phone', value: '1234',
  sourceUrl: 'https://example.gov.in/test', publishedOn: '2099-01-01', publishedBasis: null,
  locator: 'TEST section 1', quote: 'TEST DATA helpline 1234 hours', lastVerifiedOn: '2099-03-01', ...over,
});
const testRecord = (over = {}) => ({
  id: 'test-record', kind: 'helpdesk', route: 'csc_assisted', jurisdiction: { scope: 'national', states: [] }, operator: 'TEST DATA operator',
  title: 'TEST DATA record', audience: 'citizens', reviewStatus: 'approved', version: 1, facts: [testFact()], ...over,
});
const testCentre = (over = {}) => ({
  id: 'test-centre-1', name: 'TEST DATA centre', address: '1 Placeholder Road, Test Town', state: 'Goa', district: 'TEST DATA district',
  phone: '5550100', hours: null, route: 'csc_assisted', testData: true, reviewStatus: 'approved',
  sourceUrl: 'https://example.gov.in/centres', publishedOn: '2099-01-01', publishedBasis: null,
  locator: 'TEST table row 1', quote: 'TEST DATA centre, 1 Placeholder Road, Test Town, phone 555 0100', lastVerifiedOn: '2099-03-01', ...over,
});

describe('real records', () => {
  it('hold 6 records and 14 facts, each with an official source, locator, quote, basis and verification date', () => {
    expect(ASSISTANCE_RECORDS).toHaveLength(6);
    let facts = 0;
    for (const r of ASSISTANCE_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      for (const f of r.facts) {
        facts += 1;
        expect(evaluateFact(f, NOW), `${r.id}/${f.field}`).toMatchObject({ usable: true, state: 'verified' });
        expect(f.locator.length).toBeGreaterThan(5);
        expect(f.quote.length).toBeGreaterThan(5);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        if (f.publishedOn == null) expect(f.publishedBasis).toMatch(/no |not /i);
      }
    }
    expect(facts).toBe(14);
  });
  it('has no centre list because no official dataset was fetched', () => {
    expect(OFFICIAL_CENTRES).toEqual([]);
  });
  it('shows pending-review records as awaiting review, never as current', () => {
    for (const r of ASSISTANCE_RECORDS) expect(evaluateRecord(r, NOW).state).toBe(DISPLAY_STATE.UNREVIEWED);
  });
  it('turns stale after 90 days and never shows as current', () => {
    const later = at('2027-03-08'); // 91 days after 2026-12-07
    for (const r of ASSISTANCE_RECORDS) {
      const v = evaluateRecord(r, later);
      expect(v.state).toBe(DISPLAY_STATE.STALE);
      expect(v.facts).toEqual([]);
    }
    expect(evaluateRecord(ASSISTANCE_RECORDS[0], at('2027-03-07')).state).toBe(DISPLAY_STATE.UNREVIEWED); // exactly 90 days
  });
  it('is unverified when evaluated before its verification date', () => {
    expect(evaluateRecord(ASSISTANCE_RECORDS[0], at('2026-12-01')).state).toBe(DISPLAY_STATE.UNVERIFIED);
  });
  it('marks operator-facing records as such', () => {
    expect(ASSISTANCE_RECORDS.find((r) => r.id === 'rajasthan-emitra-technical-support').audience).toBe('operators');
  });
});

describe('provenance gates (TEST DATA)', () => {
  it('rejects bad sources, missing parts and bad dates', () => {
    const cases = [
      { sourceUrl: 'http://example.gov.in/x' },
      { sourceUrl: 'https://scheme-help.example.com/x' },
      { sourceUrl: 'https://gov.in.evil.com/x' },
      { sourceUrl: 'https://bit.ly/x' },
      { sourceUrl: '' },
      { quote: '' },
      { locator: ' ' },
      { lastVerifiedOn: '' },
      { lastVerifiedOn: '2100-01-01' },
      { publishedOn: '2099-02-30' },
      { publishedOn: '2099-03-05', lastVerifiedOn: '2099-03-01' },
      { publishedOn: null, publishedBasis: '' },
    ];
    for (const over of cases) expect(evaluateProvenance(testFact(over), T_NOW).usable, JSON.stringify(over)).toBe(false);
  });
  it('allows a missing publication date only with an explicit basis, and notes it', () => {
    const ev = evaluateProvenance(testFact({ publishedOn: null, publishedBasis: 'TEST DATA: page prints no date.' }), T_NOW);
    expect(ev).toMatchObject({ usable: true, notes: ['publication_date_not_printed'] });
  });
  it('accepts the documented extra hosts and nothing similar', () => {
    expect(evaluateProvenance(testFact({ sourceUrl: 'https://locator.csccloud.in/' }), T_NOW).usable).toBe(true);
    expect(evaluateProvenance(testFact({ sourceUrl: 'https://csccloud.in.evil.com/' }), T_NOW).usable).toBe(false);
    expect(evaluateProvenance(testFact({ sourceUrl: 'https://notcsccloud.in/' }), T_NOW).usable).toBe(false);
  });
});

describe('invented contacts are rejected (TEST DATA)', () => {
  it('requires a phone value to appear in its quote', () => {
    expect(evaluateFact(testFact(), T_NOW).usable).toBe(true);
    expect(evaluateFact(testFact({ value: '9999' }), T_NOW)).toMatchObject({ usable: false, notes: ['phone_not_in_quote'] });
    expect(evaluateFact(testFact({ value: 'call me' }), T_NOW)).toMatchObject({ usable: false, notes: ['invalid_phone_format'] });
  });
  it('matches phones ignoring spaces and hyphens', () => {
    expect(evaluateFact(testFact({ value: '011 4975 4975', quote: 'x 011-4975-4975 y' }), T_NOW).usable).toBe(true);
  });
  it('requires an e-mail value to appear in its quote', () => {
    const f = testFact({ type: 'email', value: 'help@example.gov.in', quote: 'mail HELP@EXAMPLE.GOV.IN today' });
    expect(evaluateFact(f, T_NOW).usable).toBe(true);
    expect(evaluateFact({ ...f, value: 'other@example.gov.in' }, T_NOW).notes).toEqual(['email_not_in_quote']);
    expect(evaluateFact({ ...f, value: 'not-an-email' }, T_NOW).notes).toEqual(['invalid_email_format']);
  });
  it('requires a link value to be an https official or documented host', () => {
    const f = testFact({ type: 'url', value: 'https://example.gov.in/tool', quote: 'Tool' });
    expect(evaluateFact(f, T_NOW).usable).toBe(true);
    expect(evaluateFact({ ...f, value: 'http://example.gov.in/tool' }, T_NOW).usable).toBe(false);
    expect(evaluateFact({ ...f, value: 'https://fake-portal.com/tool' }, T_NOW).notes).toEqual(['link_non_official_domain']);
    expect(evaluateFact({ ...f, value: 'https://bit.ly/tool' }, T_NOW).notes).toEqual(['link_shortened_or_ip_link']);
  });
  it('rejects unknown fact types and empty values', () => {
    expect(evaluateFact(testFact({ type: 'address' }), T_NOW).notes).toEqual(['unknown_fact_type']);
    expect(evaluateFact(testFact({ value: '' }), T_NOW).notes).toEqual(['missing_value']);
    expect(evaluateFact(null, T_NOW).usable).toBe(false);
  });
});

describe('centres (TEST DATA)', () => {
  it('are refused by default and shown only on explicit request', () => {
    expect(evaluateCentre(testCentre(), T_NOW).notes).toEqual(['test_data_not_shown']);
    expect(evaluateCentre(testCentre(), T_NOW, { allowTestData: true }).usable).toBe(true);
  });
  it('must be labelled TEST DATA, and a TEST DATA name needs the flag', () => {
    expect(evaluateCentre(testCentre({ name: 'Real looking centre' }), T_NOW, { allowTestData: true }).notes).toEqual(['test_data_must_be_labelled']);
    expect(evaluateCentre(testCentre({ testData: false }), T_NOW).notes).toEqual(['test_name_without_test_flag']);
  });
  it('need the address and phone to appear in the source quote', () => {
    const o = { allowTestData: true };
    expect(evaluateCentre(testCentre({ address: '99 Invented Street' }), T_NOW, o).notes).toEqual(['address_not_in_quote']);
    expect(evaluateCentre(testCentre({ phone: '5559999' }), T_NOW, o).notes).toEqual(['phone_not_in_quote']);
    expect(evaluateCentre(testCentre({ phone: null }), T_NOW, o).usable).toBe(true);
  });
  it('need a known State, name, address and fresh provenance', () => {
    const o = { allowTestData: true };
    expect(evaluateCentre(testCentre({ state: 'Atlantis' }), T_NOW, o).notes).toEqual(['unknown_state']);
    expect(evaluateCentre(testCentre({ name: '' }), T_NOW, o).usable).toBe(false);
    expect(evaluateCentre(testCentre({ address: '' }), T_NOW, o).usable).toBe(false);
    expect(evaluateCentre(testCentre({ lastVerifiedOn: '2098-01-01', publishedOn: '2097-01-01' }), T_NOW, o).state).toBe(DISPLAY_STATE.STALE);
  });
});

describe('validateQuery', () => {
  it('accepts closed-list values and nothing else', () => {
    expect(validateQuery({})).toEqual({});
    expect(validateQuery({ state: 'Goa', need: 'helpline', route: 'csc_assisted' })).toEqual({ need: 'helpline', route: 'csc_assisted', state: 'Goa' });
    for (const s of STATES) expect(validateQuery({ state: s }).state).toBe(s);
    for (const n of NEEDS) expect(validateQuery({ need: n }).need).toBe(n);
    for (const r of ROUTES) expect(validateQuery({ route: r }).route).toBe(r);
  });
  it('rejects unknown keys, values, types and identifier-like text', () => {
    expect(() => validateQuery({ aadhaar: '1' })).toThrow(/not accepted/);
    expect(() => validateQuery({ state: 'Atlantis' })).toThrow(/must be one of/);
    expect(() => validateQuery({ state: 5 })).toThrow(/listed options/);
    expect(() => validateQuery({ state: '1234 5678 9012' })).toThrow(/identifiers/);
    expect(() => validateQuery({ need: '9876543210' })).toThrow(/identifiers/);
    expect(() => validateQuery({ need: 'my otp' })).toThrow(/identifiers/);
    expect(() => validateQuery(null)).toThrow();
    expect(() => validateQuery([])).toThrow();
  });
});

describe('lookupAssistance on real records', () => {
  it('returns the locator link and says no centre list is held', () => {
    const r = lookupAssistance({ need: 'find_nearest_centre' }, NOW);
    expect(r.records.map((x) => x.id)).toEqual(['csc-official-locator']);
    expect(r.records[0].facts.find((f) => f.field === 'locatorLink').value).toBe('https://locator.csccloud.in/');
    expect(r.centres).toEqual([]);
    expect(r.gaps.join(' ')).toMatch(/No verified centre address list is held/);
    expect(r.anyCurrent).toBe(false);
  });
  it('returns the national helpline and the State sheet only for Rajasthan', () => {
    const all = lookupAssistance({ need: 'helpline' }, NOW).records.map((x) => x.id);
    expect(all).toEqual(['csc-citizen-helpdesk', 'rajasthan-emitra-technical-support']);
    const goa = lookupAssistance({ need: 'helpline', state: 'Goa' }, NOW);
    expect(goa.records.map((x) => x.id)).toEqual(['csc-citizen-helpdesk']);
    expect(goa.gaps.join(' ')).toMatch(/No verified State-run counter record is held for Goa/);
    const raj = lookupAssistance({ need: 'helpline', state: 'Rajasthan' }, NOW);
    expect(raj.records.map((x) => x.id)).toEqual(['csc-citizen-helpdesk', 'rajasthan-emitra-technical-support']);
    expect(raj.records[1].facts.find((f) => f.field === 'tollFree').value).toBe('181');
    expect(raj.records[1].audienceNote).toMatch(/not written as a citizen guide/);
  });
  it('reports route gaps instead of inventing guidance', () => {
    const r = lookupAssistance({ route: 'institution_mediated' }, NOW);
    expect(r.records).toEqual([]);
    expect(r.gaps.join(' ')).toMatch(/school or college mediated/);
    expect(lookupAssistance({ route: 'local_body' }, NOW).gaps.join(' ')).toMatch(/Panchayat/);
    expect(lookupAssistance({ route: 'online' }, NOW).gaps.join(' ')).toMatch(/online application route/);
  });
  it('lists the accessibility gap on every lookup', () => {
    expect(lookupAssistance({}, NOW).gaps.join(' ')).toMatch(/accessibility support/);
  });
  it('is deterministic regardless of key order', () => {
    const a = lookupAssistance({ state: 'Rajasthan', need: 'helpline' }, NOW);
    const b = lookupAssistance({ need: 'helpline', state: 'Rajasthan' }, NOW);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('never presents stale data as current and withholds all facts', () => {
    const r = lookupAssistance({ need: 'helpline' }, at('2027-06-01'));
    expect(r.records.every((x) => x.state === DISPLAY_STATE.STALE && x.facts.length === 0)).toBe(true);
    expect(r.anyCurrent).toBe(false);
  });
  it('prints provenance for every contact line', () => {
    const lines = printableGuide(lookupAssistance({ need: 'helpline' }, NOW));
    const text = lines.join('\n');
    expect(text).toMatch(/14599/);
    expect(text).toMatch(/verified 2026-12-07/);
    expect(text).toMatch(/published 2026-11-11/);
    expect(text).toMatch(/\[verified awaiting review\]/);
    expect(text).toMatch(/OTP/);
  });
  it('rejects bad queries', () => {
    expect(() => lookupAssistance({ phone: '9876543210' }, NOW)).toThrow();
    expect(() => lookupAssistance({}, 'nope')).toThrow(TypeError);
  });
});

describe('lookupAssistance with supplied TEST DATA', () => {
  const opts = { records: [testRecord()], centres: [testCentre(), testCentre({ id: 'test-centre-2', state: 'Kerala' })], allowTestData: true };
  it('returns a validated test centre only when allowed, and filters by State', () => {
    const r = lookupAssistance({ state: 'Goa', need: 'find_nearest_centre' }, T_NOW, opts);
    expect(r.centres.map((c) => c.id)).toEqual(['test-centre-1']);
    expect(r.centres[0].testData).toBe(true);
    expect(r.gaps.join(' ')).not.toMatch(/No verified centre address list/);
    const none = lookupAssistance({ state: 'Goa', need: 'find_nearest_centre' }, T_NOW, { ...opts, allowTestData: false });
    expect(none.centres).toEqual([]);
    expect(none.rejectedCentres[0].notes).toEqual(['test_data_not_shown']);
  });
  it('labels test centres in printed output', () => {
    expect(printableGuide(lookupAssistance({ need: 'find_nearest_centre' }, T_NOW, opts)).join('\n')).toMatch(/TEST DATA\]/);
  });
  it('shows an approved, fresh record as current and sorts current first', () => {
    const pending = testRecord({ id: 'a-pending', reviewStatus: 'pending_review' });
    const r = lookupAssistance({ need: 'helpline' }, T_NOW, { records: [pending, testRecord()] });
    expect(r.records.map((x) => [x.id, x.state])).toEqual([['test-record', 'current'], ['a-pending', 'verified_awaiting_review']]);
    expect(r.anyCurrent).toBe(true);
  });
  it('labels a record with an invented phone as unverified and withholds the fact', () => {
    const bad = testRecord({ facts: [testFact({ value: '7777' })] });
    const r = lookupAssistance({ need: 'helpline' }, T_NOW, { records: [bad] });
    expect(r.records[0]).toMatchObject({ state: 'unverified', facts: [] });
    expect(r.records[0].withheld[0].notes).toEqual(['phone_not_in_quote']);
  });
});
