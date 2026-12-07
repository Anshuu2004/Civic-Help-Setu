import { describe, it, expect } from 'vitest';
import {
  MAX_QUOTE_WORDS, WINDOW_STATUS, evaluateFact, evaluateRecordFacts, cycleStatus, eligibilityConditions, applicationJourney,
  documentComparison, changedRules, buildGuide, printableGuide,
} from './issue2449GoaScStLaptopService.js';
import {
  GOA_LAPTOP_RECORDS, CRITERIA, FETCH_EVIDENCE, OFFICIAL_LINKS, SAFETY_WARNINGS, COVERAGE_GAPS,
} from '../data/issue2449GoaScStLaptopData.js';
import { SCHEME_RECORDS as CHECKLIST_RECORDS } from '../data/issue2466DocumentChecklistData.js';
import { ASSET_BENEFIT_RECORDS } from '../data/issue2439AssetBenefitData.js';

const at = (day) => new Date(`${day}T12:00:00+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => GOA_LAPTOP_RECORDS.find((r) => r.id === id);
const CYCLE = byId('goa-sc-st-laptop-cycle-2025-26');
const clone = (o) => JSON.parse(JSON.stringify(o));

describe('researched records', () => {
  it('has three records and 25 sourced facts, all pending review', () => {
    expect(GOA_LAPTOP_RECORDS).toHaveLength(3);
    expect(GOA_LAPTOP_RECORDS.map((r) => r.kind)).toEqual(['scheme_rules', 'annual_cycle', 'portal_listing']);
    let n = 0;
    for (const r of GOA_LAPTOP_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      n += Object.keys(r.facts).length;
    }
    expect(n).toBe(25);
  });
  it('every fact is shown on the verification day with a quote of at most 25 words, locator, basis and date or date basis', () => {
    for (const r of GOA_LAPTOP_RECORDS) {
      for (const [field, f] of Object.entries(r.facts)) {
        expect(evaluateFact(f, TODAY).shown, `${r.id}.${field}`).toBe(true);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(MAX_QUOTE_WORDS);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
        expect(['machine_checked_text', 'visual_read_scanned_pdf']).toContain(f.quoteBasis);
        expect(f.locator.length).toBeGreaterThan(5);
      }
    }
  });
  it('uses only official Goa government hosts', () => {
    for (const r of GOA_LAPTOP_RECORDS) {
      for (const f of Object.values(r.facts)) expect(new URL(f.sourceUrl).hostname).toMatch(/\.goa\.gov\.in$/);
    }
  });
  it('lists the scanned notification as visual-read and every other source as machine-checked', () => {
    const rules = byId('goa-sc-st-laptop-notification-2022');
    for (const f of Object.values(rules.facts)) expect(f.quoteBasis).toBe('visual_read_scanned_pdf');
    for (const r of GOA_LAPTOP_RECORDS.filter((x) => x.kind !== 'scheme_rules')) {
      for (const f of Object.values(r.facts)) expect(f.quoteBasis).toBe('machine_checked_text');
    }
  });
  it('records fetch evidence with a 64-hex hash for each source', () => {
    expect(FETCH_EVIDENCE).toHaveLength(5);
    for (const e of FETCH_EVIDENCE) expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('official links are labelled by purpose and https', () => {
    for (const l of OFFICIAL_LINKS) {
      expect(l.url.startsWith('https://')).toBe(true);
      expect(l.purpose.length).toBeGreaterThan(10);
    }
  });
  it('does not state a laptop price, specification or per-student amount', () => {
    const text = JSON.stringify(GOA_LAPTOP_RECORDS.map((r) => Object.values(r.facts).map((f) => f.value)));
    expect(text).toMatch(/states no laptop price/);
    expect(COVERAGE_GAPS.some((g) => /specification and price/.test(g))).toBe(true);
  });
  it('builds on, and does not duplicate, the #2466 Goa record and the #2439 scam record', () => {
    expect(CHECKLIST_RECORDS.some((r) => r.id === 'goa-sc-st-class-x-laptop-2025-26')).toBe(true);
    expect(GOA_LAPTOP_RECORDS.some((r) => r.id === 'goa-sc-st-class-x-laptop-2025-26')).toBe(false);
    expect(ASSET_BENEFIT_RECORDS.some((r) => r.id === 'viral-free-laptop-claims')).toBe(true);
  });
});

describe('fact evaluation rules', () => {
  const f = () => clone(CYCLE.facts.dates);
  it('withholds a fact with a non-official host, a missing locator, a long quote or no quote basis', () => {
    expect(evaluateFact({ ...f(), sourceUrl: 'https://example.com/x' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), locator: '' }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), quote: Array(26).fill('word').join(' ') }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), quoteBasis: undefined }, TODAY).shown).toBe(false);
    expect(evaluateFact({ ...f(), sourceUrl: 'http://infotech.goa.gov.in/x' }, TODAY).shown).toBe(false);
  });
  it('requires a date basis when no publication date is printed', () => {
    expect(evaluateFact({ ...f(), dateBasis: null }, TODAY).shown).toBe(false);
  });
  it('withholds every fact once verification is older than 90 days and marks them stale', () => {
    const { facts, withheld } = evaluateRecordFacts(CYCLE, at('2027-03-15'));
    expect(Object.keys(facts)).toHaveLength(0);
    expect(withheld.every((w) => w.state === 'stale')).toBe(true);
  });
  it('withholds a fact verified in the future', () => {
    expect(evaluateFact({ ...f(), lastVerifiedOn: '2026-12-31' }, TODAY).shown).toBe(false);
  });
});

describe('cycle status', () => {
  it('is not_announced for the 2025-26 cycle and never open, even if the record were approved', () => {
    const c = cycleStatus(CYCLE, TODAY);
    expect(c.status).toBe(WINDOW_STATUS.NOT_ANNOUNCED);
    expect(c.showAsOpen).toBe(false);
    expect(c.academicYear).toBe('2025-26');
    expect(c.applyUrl).toBeNull();
    const approved = { ...clone(CYCLE), reviewStatus: 'approved' };
    expect(cycleStatus(approved, TODAY).showAsOpen).toBe(false);
  });
  it('is not a cycle for the rules and portal records', () => {
    expect(cycleStatus(byId('goa-sc-st-laptop-notification-2022'), TODAY).status).toBe('not_a_cycle');
    expect(cycleStatus(byId('goa-cm-scholarship-portal-listing-laptop'), TODAY).showAsOpen).toBe(false);
  });
  // TEST DATA ONLY: invented dates and notice to exercise the window rules; not a real notice.
  const dated = (over = {}, review = 'approved') => ({
    ...clone(CYCLE),
    reviewStatus: review,
    lastVerifiedOn: '2026-11-20',
    application: { ...CYCLE.application, opensOn: '2026-12-01', closesOn: '2026-12-20', noticeUrl: 'https://infotech.goa.gov.in/test-notice', noticeDate: '2026-11-30', applyUrl: 'https://infotech.goa.gov.in/test-apply' },
    ...over,
  });
  it('is open only with dates, an official notice link, an approved review and fresh verification', () => {
    const c = cycleStatus(dated(), TODAY);
    expect(c.status).toBe('open');
    expect(c.applyUrl).toBe('https://infotech.goa.gov.in/test-apply');
  });
  it('is unverified when the review is pending or the notice link is missing', () => {
    expect(cycleStatus(dated({}, 'pending_review'), TODAY).status).toBe('unverified');
    const noNotice = dated();
    noNotice.application.noticeUrl = null;
    expect(cycleStatus(noNotice, TODAY).status).toBe('unverified');
  });
  it('is closed after the closing day and upcoming before the opening day', () => {
    expect(cycleStatus(dated(), at('2026-12-21')).status).toBe('closed');
    expect(cycleStatus(dated(), at('2026-11-30')).status).toBe('upcoming');
    expect(cycleStatus(dated(), at('2026-11-30')).showAsOpen).toBe(false);
  });
  it('is stale when an approved window was verified more than 90 days ago', () => {
    const d = dated();
    d.lastVerifiedOn = '2026-08-01';
    d.application.closesOn = '2027-01-31';
    expect(cycleStatus(d, TODAY).status).toBe('stale');
  });
  it('is invalid for a non-official source host', () => {
    expect(cycleStatus(dated({ sourceUrl: 'https://example.com/x' }), TODAY).status).toBe('invalid');
  });
});

describe('eligibility conditions', () => {
  it('separates mandatory thresholds, the ranking rule and the local rule', () => {
    const e = eligibilityConditions(GOA_LAPTOP_RECORDS, TODAY);
    expect(e.mandatory.map((c) => c.id)).toEqual(['community', 'birth', 'first-attempt', 'marks']);
    expect(e.ranking.map((c) => c.id)).toEqual(['top-five']);
    expect(e.local_rule.map((c) => c.id)).toEqual(['taluka']);
    expect(e.withheld).toHaveLength(0);
  });
  it('states that no income limit or priority category is in the sources and that it is not a decision', () => {
    const e = eligibilityConditions(GOA_LAPTOP_RECORDS, TODAY);
    expect(e.incomeLimit).toBe('not_stated_in_sources_read');
    expect(e.priorityCategories).toBe('not_stated_in_sources_read');
    expect(e.notADecision).toMatch(/not an eligibility decision/);
  });
  it('drops a condition whose backing fact is stale', () => {
    const e = eligibilityConditions(GOA_LAPTOP_RECORDS, at('2027-03-15'));
    expect(e.mandatory).toHaveLength(0);
    expect(e.withheld).toHaveLength(CRITERIA.length);
  });
  it('every criterion points at a fact that exists', () => {
    for (const c of CRITERIA) expect(byId(c.recordId).facts[c.factField]).toBeTruthy();
  });
});

describe('application journey', () => {
  it('has 8 steps with a source each, an offline note and no apply link', () => {
    const j = applicationJourney(CYCLE, TODAY);
    expect(j.steps).toHaveLength(8);
    for (const s of j.steps) expect(s.source).toMatch(/goa\.gov\.in/);
    expect(j.applyUrl).toBeNull();
    expect(j.offlineOrCsc).toMatch(/Neither a school route nor a CSC route/);
    expect(j.cycle.showAsOpen).toBe(false);
  });
  it('lists the steps no source describes instead of inventing them', () => {
    const j = applicationJourney(CYCLE, TODAY);
    expect(j.notDescribed).toEqual(expect.arrayContaining(['status tracking', 'grievance or appeal route', 'the application form link']));
  });
  it('omits a step whose fact is removed', () => {
    const r = clone(CYCLE);
    delete r.facts.guardianIdMatch;
    const j = applicationJourney(r, TODAY);
    expect(j.steps.map((s) => s.field)).not.toContain('guardianIdMatch');
    expect(j.steps).toHaveLength(7);
  });
  it('has no steps once every fact is stale', () => {
    expect(applicationJourney(CYCLE, at('2027-03-15')).steps).toHaveLength(0);
  });
});

describe('document comparison', () => {
  it('flags the passport photograph (ITG only) and the Apaar card (portal only) as differing', () => {
    const c = documentComparison(GOA_LAPTOP_RECORDS, TODAY);
    expect(c.sourcesCompared).toEqual(['ITG page', 'CM Scholarship portal']);
    const differs = c.documents.filter((d) => d.differs).map((d) => d.id).sort();
    expect(differs).toEqual(['apaar-card', 'passport-photo']);
    expect(c.documents.find((d) => d.id === 'caste-certificate').listedBy).toHaveLength(2);
    expect(c.advice).toMatch(/Ask the ITG helpdesk/);
    expect(c.collectedHere).toMatch(/does not collect/);
  });
  it('does not call a document different when only one source is verified', () => {
    const rs = GOA_LAPTOP_RECORDS.filter((r) => r.kind !== 'portal_listing');
    const c = documentComparison(rs, TODAY);
    expect(c.sourcesCompared).toEqual(['ITG page']);
    expect(c.anyDifference).toBe(false);
  });
  it('maps parent consent form and consent form to one row', () => {
    const c = documentComparison(GOA_LAPTOP_RECORDS, TODAY);
    expect(c.documents.filter((d) => d.id === 'consent-form')).toHaveLength(1);
    expect(c.documents.find((d) => d.id === 'consent-form').differs).toBe(false);
  });
});

describe('changed rules', () => {
  it('reports the born-in-Goa wording change between the 2022 notification and the current page', () => {
    const rows = changedRules(GOA_LAPTOP_RECORDS, TODAY);
    expect(rows).toHaveLength(1);
    expect(rows[0].summary).toMatch(/at least one parent born in Goa/);
  });
  it('reports nothing when either side is not verified', () => {
    expect(changedRules(GOA_LAPTOP_RECORDS, at('2027-03-15'))).toHaveLength(0);
    const rs = GOA_LAPTOP_RECORDS.filter((r) => r.kind !== 'scheme_rules');
    expect(changedRules(rs, TODAY)).toHaveLength(0);
  });
});

describe('whole guide', () => {
  it('shows nothing as open and carries the fraud warning, gaps and links', () => {
    const g = buildGuide(GOA_LAPTOP_RECORDS, TODAY);
    expect(g.records.every((r) => !r.cycle.showAsOpen)).toBe(true);
    expect(g.records.every((r) => r.reviewed === false)).toBe(true);
    expect(g.safetyWarnings).toBe(SAFETY_WARNINGS);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/never collects Aadhaar numbers, OTPs, bank credentials, application fees/);
    expect(g.gaps.length).toBeGreaterThan(3);
    expect(g.asOf).toBe('2026-12-07');
  });
  it('prints plain-text lines with source, publication basis and verification date for each fact', () => {
    const lines = printableGuide(GOA_LAPTOP_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    expect(lines.some((l) => /published not printed/.test(l) && /verified 2026-12-07/.test(l))).toBe(true);
    expect(lines.join('\n')).not.toMatch(/is open/i);
  });
  it('contains no Aadhaar-like 12-digit number or bank detail in any value', () => {
    const all = JSON.stringify(buildGuide(GOA_LAPTOP_RECORDS, TODAY));
    expect(all).not.toMatch(/\b\d{12}\b/);
  });
});
