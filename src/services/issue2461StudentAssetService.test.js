import { describe, it, expect } from 'vitest';
import {
  FRAUD_WARNING,
  WINDOW_STATUS,
  checkSourceUrl,
  compareRecords,
  coversState,
  cycleEndDay,
  diffRecords,
  evaluateApplicationWindow,
  evaluateFact,
  evaluateRecord,
  istDay,
  linkFlags,
  listRecords,
  officialApplyLink,
  parseDay,
  printableGuide,
  searchRecords,
} from './issue2461StudentAssetService.js';
import { STUDENT_ASSET_RECORDS, BENEFIT_FORM_GUIDE, ASSET_TYPE_LABELS, COMPARISON_ROWS, LAST_VERIFIED } from '../data/issue2461StudentAssetData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2099-03-10');

// TEST DATA ONLY: placeholder host and years; not a real scheme, date or amount.
const goodFact = () => ({
  value: 'Test data.', quote: 'test quote', locator: 'test page 1', sourceUrl: 'https://example.gov.in/test', publishedOn: '2099-01-01', lastVerifiedOn: '2099-03-01',
});
const base = () => ({
  id: 'test-asset',
  name: 'TEST DATA asset scheme',
  kind: 'scheme',
  assetTypes: ['bicycle'],
  implementingBody: 'TEST DATA department',
  coverage: { scope: 'state', states: ['Testland'] },
  benefitForm: 'in-kind-asset',
  student: { levels: ['class-9'], genders: ['girls'], institutionTypes: ['government'], basisField: 'benefit' },
  financialYear: '2098-99',
  sourceUrl: 'https://example.gov.in/test',
  publishedOn: '2099-01-01',
  lastVerifiedOn: '2099-03-01',
  reviewStatus: 'approved',
  version: 1,
  application: { mode: 'window', cycle: null, opensOn: '2099-03-01', closesOn: '2099-03-31', noticeUrl: 'https://example.gov.in/notice', noticeDate: '2099-02-20', applyUrl: 'https://example.gov.in/apply', note: '' },
  links: [{ url: 'https://example.gov.in/apply', role: 'apply', checkedOn: '2099-03-01', result: 'ok' }],
  facts: { benefit: goodFact() },
  journey: [{ n: 1, field: 'benefit', text: 'Step one.' }],
  notRead: [],
  history: [],
});

describe('dates', () => {
  it('parses strict days only', () => {
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('28/02/2099')).toBeNull();
    expect(parseDay(null)).toBeNull();
  });
  it('uses the India calendar day', () => {
    expect(istDay(new Date('2099-03-10T19:00:00Z'))).toBe('2099-03-11');
    expect(() => istDay('nope')).toThrow(TypeError);
  });
  it('ends a financial or academic year on 31 March', () => {
    expect(cycleEndDay('2021-22')).toBe('2022-03-31');
    expect(cycleEndDay('2021-23')).toBeNull();
    expect(cycleEndDay(null)).toBeNull();
  });
});

describe('source checks', () => {
  it('accepts exact official hosts and subdomains only', () => {
    expect(checkSourceUrl('https://pmsuryaghar.gov.in/').ok).toBe(true);
    expect(checkSourceUrl('https://agrimachinery.nic.in/a.pdf').ok).toBe(true);
    expect(checkSourceUrl('https://gov.in.evil.com/').ok).toBe(false);
    expect(checkSourceUrl('https://notgov.in/').ok).toBe(false);
    expect(checkSourceUrl('http://pmsuryaghar.gov.in/').reason).toBe('source_not_https_or_invalid');
    expect(checkSourceUrl('https://bit.ly/x').reason).toBe('shortened_or_ip_link');
    expect(checkSourceUrl('https://10.1.2.3/').reason).toBe('shortened_or_ip_link');
    expect(checkSourceUrl(null).reason).toBe('missing_source');
    expect(checkSourceUrl('https://x.com/PIBFactCheck/status/1').reason).toBe('non_official_domain');
  });
});

