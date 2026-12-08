import { describe, it, expect } from 'vitest';
import {
  checkSourceUrl,
  diffRecords,
  evaluateApplicationWindow,
  evaluateFact,
  evaluateRecord,
  findIntegrityProblems,
  istDay,
  landDocumentGuidance,
  listRecords,
  parseDay,
  printableGuide,
} from './issue2459PmayLandTitleService.js';
import { LAND_TITLE_RECORDS, SAFETY_NOTES } from '../data/issue2459PmayLandTitleData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2026-12-08');

// TEST DATA ONLY: placeholder host and years; not a real scheme, date or clause.
const base = () => ({
  id: 'test-record',
  name: 'TEST DATA record',
  pathway: 'blc',
  status: 'current_scheme_document',
  implementingBody: 'TEST DATA body',
  schemeYears: '2099',
  sourceUrl: 'https://example.gov.in/test',
  publishedOn: '2099-01-01',
  lastVerifiedOn: '2099-03-01',
  reviewStatus: 'approved',
  version: 1,
  application: { status: 'open', opensOn: '2099-03-01', closesOn: '2099-03-31', noticeUrl: 'https://example.gov.in/notice', noticeDate: '2099-02-20', note: '' },
  facts: {
    land: { value: 'Test data.', sourceUrl: 'https://example.gov.in/test', publishedOn: '2099-01-01', publishedBasis: 'test', locator: 'Clause 1', quote: 'test quote', lastVerifiedOn: '2099-03-01' },
  },
  gaps: [],
  history: [{ version: 1, at: '2099-03-01', summary: 'test' }],
});
const T = at('2099-03-10');

