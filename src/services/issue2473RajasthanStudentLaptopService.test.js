import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS, WINDOW_STATUS, CLAIM_IDS, evaluateFact, evaluateRecordFacts, recordStatus, windowStatus, compareBenefits,
  statusSummary, routeGuide, checkClaim, fakeClaimNotice, buildGuide, printableGuide,
} from './issue2473RajasthanStudentLaptopService.js';
import {
  RAJASTHAN_LAPTOP_RECORDS, FETCH_EVIDENCE, OFFICIAL_LINKS, SAFETY_WARNINGS, COVERAGE_GAPS, UNVERIFIED_CLAIMS,
} from '../data/issue2473RajasthanStudentLaptopData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => RAJASTHAN_LAPTOP_RECORDS.find((r) => r.id === id);
const RGDY = byId('rajasthan-rgdy-laptop-distribution');
const EV = byId('rajasthan-tablet-laptop-evoucher-2026-27');
const clone = (o) => JSON.parse(JSON.stringify(o));

describe('researched records', () => {
  it('has two records and 15 sourced facts, all pending review', () => {
    expect(RAJASTHAN_LAPTOP_RECORDS).toHaveLength(2);
    expect(Object.keys(RGDY.facts)).toHaveLength(10);
    expect(Object.keys(EV.facts)).toHaveLength(5);
    for (const r of RAJASTHAN_LAPTOP_RECORDS) expect(r.reviewStatus).toBe('pending_review');
  });
  it('every fact is shown on the verification day with a quote of at most 25 words, locator, basis and a date or date basis', () => {
    for (const r of RAJASTHAN_LAPTOP_RECORDS) {
      for (const [field, f] of Object.entries(r.facts)) {
        expect(evaluateFact(f, TODAY).shown, `${r.id}.${field}`).toBe(true);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
        expect(['machine_checked_text', 'machine_checked_latin_token']).toContain(f.quoteBasis);
        expect(new URL(f.sourceUrl).hostname).toMatch(/\.rajasthan\.gov\.in$/);
      }
    }
  });
  it('only the two budget-speech facts use the Latin-token basis', () => {
    const latin = Object.entries(EV.facts).filter(([, f]) => f.quoteBasis === 'machine_checked_latin_token').map(([k]) => k);
    expect(latin).toEqual(['budgetSpeech', 'tabletLaptopToken']);
    for (const f of Object.values(RGDY.facts)) expect(f.quoteBasis).toBe('machine_checked_text');
  });
  it('fetch evidence has a 64-hex hash per source', () => {
    expect(FETCH_EVIDENCE).toHaveLength(3);
    for (const e of FETCH_EVIDENCE) expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('official links are https and labelled by purpose', () => {
    for (const l of OFFICIAL_LINKS) {
      expect(l.url.startsWith('https://')).toBe(true);
      expect(l.purpose.length).toBeGreaterThan(10);
    }
  });
  it('states no laptop price or specification and no total for the state', () => {
    expect(RGDY.facts.benefit.value).toMatch(/no laptop price, model or specification/);
    expect(COVERAGE_GAPS.some((g) => /cut-off, number of students, start year, portal/.test(g))).toBe(true);
  });
});

describe('fact evaluation rules', () => {
  const f = () => clone(RGDY.facts.stateLevelCutoff);
  it('withholds non-official hosts, missing locator, long quote, missing quote basis and http', () => {
    expect(evaluateFact({ ...f(), sourceUrl: 'https://example.com/x' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), locator: '' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), quote: Array(26).fill('w').join(' ') }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), quoteBasis: undefined }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), sourceUrl: 'http://dipr.rajasthan.gov.in/x' }, TODAY).shown).toBe(false);
  });
  it('needs a date basis when no publication date is printed', () => {
    expect(evaluateFact({ ...f(), dateBasis: null }, TODAY).shown).toBe(false);
  });
  it('marks everything stale after 90 days', () => {
    const { facts, withheld } = evaluateRecordFacts(RGDY, at('2027-03-15'));
    expect(Object.keys(facts)).toHaveLength(0);
    expect(withheld.every((w) => w.state === 'stale')).toBe(true);
  });
});