describe('fact provenance', () => {
  it('shows a fully sourced, fresh fact', () => {
    expect(evaluateFact(goodFact(), NOW)).toMatchObject({ shown: true, state: 'verified' });
  });
  it('withholds a fact without a quote or locator', () => {
    expect(evaluateFact({ ...goodFact(), quote: '' }, NOW).notes).toContain('missing_quote');
    expect(evaluateFact({ ...goodFact(), locator: undefined }, NOW).notes).toContain('missing_locator');
  });
  it('withholds unsourced, non-official, undated and future-dated facts', () => {
    expect(evaluateFact({ ...goodFact(), sourceUrl: null }, NOW).shown).toBe(false);
    expect(evaluateFact({ ...goodFact(), sourceUrl: 'https://example.com/x' }, NOW).state).toBe('unverified');
    expect(evaluateFact({ ...goodFact(), lastVerifiedOn: null }, NOW).state).toBe('unverified');
    expect(evaluateFact({ ...goodFact(), lastVerifiedOn: '2099-04-01' }, NOW).notes).toContain('verified_in_future');
    expect(evaluateFact({ ...goodFact(), publishedOn: '2099-04-01' }, NOW).notes).toContain('published_in_future');
    expect(evaluateFact({ ...goodFact(), publishedOn: '2099-03-05', lastVerifiedOn: '2099-03-02' }, NOW).notes).toContain('verified_before_published');
    expect(evaluateFact(null, NOW).state).toBe('missing');
  });
  it('treats a missing publication date as allowed but noted, never guessed', () => {
    const ev = evaluateFact({ ...goodFact(), publishedOn: null }, NOW);
    expect(ev.shown).toBe(true);
    expect(ev.notes).toContain('publication_date_not_shown');
  });
  it('withholds a stale fact and flags an old source', () => {
    expect(evaluateFact({ ...goodFact(), publishedOn: null, lastVerifiedOn: '2098-10-01' }, NOW)).toMatchObject({ shown: false, state: 'stale' });
    expect(evaluateFact({ ...goodFact(), publishedOn: '2095-01-01' }, NOW).notes).toContain('old_source');
  });
});

describe('application route', () => {
  it('is open only with every condition met', () => {
    const w = evaluateApplicationWindow(base(), NOW);
    expect(w.status).toBe(WINDOW_STATUS.OPEN);
    expect(w.showAsOpen).toBe(true);
    expect(w.daysToClose).toBe(21);
  });
  it('keeps the closing day valid until the end of the day and closes after it', () => {
    expect(evaluateApplicationWindow(base(), new Date('2099-03-31T23:59:59.999+05:30')).status).toBe('open');
    expect(evaluateApplicationWindow(base(), new Date('2099-04-01T00:00:00.000+05:30')).status).toBe('closed');
  });
  it('is upcoming before it opens', () => {
    expect(evaluateApplicationWindow({ ...base(), lastVerifiedOn: '2099-02-24' }, at('2099-02-25')).status).toBe('upcoming');
  });
  it('never shows open without approval, a notice, or fresh verification', () => {
    expect(evaluateApplicationWindow({ ...base(), reviewStatus: 'pending_review' }, NOW).status).toBe('unverified');
    const noNotice = base();
    noNotice.application.noticeUrl = null;
    expect(evaluateApplicationWindow(noNotice, NOW).status).toBe('unverified');
    const noDate = base();
    noDate.application.noticeDate = null;
    expect(evaluateApplicationWindow(noDate, NOW).status).toBe('unverified');
    expect(evaluateApplicationWindow({ ...base(), lastVerifiedOn: '2098-10-01' }, NOW).status).toBe('stale');
  });
  it('is not announced when dates are missing or the source does not describe a route', () => {
    const none = base();
    none.application = { ...none.application, opensOn: null, closesOn: null };
    expect(evaluateApplicationWindow(none, NOW).status).toBe('not_announced');
    const half = base();
    half.application.closesOn = null;
    expect(evaluateApplicationWindow(half, NOW).reasons).toContain('incomplete_dates');
    const nd = base();
    nd.application = { mode: 'not_described' };
    expect(evaluateApplicationWindow(nd, NOW).status).toBe('not_announced');
  });
  it('treats rolling intake as ongoing only with a dated notice and approval', () => {
    const r = base();
    r.application = { mode: 'rolling', noticeUrl: 'https://example.gov.in/n', noticeDate: '2099-03-01' };
    expect(evaluateApplicationWindow(r, NOW).status).toBe('ongoing');
    r.application.noticeUrl = null;
    expect(evaluateApplicationWindow(r, NOW).status).toBe('unverified');
    r.application.noticeUrl = 'https://example.gov.in/n';
    r.reviewStatus = 'pending_review';
    expect(evaluateApplicationWindow(r, NOW).showAsOpen).toBe(false);
  });
  it('labels institution-mediated routes and closes an ended cycle', () => {
    const r = base();
    r.application = { mode: 'institution_mediated', cycle: '2099-00' };
    expect(cycleEndDay('2099-00')).toBe('2100-03-31');
    expect(evaluateApplicationWindow(r, NOW).status).toBe('institution_mediated');
    expect(evaluateApplicationWindow(r, NOW).showAsOpen).toBe(false);
    r.application.cycle = '2097-98';
    expect(evaluateApplicationWindow(r, NOW).status).toBe('closed');
    expect(evaluateApplicationWindow(r, NOW).reasons).toContain('cycle_ended_no_later_cycle_found');
  });
  it('rejects invalid records', () => {
    expect(evaluateApplicationWindow({ ...base(), sourceUrl: 'http://example.gov.in/x' }, NOW).status).toBe('invalid');
    expect(evaluateApplicationWindow({ ...base(), implementingBody: '' }, NOW).reasons).toContain('missing_implementing_body');
    const bad = base();
    bad.application.closesOn = '2099-02-01';
    expect(evaluateApplicationWindow(bad, NOW).reasons).toContain('closes_before_opens');
  });
  it('never treats a viral claim as a scheme', () => {
    const w = evaluateApplicationWindow({ ...base(), kind: 'fraud-warning' }, NOW);
    expect(w.status).toBe('not_a_scheme');
    expect(w.showAsOpen).toBe(false);
  });
});

