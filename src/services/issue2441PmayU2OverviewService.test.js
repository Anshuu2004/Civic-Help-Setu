import { describe, it, expect } from 'vitest';
import {
  buildOverview,
  checkSourceUrl,
  diffRecords,
  evaluateApplicationWindow,
  evaluateFact,
  evaluateRecord,
  evaluateSchemePeriod,
  indicativePathways,
  istDay,
  parseDay,
  parsePublished,
  printableOverview,
} from './issue2441PmayU2OverviewService.js';
import { PMAY_U2_RECORDS, FRAUD_WARNING, VERIFIED_ON } from '../data/issue2441PmayU2OverviewData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2026-12-07');

// TEST DATA ONLY: placeholder host and years; not a real scheme, date or amount.
const base = () => ({
  id: 'test-vertical',
  name: 'TEST DATA vertical',
  kind: 'vertical',
  vertical: 'BLC',
  administeringBody: 'TEST DATA body',
  incomeBands: ['EWS'],
  sourceUrl: 'https://example.gov.in/test',
  publishedOn: '2099-01-01',
  lastVerifiedOn: '2099-03-01',
  reviewStatus: 'approved',
  version: 1,
  application: { status: 'open', opensOn: '2099-03-01', closesOn: '2099-03-31', noticeUrl: 'https://example.gov.in/notice', noticeDate: '2099-02-20', note: '' },
  facts: {
    size: { value: 'Test data.', quote: 'test quote', locator: 'Para 0', sourceUrl: 'https://example.gov.in/test', publishedOn: '2099-01-01', lastVerifiedOn: '2099-03-01' },
  },
  history: [],
});
const T = at('2099-03-10');

describe('dates', () => {
  it('parses strict days only', () => {
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('28-02-2099')).toBeNull();
    expect(parseDay(null)).toBeNull();
  });
  it('accepts a month-only publication date', () => {
    expect(parsePublished('2024-09')).toEqual({ day: '2024-09-01', monthOnly: true });
    expect(parsePublished('2024-13')).toBeNull();
    expect(parsePublished('2024-09-31')).toBeNull();
  });
  it('uses India calendar day', () => {
    expect(istDay(new Date('2099-03-09T19:00:00Z'))).toBe('2099-03-10');
    expect(() => istDay('nope')).toThrow(TypeError);
  });
});

