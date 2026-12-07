import { describe, it, expect } from 'vitest';
import {
  FRAUD_WARNING,
  WINDOW_STATUS,
  checkSourceUrl,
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
} from './issue2439AssetBenefitService.js';
import { ASSET_BENEFIT_RECORDS, BENEFIT_FORM_GUIDE, ASSET_TYPE_LABELS, LAST_VERIFIED } from '../data/issue2439AssetBenefitData.js';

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

describe('researched records (read from official pages on the last-verified date)', () => {
  const TODAY = at(LAST_VERIFIED);
  const ids = ASSET_BENEFIT_RECORDS.map((r) => r.id);

  it('has unique ids, an implementing body and an official source on every record', () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(6);
    for (const r of ASSET_BENEFIT_RECORDS) {
      expect(r.implementingBody).toBeTruthy();
      expect(checkSourceUrl(r.sourceUrl).ok).toBe(true);
      expect(parseDay(r.lastVerifiedOn)).toBe(LAST_VERIFIED);
      expect(Object.keys(BENEFIT_FORM_GUIDE)).toContain(r.benefitForm);
      for (const a of r.assetTypes) expect(Object.keys(ASSET_TYPE_LABELS)).toContain(a);
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.notRead.length).toBeGreaterThan(0);
    }
  });
  it('gives every fact a quote, locator, official source and verification date', () => {
    for (const r of ASSET_BENEFIT_RECORDS) {
      for (const [name, f] of Object.entries(r.facts)) {
        const ev = evaluateFact(f, TODAY);
        expect(ev.shown, `${r.id}.${name}`).toBe(true);
        expect(f.quote.length).toBeGreaterThan(5);
        expect(f.locator.length).toBeGreaterThan(5);
        if (f.publishedOn == null) expect(ev.notes).toContain('publication_date_not_shown');
      }
    }
  });
  it('shows no scheme as open or ongoing, because none is reviewed or has a dated intake notice', () => {
    const g = listRecords(ASSET_BENEFIT_RECORDS, TODAY);
    expect(g.open).toHaveLength(0);
    expect(g.ongoing).toHaveLength(0);
    expect(g.needsAttention.map((v) => v.id)).toEqual(expect.arrayContaining(['pm-surya-ghar-rooftop-solar', 'adip-aids-and-appliances', 'pm-vishwakarma-toolkit']));
  });
  it('labels the state-run and undescribed routes correctly', () => {
    const byId = Object.fromEntries(ASSET_BENEFIT_RECORDS.map((r) => [r.id, evaluateRecord(r, TODAY)]));
    expect(byId['smam-farm-machinery-subsidy'].window.status).toBe('institution_mediated');
    expect(byId['pmay-g-rural-housing'].window.status).toBe('not_announced');
    expect(byId['viral-free-laptop-claims'].window.status).toBe('not_a_scheme');
  });
  it('keeps the viral laptop claim out of the real schemes and says it is fake', () => {
    const warning = ASSET_BENEFIT_RECORDS.find((r) => r.id === 'viral-free-laptop-claims');
    expect(warning.kind).toBe('fraud-warning');
    expect(warning.benefitForm).toBe('none');
    expect(warning.facts.finding.value).toMatch(/fake/);
    expect(listRecords(ASSET_BENEFIT_RECORDS, TODAY).notAScheme.map((v) => v.id)).toEqual(['viral-free-laptop-claims']);
  });
  it('flags the unreachable PMAY-G portal and offers no apply link', () => {
    const r = ASSET_BENEFIT_RECORDS.find((x) => x.id === 'pmay-g-rural-housing');
    expect(linkFlags(r).some((l) => l.flagged && l.url === 'https://pmayg.nic.in/')).toBe(true);
    expect(evaluateRecord(r, TODAY).applyLink.url).toBeNull();
  });
  it('offers an apply link only where the portal was reachable', () => {
    const sg = ASSET_BENEFIT_RECORDS.find((x) => x.id === 'pm-surya-ghar-rooftop-solar');
    expect(evaluateRecord(sg, TODAY).applyLink.url).toBe('https://pmsuryaghar.gov.in/');
    const vish = ASSET_BENEFIT_RECORDS.find((x) => x.id === 'pm-vishwakarma-toolkit');
    expect(evaluateRecord(vish, TODAY).applyLink.url).toBeNull();
  });
  it('withholds every fact once verification is older than 90 days', () => {
    const later = at('2027-04-15');
    for (const r of ASSET_BENEFIT_RECORDS) {
      const v = evaluateRecord(r, later);
      expect(v.facts).toHaveLength(0);
      expect(v.withheld.every((x) => x.state === 'stale')).toBe(true);
    }
  });
  it('records the confirmed ADIP figures exactly as printed', () => {
    const adip = ASSET_BENEFIT_RECORDS.find((x) => x.id === 'adip-aids-and-appliances');
    expect(adip.facts.incomeAndSubsidyLevel.value).toMatch(/Rs 22,500/);
    expect(adip.facts.incomeAndSubsidyLevel.value).toMatch(/Rs 30,000/);
    expect(adip.facts.mandatoryEligibility.value).toMatch(/40%/);
  });
  it('finds records by asset type and text', () => {
    expect(listRecords(ASSET_BENEFIT_RECORDS, TODAY, { assetType: 'solar-system' }).needsAttention).toHaveLength(1);
    expect(searchRecords(ASSET_BENEFIT_RECORDS, 'wheelchair')).toHaveLength(0);
    expect(searchRecords(ASSET_BENEFIT_RECORDS, 'disability').map((r) => r.id)).toEqual(['adip-aids-and-appliances']);
  });
  it('prints without asserting any route as open', () => {
    const text = printableGuide(ASSET_BENEFIT_RECORDS, TODAY).join('\n');
    expect(text).not.toMatch(/application route: open/);
    expect(text).not.toMatch(/application route: ongoing/);
    expect(text).toContain('awaiting maintainer review');
    expect(text).toContain('link flagged: https://pmayg.nic.in/');
  });
});