describe('record view and links', () => {
  it('shows only the journey steps whose facts are shown', () => {
    const r = base();
    expect(evaluateRecord(r, NOW).journey).toEqual([{ n: 1, text: 'Step one.' }]);
    r.facts.benefit.quote = '';
    const v = evaluateRecord(r, NOW);
    expect(v.journey).toEqual([]);
    expect(v.withheld[0]).toMatchObject({ field: 'benefit', state: 'unverified' });
  });
  it('flags unreachable links and refuses to offer them', () => {
    const r = base();
    r.links[0].result = 'unreachable';
    expect(linkFlags(r)[0].flagged).toBe(true);
    expect(officialApplyLink(r).url).toBeNull();
    expect(officialApplyLink(base()).url).toBe('https://example.gov.in/apply');
    const nonOfficial = base();
    nonOfficial.application.applyUrl = 'https://example.com/apply';
    expect(officialApplyLink(nonOfficial).url).toBeNull();
    expect(officialApplyLink({ ...base(), application: {} }).explanation).toMatch(/No public self-registration link/);
  });
  it('carries the fraud warning on every view', () => {
    expect(evaluateRecord(base(), NOW).fraudWarning).toBe(FRAUD_WARNING);
    expect(FRAUD_WARNING).toMatch(/never asks for your Aadhaar number, OTP, bank/);
  });
});