describe('status', () => {
  it('RGDY is source_old_status_unconfirmed (portal entry from March 2024) and never running or open', () => {
    const s = recordStatus(RGDY, TODAY);
    expect(s.status).toBe('source_old_status_unconfirmed');
    expect(s.statusKnownOn).toBe('2024-03-16');
    expect(s.ageInDays).toBeGreaterThan(900);
    expect(s.showAsRunning).toBe(false);
    expect(s.showAsOpen).toBe(false);
  });
  it('the e-voucher is announced_not_operational on 2026-12-07 and announced_old_no_order_found after a year', () => {
    expect(recordStatus(EV, TODAY).status).toBe('announced_not_operational');
    const later = clone(EV);
    for (const x of Object.values(later.facts)) x.lastVerifiedOn = '2027-02-01';
    expect(recordStatus(later, at('2027-02-10')).status).toBe('announced_not_operational');
    for (const x of Object.values(later.facts)) x.lastVerifiedOn = '2027-02-16';
    expect(recordStatus(later, at('2027-02-17')).status).toBe('announced_old_no_order_found');
  });
  it('a recent RGDY entry would still not be running or open', () => {
    const r = clone(RGDY);
    r.statusKnownOn = '2026-06-01';
    const s = recordStatus(r, TODAY);
    expect(s.status).toBe('listed_within_a_year');
    expect(s.showAsRunning).toBe(false);
  });
  it('is stale when facts are old, unverified for a future status date, undated without a status date', () => {
    expect(recordStatus(RGDY, at('2027-03-15')).status).toBe('stale');
    const r = clone(RGDY);
    r.statusKnownOn = '2027-01-01';
    expect(recordStatus(r, TODAY).status).toBe('unverified');
    r.statusKnownOn = null;
    expect(recordStatus(r, TODAY).status).toBe('source_undated_status_unconfirmed');
  });
  it('windows are not_announced for both and stay closed to "open" when approved without a notice', () => {
    for (const r of RAJASTHAN_LAPTOP_RECORDS) expect(windowStatus(r, TODAY).status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
    expect(windowStatus({ ...clone(EV), reviewStatus: 'approved' }, TODAY).showAsOpen).toBe(false);
  });
  // TEST DATA ONLY: invented dates and notice to exercise the window rules.
  it('opens only with dates, a notice link, an approved review and fresh verification', () => {
    const dated = (review) => ({
      ...clone(EV), reviewStatus: review, lastVerifiedOn: '2026-11-20',
      application: { ...EV.application, opensOn: '2026-12-01', closesOn: '2026-12-20', noticeUrl: 'https://education.rajasthan.gov.in/test-notice', noticeDate: '2026-11-30' },
    });
    expect(windowStatus(dated('approved'), TODAY).status).toBe('open');
    expect(windowStatus(dated('pending_review'), TODAY).status).toBe('unverified');
  });
});

describe('summary', () => {
  it('says no open application is shown and that neither benefit can be applied for now', () => {
    const s = statusSummary(RAJASTHAN_LAPTOP_RECORDS, TODAY);
    expect(s.canApplyNow).toBe(false);
    expect(s.headline).toMatch(/No official source read shows an open application/);
    expect(s.rgdy.status).toBe('source_old_status_unconfirmed');
    expect(s.evoucher.status).toBe('announced_not_operational');
    expect(s.asOf).toBe('2026-12-07');
  });
});

describe('comparison', () => {
  it('shows class coverage, cut-offs and form of benefit for each', () => {
    const [a, b] = compareBenefits(RAJASTHAN_LAPTOP_RECORDS, TODAY);
    expect(a.classes).toMatch(/Class 8 only/);
    expect(a.cutoff.status).toBe('stated');
    expect(a.cutoff.text).toMatch(/6,000/);
    expect(a.cutoff.text).toMatch(/70 per cent/);
    expect(a.form).toMatch(/laptop given/);
    expect(b.classes).toMatch(/Classes 8, 10 and 12/);
    expect(b.cutoff.status).toBe('not_stated');
    expect(b.form).toMatch(/e-voucher up to Rs 20,000/);
  });
  it('shows unverified when facts are stale', () => {
    const [a, b] = compareBenefits(RAJASTHAN_LAPTOP_RECORDS, at('2027-03-15'));
    expect(a.classes).toBe('unverified');
    expect(a.cutoff.status).toBe('unverified');
    expect(b.classes).toBe('unverified');
  });
});

describe('route', () => {
  it('RGDY has no application, no documents and no apply link; the e-voucher has no published route', () => {
    const r = routeGuide(RAJASTHAN_LAPTOP_RECORDS, TODAY);
    expect(r.rgdy.routeKind).toBe('no_application_office_records');
    expect(r.rgdy.applyUrl).toBeNull();
    expect(r.rgdy.steps).toHaveLength(3);
    expect(r.rgdy.documents).toMatch(/nil/);
    expect(r.evoucher.routeKind).toBe('not_announced');
    expect(r.evoucher.applyUrl).toBeNull();
    expect(r.evoucher.steps).toHaveLength(2);
    expect(r.offlineAssistance).toMatch(/school/);
  });
  it('never tells the student to pay, upload or register online, and drops steps without a fact', () => {
    const r = routeGuide(RAJASTHAN_LAPTOP_RECORDS, TODAY);
    const text = [...r.rgdy.steps, ...r.evoucher.steps].map((s) => s.text).join(' ');
    expect(text).not.toMatch(/upload|register online/i);
    expect(text).toMatch(/Do not pay/);
    const rs = clone(RAJASTHAN_LAPTOP_RECORDS);
    delete rs[0].facts.whereToAsk;
    expect(routeGuide(rs, TODAY).rgdy.steps).toHaveLength(2);
    expect(routeGuide(RAJASTHAN_LAPTOP_RECORDS, at('2027-03-15')).rgdy.steps).toHaveLength(0);
  });
});

describe('claims', () => {
  it('answers each fixed claim from the official facts', () => {
    expect(CLAIM_IDS).toHaveLength(5);
    expect(checkClaim(RAJASTHAN_LAPTOP_RECORDS, 'class-10-12-laptop-75-percent', TODAY).officialAnswer).toMatch(/class 8 only/);
    expect(checkClaim(RAJASTHAN_LAPTOP_RECORDS, 'online-application-sso', TODAY).officialAnswer).toMatch(/no online application is described/);
    expect(checkClaim(RAJASTHAN_LAPTOP_RECORDS, 'laptop-distribution-2026', TODAY).officialAnswer).toMatch(/not confirmed/);
    expect(checkClaim(RAJASTHAN_LAPTOP_RECORDS, 'evoucher-20000', TODAY).officialAnswer).toMatch(/not shown as running/);
    const all = checkClaim(RAJASTHAN_LAPTOP_RECORDS, 'free-laptop-for-all-students', TODAY);
    expect(all.backing).toBe('none');
    expect(all.officialAnswer).toMatch(/viral-free-laptop-claims/);
    expect(all.sourceStatus).toBe('claims_come_from_non_official_sites');
  });
  it('says the backing fact could not be verified when stale', () => {
    const c = checkClaim(RAJASTHAN_LAPTOP_RECORDS, 'evoucher-20000', at('2027-03-15'));
    expect(c.backing).toBe('unverified');
    expect(c.officialAnswer).toMatch(/could not be verified/);
  });
  it('rejects free text', () => {
    expect(() => checkClaim(RAJASTHAN_LAPTOP_RECORDS, 'my aadhaar is 1234', TODAY)).toThrow(/claimId must be/);
  });
  it('reads the scam warning from the #2439 directory', () => {
    const n = fakeClaimNotice(TODAY);
    expect(n.available).toBe(true);
    expect(n.id).toBe('viral-free-laptop-claims');
  });
});

describe('whole guide', () => {
  it('shows nothing open, running or reviewed; carries warnings, gaps, unverified claims and links', () => {
    const g = buildGuide(RAJASTHAN_LAPTOP_RECORDS, TODAY);
    expect(g.records.every((r) => !r.window.showAsOpen && !r.status.showAsRunning && !r.reviewed)).toBe(true);
    expect(g.safetyWarnings).toBe(SAFETY_WARNINGS);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/never collects Aadhaar numbers, OTPs, bank details or document scans/);
    expect(g.gaps).toBe(COVERAGE_GAPS);
    expect(g.unverifiedClaims).toBe(UNVERIFIED_CLAIMS);
    expect(g.claims).toHaveLength(5);
  });
  it('prints lines with the headline and never says a window is open', () => {
    const text = printableGuide(RAJASTHAN_LAPTOP_RECORDS, TODAY).join('\n');
    expect(text).toMatch(/No official source read shows an open application/);
    expect(text).toMatch(/Application window: not_announced/);
    expect(text).not.toMatch(/window: open/i);
  });
  it('contains no Aadhaar-like 12-digit number (the official PIB hotline from the #2439 notice is excluded)', () => {
    const text = JSON.stringify(buildGuide(RAJASTHAN_LAPTOP_RECORDS, TODAY)).replace(/\+918799711259/g, '');
    expect(text).not.toMatch(/\b\d{12}\b/);
  });
});