describe('dates and sources', () => {
  it('parses strict days and India calendar day', () => {
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay(null)).toBeNull();
    expect(istDay(new Date('2099-03-09T19:00:00Z'))).toBe('2099-03-10');
    expect(() => istDay('nope')).toThrow(TypeError);
  });
  it('accepts official hosts and rejects lookalikes', () => {
    expect(checkSourceUrl('https://pmaymis.gov.in/x').ok).toBe(true);
    expect(checkSourceUrl('https://pgportal.gov.in/').ok).toBe(true);
    expect(checkSourceUrl('https://fakegov.in/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('https://gov.in.evil.com/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('http://example.gov.in').reason).toBe('source_not_https_or_invalid');
    expect(checkSourceUrl('https://bit.ly/abc').reason).toBe('shortened_or_ip_link');
    expect(checkSourceUrl('').reason).toBe('missing_source');
  });
});

describe('fact evaluation', () => {
  it('shows a sourced, located, quoted, fresh fact', () => {
    expect(evaluateFact(base().facts.land, T)).toMatchObject({ shown: true, state: 'verified' });
  });
  it('withholds facts without locator, quote or with an over-long quote', () => {
    expect(evaluateFact({ ...base().facts.land, locator: '' }, T).notes).toEqual(['missing_locator']);
    expect(evaluateFact({ ...base().facts.land, quote: '' }, T).notes).toEqual(['missing_quote']);
    expect(evaluateFact({ ...base().facts.land, quote: 'x'.repeat(126) }, T).notes).toEqual(['quote_too_long']);
  });
  it('withholds stale, future-dated and non-official facts', () => {
    expect(evaluateFact(base().facts.land, at('2099-09-01')).state).toBe('stale');
    expect(evaluateFact({ ...base().facts.land, lastVerifiedOn: '2099-12-31' }, T).notes).toEqual(['verified_in_future']);
    expect(evaluateFact({ ...base().facts.land, sourceUrl: 'https://example.com/x' }, T).state).toBe('unverified');
    expect(evaluateFact(null, T).state).toBe('missing');
  });
  it('treats a null publication date as not printed, not as an error', () => {
    const r = evaluateFact({ ...base().facts.land, publishedOn: null }, T);
    expect(r.shown).toBe(true);
    expect(r.notes).toContain('publication_date_not_printed');
  });
});

describe('application window', () => {
  it('is open only inside a verified, reviewed, dated window', () => {
    expect(evaluateApplicationWindow(base(), T).status).toBe('open');
    expect(evaluateApplicationWindow(base(), at('2099-03-31', '23:59:59')).status).toBe('open');
    expect(evaluateApplicationWindow(base(), at('2099-04-01', '00:00:01')).status).toBe('closed');
    expect(evaluateApplicationWindow({ ...base(), lastVerifiedOn: '2099-02-25' }, at('2099-02-28')).status).toBe('upcoming');
  });
  it('is never open when unreviewed, stale, without notice, or without dates', () => {
    expect(evaluateApplicationWindow({ ...base(), reviewStatus: 'pending_review' }, T).status).toBe('unverified');
    expect(evaluateApplicationWindow(base(), at('2099-03-31', '10:00:00'), { maxVerificationAgeDays: 5 }).status).toBe('stale');
    const noNotice = base();
    noNotice.application.noticeUrl = null;
    expect(evaluateApplicationWindow(noNotice, T).status).toBe('unverified');
    const noDates = base();
    noDates.application.opensOn = null;
    noDates.application.closesOn = null;
    expect(evaluateApplicationWindow(noDates, T).status).toBe('not_announced');
  });
  it('never shows legacy or non-application records as open, even with open dates', () => {
    expect(evaluateApplicationWindow({ ...base(), status: 'legacy_document' }, T).status).toBe('legacy');
    const na = base();
    na.application.status = 'not_applicable';
    expect(evaluateApplicationWindow(na, T).status).toBe('not_applicable');
  });
  it('flags invalid data', () => {
    const bad = base();
    bad.application.closesOn = '2099-02-01';
    expect(evaluateApplicationWindow(bad, T).status).toBe('invalid');
    expect(evaluateApplicationWindow({ ...base(), sourceUrl: 'https://example.com/x' }, T).status).toBe('invalid');
  });
});

describe('researched records', () => {
  const byId = (id) => LAND_TITLE_RECORDS.find((r) => r.id === id);

  it('has seven records, unique ids, and clean integrity on the verification day', () => {
    expect(LAND_TITLE_RECORDS).toHaveLength(7);
    expect(findIntegrityProblems(LAND_TITLE_RECORDS, NOW)).toEqual([]);
  });
  it('every fact carries source, locator, short quote and a 2026-12-07 verification', () => {
    for (const r of LAND_TITLE_RECORDS) {
      for (const [name, f] of Object.entries(r.facts)) {
        expect(f.sourceUrl, `${r.id}.${name}`).toMatch(/^https:\/\/(pmaymis|pmay-urban)\.gov\.in\//);
        expect(f.locator.length, `${r.id}.${name}`).toBeGreaterThan(5);
        expect(f.quote.length, `${r.id}.${name}`).toBeLessThanOrEqual(125);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.publishedOn === null ? f.publishedBasis : 'x').toBeTruthy();
      }
    }
  });
  it('no researched record is shown as open: all are pending review with no dated window', () => {
    for (const r of LAND_TITLE_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(evaluateApplicationWindow(r, NOW).showAsOpen).toBe(false);
    }
  });
  it('the 2021 legacy edition is flagged legacy and never current', () => {
    const g = listRecords(LAND_TITLE_RECORDS, NOW);
    expect(g.legacy.map((v) => v.id)).toEqual(['pmay-u-2021-blc-legacy']);
    expect(g.current.map((v) => v.id)).not.toContain('pmay-u-2021-blc-legacy');
    expect(g.open).toEqual([]);
  });
  it('BLC record states the land requirement, the landless patta option and unanswered topics', () => {
    const v = evaluateRecord(byId('pmay-u2-blc-land-title'), NOW);
    const fields = v.facts.map((f) => f.field);
    expect(fields).toEqual(expect.arrayContaining(['landRequirement', 'landlessPatta', 'titlesForSanction', 'clearLandTitleBeforeSanction']));
    expect(v.withheld).toEqual([]);
    const topics = v.gaps.map((g) => g.topic).join('|');
    expect(topics).toMatch(/co-owned/);
    expect(topics).toMatch(/inherited/);
    expect(topics).toMatch(/lease/);
    expect(v.gaps.every((g) => g.status === 'unverified')).toBe(true);
  });
  it('AHP and ISS records do not claim a household land document is required', () => {
    expect(byId('pmay-u2-ahp-private-land-title').facts.householdRole.value).toMatch(/no land ownership document of the household/);
    expect(byId('pmay-u2-iss-land').facts.loanPurpose.value).toMatch(/not a condition/);
  });
  it('facts go stale after 90 days instead of staying current', () => {
    const later = at('2027-03-10');
    const v = evaluateRecord(byId('pmay-u2-blc-land-title'), later);
    expect(v.facts).toEqual([]);
    expect(v.withheld.every((w) => w.state === 'stale')).toBe(true);
    expect(evaluateApplicationWindow(byId('pmay-u2-blc-land-title'), later).showAsOpen).toBe(false);
  });
});

describe('indicative guidance', () => {
  it('points inherited and co-owned land to the ULB rather than deciding', () => {
    const g = landDocumentGuidance(LAND_TITLE_RECORDS, { pathway: 'blc', landSituation: 'inherited_land' }, NOW);
    expect(g.decision).toBe('none');
    expect(g.askUlb.map((a) => a.topic).join('|')).toMatch(/inherited/);
    const c = landDocumentGuidance(LAND_TITLE_RECORDS, { pathway: 'blc', landSituation: 'co_owned_land' }, NOW);
    expect(c.askUlb.map((a) => a.topic).join('|')).toMatch(/co-owned/);
    expect(g.disclaimer).toMatch(/not an eligibility or acceptance decision/);
  });
  it('explains the landless route without promising it', () => {
    const g = landDocumentGuidance(LAND_TITLE_RECORDS, { pathway: 'blc', landSituation: 'landless' }, NOW);
    expect(g.landlessNote).toMatch(/unverified/);
  });
  it('excludes legacy records from guidance', () => {
    const g = landDocumentGuidance(LAND_TITLE_RECORDS, { pathway: 'blc', landSituation: 'own_land' }, NOW);
    expect(g.records.map((r) => r.id)).not.toContain('pmay-u-2021-blc-legacy');
  });
  it('rejects extra answers, bad values and identifier-like input', () => {
    expect(() => landDocumentGuidance(LAND_TITLE_RECORDS, { pathway: 'blc', landSituation: 'own_land', aadhaar: '1234' }, NOW)).toThrow(/not accepted/);
    expect(() => landDocumentGuidance(LAND_TITLE_RECORDS, { pathway: 'x', landSituation: 'own_land' }, NOW)).toThrow(/pathway/);
    expect(() => landDocumentGuidance(LAND_TITLE_RECORDS, { pathway: 'blc', landSituation: '123456789012' }, NOW)).toThrow(/landSituation/);
    expect(() => landDocumentGuidance(LAND_TITLE_RECORDS, {}, NOW)).toThrow();
  });
});

describe('change detection and printable guide', () => {
  it('lists changes and requires a higher version', () => {
    const a = base();
    const b = { ...base(), version: 2, schemeYears: '2100', facts: { land: { ...base().facts.land, value: 'Changed.' } } };
    const d = diffRecords(a, b);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes.map((c) => c.field)).toEqual(['schemeYears', 'facts.land']);
    expect(() => diffRecords(a, { ...a })).toThrow(/higher version/);
    expect(() => diffRecords(a, { ...b, id: 'other' })).toThrow(/same id/);
  });
  it('prints provenance, gaps and safety lines, and never says open', () => {
    const lines = printableGuide(LAND_TITLE_RECORDS, NOW, SAFETY_NOTES);
    const text = lines.join('\n');
    expect(text).toMatch(/Safety: Civic Help Setu never asks for Aadhaar/);
    expect(text).toMatch(/LEGACY document, not current/);
    expect(text).toMatch(/UNVERIFIED - co-owned/);
    expect(text).toMatch(/Clause 5\.1\.1, PDF page 20/);
    expect(text).not.toMatch(/application window: open/);
  });
});