describe('filters, search and diff', () => {
  const recs = () => [base(), { ...base(), id: 'b', assetTypes: ['house'], coverage: { scope: 'national', states: [] }, benefitForm: 'grant', application: { mode: 'not_described' } }];
  it('groups by what may be said and filters by asset, state and form', () => {
    const g = listRecords(recs(), NOW);
    expect(g.open.map((v) => v.id)).toEqual(['test-asset']);
    expect(g.notAnnounced.map((v) => v.id)).toEqual(['b']);
    expect(listRecords(recs(), NOW, { assetType: 'house' }).open).toHaveLength(0);
    expect(listRecords(recs(), NOW, { state: 'Elsewhere' }).open).toHaveLength(0);
    expect(listRecords(recs(), NOW, { state: 'Elsewhere' }).notAnnounced).toHaveLength(1);
    expect(listRecords(recs(), NOW, { benefitForm: 'grant' }).notAnnounced).toHaveLength(1);
    expect(coversState(base(), 'Testland')).toBe(true);
  });
  it('searches text but refuses identifiers and credentials', () => {
    expect(searchRecords(recs(), 'house').map((r) => r.id)).toEqual(['b']);
    expect(searchRecords(recs(), '')).toHaveLength(2);
    expect(() => searchRecords(recs(), '1234 5678 9012')).toThrow(/identifiers/);
    expect(() => searchRecords(recs(), 'my otp is')).toThrow(/identifiers/);
    expect(() => searchRecords(recs(), 'a@b.co')).toThrow(/identifiers/);
    expect(() => searchRecords(recs(), 'x'.repeat(81))).toThrow(/too long/);
  });
  it('lists changes between versions for human review', () => {
    const after = { ...base(), version: 2, application: { ...base().application, closesOn: '2099-04-30' }, facts: { benefit: { ...goodFact(), value: 'Changed.' } } };
    const d = diffRecords(base(), after);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes.map((c) => c.field)).toEqual(['application', 'facts.benefit']);
    expect(() => diffRecords(base(), base())).toThrow(/higher version/);
    expect(() => diffRecords(base(), { ...after, id: 'other' })).toThrow(/same id/);
  });
  it('prints a checklist with provenance and flags', () => {
    const r = base();
    r.links[0].result = 'unreachable';
    const text = printableGuide([r], NOW).join('\n');
    expect(text).toContain('application route: open');
    expect(text).toContain('link flagged');
    expect(text).toContain('Civic Help Setu never asks');
  });
});

describe('student filters', () => {
  const recs = () => [
    base(),
    { ...base(), id: 'b', assetTypes: ['scooter'], student: { levels: ['undergraduate-year-1'], genders: ['girls'], institutionTypes: ['college-in-rajasthan'], basisField: 'benefit' } },
    { ...base(), id: 'c', assetTypes: ['tablet'], student: { levels: ['diploma'], genders: ['any'], institutionTypes: [], basisField: 'benefit' } },
    { ...base(), id: 'd', student: null },
  ];
  const ids = (g) => Object.values(g).flat().map((v) => v.id).sort();
  it('filters by level, gender and institution type', () => {
    expect(ids(listRecords(recs(), NOW, { level: 'class-9' }))).toEqual(['d', 'test-asset']);
    expect(ids(listRecords(recs(), NOW, { level: 'diploma' }))).toEqual(['c', 'd']);
    expect(ids(listRecords(recs(), NOW, { gender: 'boys' }))).toEqual(['c', 'd']);
    expect(ids(listRecords(recs(), NOW, { institutionType: 'college-in-rajasthan' }))).toEqual(['b', 'c', 'd']);
  });
  it('keeps records that do not state a dimension rather than hiding them', () => {
    expect(ids(listRecords(recs(), NOW, { level: 'class-9' }))).toContain('d');
    expect(ids(listRecords(recs(), NOW, { assetType: 'tablet', level: 'diploma' }))).toEqual(['c']);
  });
});

describe('old sources', () => {
  it('never shows open or ongoing from a source older than two years', () => {
    const w = { ...base(), publishedOn: '2096-01-01' };
    expect(evaluateApplicationWindow(w, NOW).status).toBe('unverified');
    expect(evaluateApplicationWindow(w, NOW).reasons).toContain('source_older_than_2_years');
    const r = { ...base(), publishedOn: '2096-01-01', application: { mode: 'rolling', noticeUrl: 'https://example.gov.in/n', noticeDate: '2099-03-01' } };
    expect(evaluateApplicationWindow(r, NOW).showAsOpen).toBe(false);
    const nd = { ...base(), publishedOn: '2096-01-01', application: { mode: 'not_described' } };
    expect(evaluateApplicationWindow(nd, NOW).status).toBe('not_announced');
    expect(evaluateApplicationWindow(nd, NOW).reasons).toContain('source_older_than_2_years');
    expect(evaluateRecord({ ...base(), facts: { benefit: { ...goodFact(), publishedOn: '2096-01-01' } } }, NOW).oldSource).toBe(true);
  });
});