describe('source checks', () => {
  it('accepts official hosts and rejects lookalikes', () => {
    expect(checkSourceUrl('https://pmaymis.gov.in/x').ok).toBe(true);
    expect(checkSourceUrl('https://pmay-urban.gov.in/').ok).toBe(true);
    expect(checkSourceUrl('https://fakegov.in/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('https://gov.in.evil.com/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('https://pmay-urban.gov.in.evil.com/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('http://pmaymis.gov.in').reason).toBe('source_not_https_or_invalid');
    expect(checkSourceUrl('https://bit.ly/abc').reason).toBe('shortened_or_ip_link');
    expect(checkSourceUrl('https://10.0.0.1/a').reason).toBe('shortened_or_ip_link');
    expect(checkSourceUrl('').reason).toBe('missing_source');
  });
});

describe('facts', () => {
  const fact = base().facts.size;
  it('shows a sourced, quoted, located, fresh fact', () => expect(evaluateFact(fact, T)).toMatchObject({ shown: true, state: 'verified' }));
  it('requires a quote and a locator', () => {
    expect(evaluateFact({ ...fact, quote: '' }, T).notes).toContain('missing_quote');
    expect(evaluateFact({ ...fact, locator: undefined }, T).notes).toContain('missing_locator');
  });
  it('notes a missing publication date only when the basis is explained', () => {
    const r = evaluateFact({ ...fact, publishedOn: null, publicationBasis: 'Page shows no date.' }, T);
    expect(r.shown).toBe(true);
    expect(r.notes).toContain('publication_date_not_shown');
    expect(evaluateFact({ ...fact, publishedOn: null }, T).notes).toContain('missing_publication_basis');
  });
  it('flags a month-only publication date', () => {
    expect(evaluateFact({ ...fact, publishedOn: '2099-01' }, T).notes).toContain('publication_month_only');
  });
  it('withholds a fact with no source or a non-official source', () => {
    expect(evaluateFact({ ...fact, sourceUrl: undefined }, T).shown).toBe(false);
    expect(evaluateFact({ ...fact, sourceUrl: 'https://example.com/a' }, T).state).toBe('unverified');
  });
  it('withholds an empty value and bad dates', () => {
    expect(evaluateFact({ ...fact, value: ' ' }, T).state).toBe('missing');
    expect(evaluateFact({ ...fact, lastVerifiedOn: '2099-13-01' }, T).shown).toBe(false);
    expect(evaluateFact({ ...fact, lastVerifiedOn: '2099-04-01' }, T).notes).toContain('verified_in_future');
    expect(evaluateFact({ ...fact, publishedOn: '2099-03-05', lastVerifiedOn: '2099-03-01' }, T).notes).toContain('verified_before_published');
    expect(evaluateFact({ ...fact, publishedOn: '2099-05-05' }, T).notes).toContain('published_in_future');
  });
  it('treats verification exactly 90 days old as fresh and 91 as stale', () => {
    expect(evaluateFact({ ...fact, publishedOn: null, publicationBasis: 'x', lastVerifiedOn: '2098-12-10' }, T).shown).toBe(true);
    expect(evaluateFact({ ...fact, publishedOn: null, publicationBasis: 'x', lastVerifiedOn: '2098-12-09' }, T)).toMatchObject({ shown: false, state: 'stale' });
  });
});

describe('application window', () => {
  const w = (patch = {}, appPatch = {}, now = T) => evaluateApplicationWindow({ ...base(), ...patch, application: { ...base().application, ...appPatch } }, now);
  it('is open inside the window', () => expect(w()).toMatchObject({ status: 'open', showAsOpen: true, daysToClose: 21 }));
  it('is open on the closing day until the end of that day', () => {
    expect(w({}, {}, at('2099-03-31', '23:59:59')).status).toBe('open');
    expect(w({}, {}, at('2099-04-01', '00:00:00')).status).toBe('closed');
  });
  it('is upcoming before it opens and closed after', () => {
    expect(w({ lastVerifiedOn: '2099-02-20' }, {}, at('2099-02-25')).status).toBe('upcoming');
    expect(w({}, {}, at('2099-05-01')).status).toBe('closed');
  });
  it('is not open without approval, a notice link or fresh verification', () => {
    expect(w({ reviewStatus: 'pending_review' })).toMatchObject({ status: 'unverified', showAsOpen: false });
    expect(w({}, { noticeUrl: null }).status).toBe('unverified');
    expect(w({}, { noticeUrl: 'https://example.com/x' }).status).toBe('unverified');
    expect(w({ lastVerifiedOn: '2098-01-01' }).status).toBe('stale');
  });
  it('is not announced when dates are missing and invalid when they are malformed', () => {
    expect(w({}, { opensOn: null, closesOn: null }).status).toBe('not_announced');
    expect(w({}, { closesOn: null }).reasons).toContain('incomplete_dates');
    expect(w({}, { closesOn: '2099-02-01' }).status).toBe('invalid');
    expect(w({}, { opensOn: 'soon' }).status).toBe('invalid');
    expect(w({ sourceUrl: 'https://example.com' }).status).toBe('invalid');
  });
});

describe('real PMAY-U 2.0 records', () => {
  const FACT_COUNT = PMAY_U2_RECORDS.reduce((n, r) => n + Object.keys(r.facts).length, 0);

  it('holds the scheme record and the four verticals', () => {
    expect(PMAY_U2_RECORDS.map((r) => r.vertical ?? r.kind)).toEqual(['scheme', 'BLC', 'AHP', 'ARH', 'ISS']);
    expect(FACT_COUNT).toBeGreaterThanOrEqual(45);
  });
  it('every fact is shown as verified with a quote, locator and official source on the verification day', () => {
    for (const r of PMAY_U2_RECORDS) {
      for (const [name, fact] of Object.entries(r.facts)) {
        const ev = evaluateFact(fact, NOW);
        expect(ev, `${r.id}.${name}`).toMatchObject({ shown: true, state: 'verified' });
        expect(fact.lastVerifiedOn).toBe(VERIFIED_ON);
        expect(fact.quote.length).toBeGreaterThan(10);
        expect(fact.quote.length).toBeLessThan(260);
        expect(fact.locator.length).toBeGreaterThan(3);
        if (fact.publishedOn == null) expect(fact.publicationBasis).toMatch(/shows no/);
      }
    }
  });
  it('shows no application window as open now or on any day, and no record is approved', () => {
    for (const r of PMAY_U2_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(evaluateApplicationWindow(r, NOW)).toMatchObject({ status: 'not_announced', showAsOpen: false });
      expect(evaluateApplicationWindow(r, at('2027-06-01')).showAsOpen).toBe(false);
    }
  });
  it('withholds every fact as stale after the freshness limit instead of showing it as current', () => {
    const later = at('2027-03-08');
    for (const r of PMAY_U2_RECORDS) {
      const v = evaluateRecord(r, later);
      expect(v.facts).toHaveLength(0);
      expect(v.withheld.every((x) => x.state === 'stale')).toBe(true);
    }
    expect(evaluateRecord(PMAY_U2_RECORDS[0], at('2027-03-07')).facts.length).toBeGreaterThan(0);
  });
  it('carries the verified key numbers', () => {
    const find = (id, f) => PMAY_U2_RECORDS.find((r) => r.id === id).facts[f].value;
    expect(find('pmay-u2-scheme', 'incomeBands')).toMatch(/Rs 3 lakh.*Rs 6 lakh.*Rs 9 lakh/);
    expect(find('pmay-u2-scheme', 'noPuccaHouse')).toMatch(/pucca house/);
    expect(find('pmay-u2-blc', 'assistanceTable')).toMatch(/2\.50 lakh/);
    expect(find('pmay-u2-blc', 'instalments')).toMatch(/40:40:20/);
    expect(find('pmay-u2-iss', 'subsidyLimits')).toMatch(/1\.80 lakh/);
    expect(find('pmay-u2-iss', 'subsidyLimits')).toMatch(/Rs 25 lakh/);
    expect(find('pmay-u2-iss', 'subsidyLimits')).toMatch(/Rs 35 lakh/);
    expect(find('pmay-u2-arh', 'builderGrant')).toMatch(/3,000/);
  });
  it('classifies the benefit type of each vertical', () => {
    for (const r of PMAY_U2_RECORDS.filter((x) => x.kind === 'vertical')) expect(r.benefitType.length).toBeGreaterThan(20);
    expect(PMAY_U2_RECORDS.find((r) => r.vertical === 'ARH').benefitType).toMatch(/In-kind/);
    expect(PMAY_U2_RECORDS.find((r) => r.vertical === 'ISS').benefitType).toMatch(/Loan-linked/);
  });
  it('does not state an ARH tenant application procedure and says so', () => {
    const arh = PMAY_U2_RECORDS.find((r) => r.vertical === 'ARH');
    expect(arh.application.note).toMatch(/unverified/);
  });
  it('never asks for or reproduces identifiers in the data', () => {
    const text = JSON.stringify(PMAY_U2_RECORDS);
    expect(text).not.toMatch(/\b\d{4}\s\d{4}\s\d{4}\b/);
    expect(text).not.toMatch(/@gmail\./i);
    expect(FRAUD_WARNING).toMatch(/does not collect Aadhaar/);
  });
  it('builds the overview with the scheme period but never as an open window', () => {
    const o = buildOverview(PMAY_U2_RECORDS, NOW);
    expect(o.verticals.map((v) => v.vertical)).toEqual(['BLC', 'AHP', 'ARH', 'ISS']);
    expect(o.missingVerticals).toEqual([]);
    expect(o.scheme.period).toEqual({ label: 'scheme_period_started', started: true, periodEndNotStated: true });
    expect(o.verticals.every((v) => v.window.showAsOpen === false)).toBe(true);
    expect(buildOverview(PMAY_U2_RECORDS.slice(0, 2), NOW).missingVerticals).toEqual(['AHP', 'ARH', 'ISS']);
  });
  it('labels the scheme period before the start date correctly', () => {
    expect(evaluateSchemePeriod(PMAY_U2_RECORDS[0], at('2024-08-31')).label).toBe('scheme_period_not_yet_started');
    expect(evaluateSchemePeriod({}, NOW).label).toBe('unverified');
  });
});

describe('indicative pathway finder', () => {
  const ask = (a) => indicativePathways(PMAY_U2_RECORDS, a);
  const rel = (res, v) => res.find((x) => x.vertical === v).relevance;

  it('matches the stated goal and band without ever saying eligible', () => {
    const res = ask({ ownsPuccaHouse: 'no', incomeBand: 'up_to_3_lakh', goal: 'build_on_own_land' });
    expect(rel(res, 'BLC')).toBe('may_be_relevant');
    expect(res.find((x) => x.vertical === 'BLC').matchesGoal).toBe(true);
    expect(JSON.stringify(res)).not.toMatch(/"relevance":"eligible"/);
    expect(res.every((x) => /not an eligibility decision/.test(x.disclaimer))).toBe(true);
  });
  it('excludes EWS-only verticals for LIG and MIG households', () => {
    const lig = ask({ ownsPuccaHouse: 'no', incomeBand: 'above_3_up_to_6_lakh', goal: 'rent' });
    expect(rel(lig, 'BLC')).toBe('not_matching_stated_conditions');
    expect(rel(lig, 'AHP')).toBe('not_matching_stated_conditions');
    expect(rel(lig, 'ARH')).toBe('may_be_relevant');
    const mig = ask({ ownsPuccaHouse: 'no', incomeBand: 'above_6_up_to_9_lakh', goal: 'rent' });
    expect(rel(mig, 'ARH')).toBe('not_matching_stated_conditions');
    expect(rel(mig, 'ISS')).toBe('may_be_relevant');
  });
  it('matches nothing for a family that owns a pucca house or earns above Rs 9 lakh', () => {
    const owns = ask({ ownsPuccaHouse: 'yes', incomeBand: 'up_to_3_lakh', goal: 'build_on_own_land' });
    expect(owns.every((x) => x.relevance === 'not_matching_stated_conditions')).toBe(true);
    const high = ask({ ownsPuccaHouse: 'no', incomeBand: 'above_9_lakh', goal: 'buy_or_build_with_home_loan' });
    expect(high.every((x) => x.relevance === 'not_matching_stated_conditions')).toBe(true);
  });
  it('asks to check with the ULB when ownership is unsure', () => {
    expect(rel(ask({ ownsPuccaHouse: 'unsure', incomeBand: 'up_to_3_lakh', goal: 'build_on_own_land' }), 'BLC')).toBe('check_with_ulb');
  });
  it('rejects extra fields, bad values and identifier-like answers', () => {
    expect(() => ask({ ownsPuccaHouse: 'no', incomeBand: 'up_to_3_lakh', goal: 'rent', aadhaar: '1234 5678 9012' })).toThrow(/not accepted/);
    expect(() => ask({ ownsPuccaHouse: 'no', incomeBand: 'up_to_3_lakh', goal: 'rent', name: 'A' })).toThrow(/not accepted/);
    expect(() => ask({ ownsPuccaHouse: 'maybe', incomeBand: 'up_to_3_lakh', goal: 'rent' })).toThrow(/ownsPuccaHouse/);
    expect(() => ask({ ownsPuccaHouse: 'no', incomeBand: '5 lakh', goal: 'rent' })).toThrow(/incomeBand/);
    expect(() => ask({ ownsPuccaHouse: 'no', incomeBand: 'up_to_3_lakh', goal: '9876543210' })).toThrow(/goal/);
    expect(() => ask(undefined)).toThrow();
  });
});

describe('change detection', () => {
  it('lists changed windows, values, quotes and requires review', () => {
    const a = base();
    const b = { ...base(), version: 2, application: { ...a.application, closesOn: '2099-04-30' }, facts: { size: { ...a.facts.size, value: 'Changed.', quote: 'new quote' } } };
    const d = diffRecords(a, b);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes.map((c) => c.field)).toEqual(expect.arrayContaining(['application', 'facts.size.value', 'facts.size.quote']));
  });
  it('requires the same id and a higher version, and reports no change for identical content', () => {
    expect(() => diffRecords(base(), { ...base(), id: 'x', version: 2 })).toThrow(/same id/);
    expect(() => diffRecords(base(), base())).toThrow(/higher version/);
    expect(diffRecords(base(), { ...base(), version: 2 }).requiresHumanReview).toBe(false);
  });
});

describe('printable overview', () => {
  it('carries the warning, locators and sources, and never prints OPEN', () => {
    const lines = printableOverview(PMAY_U2_RECORDS, NOW, FRAUD_WARNING);
    expect(lines[0]).toMatch(/2026-12-07/);
    expect(lines[1]).toMatch(/does not collect Aadhaar/);
    expect(lines.join('\n')).not.toMatch(/OPEN until/);
    expect(lines.some((l) => /application window: not announced/.test(l))).toBe(true);
    expect(lines.some((l) => /Para 3\.3, printed p\. 3 \(PDF p\. 17\)/.test(l))).toBe(true);
    expect(lines.some((l) => /published 2024-09/.test(l))).toBe(true);
    expect(lines.some((l) => /date not shown on source/.test(l))).toBe(true);
    expect(lines.findIndex((l) => /scheme-wide/.test(l))).toBeLessThan(lines.findIndex((l) => /Beneficiary Led Construction/.test(l)));
  });
  it('lists withheld facts when stale', () => {
    const lines = printableOverview(PMAY_U2_RECORDS, at('2027-06-01'), FRAUD_WARNING);
    expect(lines.some((l) => /withheld \(stale\)/.test(l))).toBe(true);
  });
});