describe('side-by-side comparison', () => {
  const rows = [{ key: 'benefit', label: 'What you get', fields: ['benefit'] }, { key: 'income', label: 'Income', fields: ['incomeCriteria'] }];
  const recs = () => [base(), { ...base(), id: 'b', name: 'TEST DATA two', facts: { benefit: { ...goodFact(), value: 'Other benefit.' } } }];
  it('builds cells from shown facts only and says when a fact is not confirmed', () => {
    const c = compareRecords(recs(), ['test-asset', 'b'], rows, NOW);
    expect(c.rows[0].cells.map((x) => x.text)).toEqual(['Test data.', 'Other benefit.']);
    expect(c.rows[0].cells[0].sources[0]).toMatchObject({ sourceUrl: 'https://example.gov.in/test', locator: 'test page 1' });
    expect(c.rows[1].cells.every((x) => x.confirmed === false)).toBe(true);
    expect(c.rows[1].cells[0].text).toMatch(/Not confirmed/);
    expect(c.notice).toMatch(/not an eligibility decision/);
    expect(c.records[0]).toMatchObject({ routeStatus: 'open', state: 'Testland' });
  });
  it('does not show a stale fact as a value', () => {
    const stale = recs();
    stale[1].facts.benefit.lastVerifiedOn = '2098-10-01';
    stale[1].facts.benefit.publishedOn = null;
    const c = compareRecords(stale, ['test-asset', 'b'], rows, NOW);
    expect(c.rows[0].cells[1].confirmed).toBe(false);
  });
  it('validates the selection', () => {
    expect(() => compareRecords(recs(), ['test-asset'], rows, NOW)).toThrow(/between 2 and 4/);
    expect(() => compareRecords(recs(), ['test-asset', 'test-asset'], rows, NOW)).toThrow(/only once/);
    expect(() => compareRecords(recs(), ['test-asset', 'zzz'], rows, NOW)).toThrow(/Unknown record/);
  });
});

describe('researched records (read from official pages on the last-verified date)', () => {
  const TODAY = at(LAST_VERIFIED);
  const byId = (id) => STUDENT_ASSET_RECORDS.find((r) => r.id === id);

  it('has unique ids, an implementing body, an official source and filter keys backed by a fact', () => {
    const ids = STUDENT_ASSET_RECORDS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(6);
    for (const r of STUDENT_ASSET_RECORDS) {
      expect(r.implementingBody).toBeTruthy();
      expect(checkSourceUrl(r.sourceUrl).ok).toBe(true);
      expect(parseDay(r.lastVerifiedOn)).toBe(LAST_VERIFIED);
      expect(Object.keys(BENEFIT_FORM_GUIDE)).toContain(r.benefitForm);
      for (const a of r.assetTypes) expect(Object.keys(ASSET_TYPE_LABELS)).toContain(a);
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.notRead.length).toBeGreaterThan(0);
      expect(Object.keys(r.facts)).toContain(r.student.basisField);
    }
  });
  it('gives every fact a quote, locator, official source and verification date', () => {
    for (const r of STUDENT_ASSET_RECORDS) {
      for (const [name, f] of Object.entries(r.facts)) {
        const ev = evaluateFact(f, TODAY);
        expect(ev.shown, `${r.id}.${name}`).toBe(true);
        expect(f.quote.length).toBeGreaterThan(5);
        expect(f.locator.length).toBeGreaterThan(5);
      }
    }
  });
  it('shows no scheme as open, and labels each route honestly', () => {
    const g = listRecords(STUDENT_ASSET_RECORDS, TODAY);
    expect(g.open).toHaveLength(0);
    expect(g.ongoing).toHaveLength(0);
    expect(g.closed.map((v) => v.id)).toEqual(['up-digishakti-tablet-smartphone-2021-22']);
    expect(g.notAScheme.map((v) => v.id)).toEqual(['viral-student-laptop-claims']);
    expect(g.notAnnounced.map((v) => v.id).sort()).toEqual(['bihar-mukhyamantri-balika-cycle', 'rajasthan-kalibai-bheel-scooty', 'tn-free-bicycle-class-11', 'wb-sabooj-sathi-bicycles']);
  });
  it('flags the West Bengal page as an old source and its unreachable portal, and offers no apply link', () => {
    const v = evaluateRecord(byId('wb-sabooj-sathi-bicycles'), TODAY);
    expect(v.oldSource).toBe(true);
    expect(v.window.reasons).toContain('source_older_than_2_years');
    expect(v.links.filter((l) => l.flagged).map((l) => l.url)).toEqual(['https://wbsaboojsathi.gov.in/']);
    expect(v.applyLink.url).toBeNull();
  });
  it('treats the Uttar Pradesh scheme as ended and institution-run', () => {
    const w = evaluateRecord(byId('up-digishakti-tablet-smartphone-2021-22'), TODAY).window;
    expect(w.status).toBe('closed');
    expect(w.reasons).toContain('cycle_ended_no_later_cycle_found');
    expect(byId('up-digishakti-tablet-smartphone-2021-22').facts.applicationRoute.value).toMatch(/do not register or apply on any portal/);
  });
  it('records the Rajasthan conditions exactly as printed', () => {
    const r = byId('rajasthan-kalibai-bheel-scooty');
    expect(r.facts.mandatoryEligibility.value).toMatch(/65%/);
    expect(r.facts.mandatoryEligibility.value).toMatch(/75%/);
    expect(r.facts.incomeCriteria.value).toMatch(/2,50,000/);
    expect(r.facts.benefit.value).toMatch(/No rupee amount is stated/);
    expect(evaluateRecord(r, TODAY).journey).toHaveLength(3);
  });
  it('does not invent a Tamil Nadu income limit or a Bihar application route', () => {
    expect(byId('tn-free-bicycle-class-11').facts.incomeCriteria.value).toMatch(/no income limit is stated/);
    const bihar = evaluateRecord(byId('bihar-mukhyamantri-balika-cycle'), TODAY);
    expect(bihar.window.status).toBe('not_announced');
    expect(bihar.notRead).toContain('application route and documents');
  });
  it('filters the researched records by level and asset', () => {
    const g = listRecords(STUDENT_ASSET_RECORDS, TODAY, { assetType: 'bicycle', level: 'class-9' });
    expect(Object.values(g).flat().map((v) => v.id).sort()).toEqual(['bihar-mukhyamantri-balika-cycle', 'wb-sabooj-sathi-bicycles']);
    const girls = listRecords(STUDENT_ASSET_RECORDS, TODAY, { gender: 'girls', state: 'Rajasthan' });
    expect(Object.values(girls).flat().map((v) => v.id).sort()).toEqual(['rajasthan-kalibai-bheel-scooty', 'viral-student-laptop-claims']);
  });
  it('compares real records side by side with provenance and not-confirmed gaps', () => {
    const c = compareRecords(STUDENT_ASSET_RECORDS, ['tn-free-bicycle-class-11', 'rajasthan-kalibai-bheel-scooty', 'bihar-mukhyamantri-balika-cycle'], COMPARISON_ROWS, TODAY);
    const income = c.rows.find((r) => r.key === 'incomeCriteria').cells;
    expect(income[0].confirmed).toBe(true);
    expect(income[1].text).toMatch(/2,50,000/);
    expect(income[2].confirmed).toBe(false);
    const route = c.rows.find((r) => r.key === 'route').cells;
    expect(route[1].text).toMatch(/SSO portal/);
    expect(route[0].text).toMatch(/Not confirmed/);
    expect(c.records.map((r) => r.routeStatus)).toEqual(['not_announced', 'not_announced', 'not_announced']);
  });
  it('withholds every fact once verification is older than 90 days', () => {
    for (const r of STUDENT_ASSET_RECORDS) {
      const v = evaluateRecord(r, at('2027-04-15'));
      expect(v.facts).toHaveLength(0);
      expect(v.withheld.every((x) => x.state === 'stale')).toBe(true);
    }
  });
  it('prints without asserting any route as open and with warnings', () => {
    const text = printableGuide(STUDENT_ASSET_RECORDS, TODAY).join('\n');
    expect(text).not.toMatch(/application route: (open|ongoing)/);
    expect(text).toContain('source is more than 2 years old');
    expect(text).toContain('link flagged: https://wbsaboojsathi.gov.in/');
    expect(text).toContain('application route: closed');
  });
});
