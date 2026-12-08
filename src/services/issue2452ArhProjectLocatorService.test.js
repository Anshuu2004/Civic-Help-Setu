import { describe, it, expect } from 'vitest';
import {
  evaluateFact, evaluateRecord, listProjects, placeIndex, lookup, reconcileTotals, model2Summary, rentPath, chandigarhRentPath,
  boundaryCheck, tenantGroups, buildGuide, printableGuide, SAFETY_WARNINGS, STATUS_CATEGORIES, LOCATOR_EXTRA_HOSTS,
} from './issue2452ArhProjectLocatorService.js';
import { ARH_RECORDS, LAST_VERIFIED, NOT_ARH } from '../data/issue2452ArhProjectLocatorData.js';

const NOW = new Date('2026-12-07T10:00:00+05:30');
const STALE_NOW = new Date('2027-06-01T10:00:00+05:30');
const rec = (id) => ARH_RECORDS.find((r) => r.id === id);
const clone = (x) => JSON.parse(JSON.stringify(x));

describe('records', () => {
  it('are pending_review, https, verified on the stated date, with no window and no availability', () => {
    for (const r of ARH_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.lastVerifiedOn).toBe(LAST_VERIFIED);
      expect(r.sourceUrl.startsWith('https://')).toBe(true);
      expect(r.application.opensOn).toBeNull();
      expect(r.application.applyUrl).toBeNull();
      expect(r.vacancies).toBe('not_published');
      expect(Object.keys(STATUS_CATEGORIES)).toContain(r.statusCategory);
    }
  });

  it('every fact has a locator, a quote of at most 25 words, a machine-checked basis and a date or a date basis', () => {
    let n = 0;
    for (const r of ARH_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(f.locator).toBeTruthy();
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.quoteBasis).toBe('machine_checked_text');
        expect(f.publishedOn !== null || Boolean(f.dateBasis)).toBe(true);
      }
    }
    expect(n).toBe(32);
  });

  it('each unit count appears in the quote of its fact', () => {
    const digits = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    for (const id of ['arh-surat', 'arh-ahmedabad', 'arh-rajkot', 'arh-chittorgarh', 'arh-jammu', 'arh-dehradun', 'arh-lalkuan']) {
      const r = rec(id);
      expect(r.facts.converted.quote.includes(digits(r.units.converted))).toBe(true);
    }
  });

  it('never calls a sanctioned-only project built or occupied', () => {
    for (const r of ARH_RECORDS.filter((x) => x.statusCategory === 'model2_sanctioned_only')) {
      expect(r.facts.entity.value).toMatch(/No source read says it was built or occupied/);
    }
  });

  it('lists no PMAY-U 2.0 vertical project', () => {
    expect(rec('arh-pmay-u2-vertical').statusCategory).toBe('none_verified');
    expect(rec('arh-pmay-u2-vertical').units).toEqual({});
  });
});

describe('evaluateFact', () => {
  const fact = rec('arh-chandigarh-maloya').facts.rent;
  it('shows a verified fact', () => expect(evaluateFact(fact, NOW).shown).toBe(true));
  it('withholds a stale fact', () => expect(evaluateFact(fact, STALE_NOW).state).toBe('stale'));
  it('withholds a fact verified in the future', () => expect(evaluateFact(fact, new Date('2026-12-06T10:00:00+05:30')).shown).toBe(false));
  it('withholds a missing quote, a long quote, an unchecked basis and an unofficial source', () => {
    expect(evaluateFact({ ...fact, quote: '' }, NOW).shown).toBe(false);
    expect(evaluateFact({ ...fact, quote: Array(26).fill('w').join(' ') }, NOW).notes).toContain('quote_over_25_words');
    expect(evaluateFact({ ...fact, quoteBasis: 'x' }, NOW).notes).toContain('quote_basis_missing');
    expect(evaluateFact({ ...fact, sourceUrl: 'https://example.com/a' }, NOW).shown).toBe(false);
  });
});

describe('extra official host', () => {
  it('accepts chbonline.in only through the recorded extra host, with a reason', () => {
    expect(LOCATOR_EXTRA_HOSTS['chbonline.in']).toMatch(/maintainer to confirm/);
    const f = rec('arh-chandigarh-maloya').facts.operator;
    expect(evaluateFact(f, NOW).shown).toBe(true);
    expect(evaluateFact(f, NOW, { extraHosts: [] }).notes).toContain('non_official_domain');
    expect(evaluateFact({ ...f, sourceUrl: 'https://chbonline.in.example.com/x.pdf' }, NOW).shown).toBe(false);
  });
});

describe('listProjects and lookup', () => {
  it('lists every record on the verification date', () => {
    const { projects, hidden } = listProjects(ARH_RECORDS, NOW);
    expect(projects).toHaveLength(ARH_RECORDS.length);
    expect(hidden).toHaveLength(0);
  });
  it('filters by state, city and status category, case-insensitively', () => {
    expect(listProjects(ARH_RECORDS, NOW, { state: 'gujarat' }).projects.map((p) => p.city).sort()).toEqual(['Ahmedabad', 'Rajkot', 'Surat']);
    expect(listProjects(ARH_RECORDS, NOW, { city: ' hosur ' }).projects).toHaveLength(1);
    expect(listProjects(ARH_RECORDS, NOW, { statusCategory: 'model2_sanctioned_only' }).projects).toHaveLength(4);
  });
  it('lists no project when facts are stale', () => {
    const r = listProjects(ARH_RECORDS, STALE_NOW);
    expect(r.projects).toHaveLength(0);
    expect(r.hidden).toHaveLength(ARH_RECORDS.length);
  });
  it('never shows an open window, an apply link or availability', () => {
    for (const p of listProjects(ARH_RECORDS, NOW).projects) {
      expect(p.showAsOpen).toBe(false);
      expect(p.applyUrl).toBeNull();
      expect(p.availability).toBe('not_published');
    }
  });
  it('looks up a listed city', () => {
    const l = lookup('Chandigarh', 'Chandigarh', ARH_RECORDS, NOW);
    expect(l.listed).toBe(true);
    expect(l.projects[0].facts.tenantGroup.value).toMatch(/pre-fab shelters/);
    expect(l.notAnOffer).toMatch(/not an offer/);
  });
  it('says a missing city is not listed without claiming none exists', () => {
    const l = lookup('Karnataka', 'Bengaluru', ARH_RECORDS, NOW);
    expect(l.listed).toBe(false);
    expect(l.text).toMatch(/not proof that none exists/);
    expect(l.routes.length).toBeGreaterThan(0);
  });
  it('indexes places and leaves out the vertical record', () => {
    const idx = placeIndex(ARH_RECORDS);
    expect(idx.Gujarat).toEqual(['Ahmedabad', 'Rajkot', 'Surat']);
    expect(idx['Tamil Nadu']).toEqual(['Chennai', 'Hosur', 'Sriperumbudur']);
    expect(Object.keys(idx)).not.toContain('All');
  });
});

describe('evaluateRecord', () => {
  it('splits shown and withheld facts', () => {
    const r = clone(rec('arh-chandigarh-maloya'));
    r.facts.rent.quote = '';
    const ev = evaluateRecord(r, NOW);
    expect(ev.withheld.map((w) => w.field)).toEqual(['rent']);
    expect(ev.verified).toBe(true);
  });
  it('is not verified with no shown fact', () => {
    const r = clone(rec('arh-surat'));
    r.facts = {};
    expect(evaluateRecord(r, NOW).verified).toBe(false);
  });
});

describe('reconcileTotals and model2Summary', () => {
  it('the Model-1 city counts add up to the Ministry total of 5,648', () => {
    const t = reconcileTotals(ARH_RECORDS, NOW);
    expect(t.model1.sum).toBe(5648);
    expect(t.model1.matches).toBe(true);
    expect(t.model1.cities).toHaveLength(8);
  });
  it('Gujarat adds up to 2,467', () => {
    const t = reconcileTotals(ARH_RECORDS, NOW);
    expect(t.gujarat.sum).toBe(2467);
    expect(t.gujarat.matches).toBe(true);
  });
  it('reports a mismatch when a record is withheld', () => {
    const recs = clone(ARH_RECORDS);
    recs.find((r) => r.id === 'arh-rajkot').facts = {};
    const t = reconcileTotals(recs, NOW);
    expect(t.model1.matches).toBe(false);
    expect(t.gujarat.sum).toBe(393 + 1376);
  });
  it('sums sanctioned Tamil Nadu units and keeps the completed pool unsplit', () => {
    const m = model2Summary(ARH_RECORDS, NOW);
    expect(m.sanctionedTamilNadu).toBe(18112 + 3969 + 11500 + 18720 + 1040 + 5045);
    expect(m.completedPoolTamilNadu).toBe(35425);
    expect(m.places.map((p) => p.city)).toContain('Nizampet');
    expect(m.note).toMatch(/not published/);
  });
  it('shows no completed pool when Tamil Nadu facts are stale', () => {
    expect(model2Summary(ARH_RECORDS, STALE_NOW).completedPoolTamilNadu).toBeNull();
  });
});

describe('rentPath', () => {
  it('applies 8 per cent after year 2 and again after year 4', () => {
    const r = rentPath(3000, ARH_RECORDS, NOW);
    expect(r.result).toBe('illustration');
    expect(r.steps.map((s) => s.monthlyRent)).toEqual([3000, 3240, 3499.2]);
    expect(r.notComputed).toMatch(/Years 5 to 25/);
    expect(r.notABill).toMatch(/Not a rent bill/);
  });
  it('never goes above the 20 per cent cap', () => {
    const r = rentPath(1000, ARH_RECORDS, NOW);
    expect(Math.max(...r.steps.map((s) => s.monthlyRent))).toBeLessThanOrEqual(1200);
  });
  it('rejects invalid input', () => {
    for (const v of [0, -5, NaN, '3000', null, 2_000_000]) expect(rentPath(v, ARH_RECORDS, NOW).result).toBe('invalid_input');
  });
  it('gives nothing when the rule fact is stale', () => {
    expect(rentPath(3000, ARH_RECORDS, STALE_NOW).result).toBe('rule_not_available');
  });
  it('builds the Chandigarh illustration only while its rent fact is shown', () => {
    const c = chandigarhRentPath(ARH_RECORDS, NOW);
    expect(c.result).toBe('illustration');
    expect(c.steps[0].monthlyRent).toBe(3000);
    expect(c.basis.value).toMatch(/Rs 3,000/);
    expect(chandigarhRentPath(ARH_RECORDS, STALE_NOW).result).toBe('rent_fact_not_available');
  });
});

describe('boundary and tenants', () => {
  it('keeps hostels, employer quarters, commercial booths and private PGs out of ARH', () => {
    for (const b of NOT_ARH) {
      const c = boundaryCheck(b.id);
      expect(c.found).toBe(true);
      expect(c.showAsArh).toBe(false);
    }
    expect(boundaryCheck('nope').found).toBe(false);
    expect(boundaryCheck('nope').choices).toHaveLength(NOT_ARH.length);
  });
  it('names the tenant groups and what is not published', () => {
    const t = tenantGroups(NOW);
    expect(t.groups.text).toMatch(/urban migrants\/poor/);
    expect(t.notPublished.join(' ')).toMatch(/tenant application form/);
  });
  it('withholds the tenant groups when stale', () => {
    expect(tenantGroups(STALE_NOW).groups).toBeNull();
  });
});

describe('guide', () => {
  it('builds a guide with warnings, totals and no open window', () => {
    const g = buildGuide(ARH_RECORDS, NOW);
    expect(g.projects).toHaveLength(ARH_RECORDS.length);
    expect(g.totals.model1.matches).toBe(true);
    expect(g.safetyWarnings).toBe(SAFETY_WARNINGS);
    expect(g.safetyWarnings.join(' ')).toMatch(/OTP/);
    expect(g.safetyWarnings.join(' ')).toMatch(/deposit/);
    expect(g.gaps.join(' ')).toMatch(/absence in this locator is not evidence/);
  });
  it('prints the not-an-offer line first and nothing as open', () => {
    const lines = printableGuide(ARH_RECORDS, NOW);
    expect(lines[0]).toMatch(/not an offer/);
    expect(lines.join('\n')).not.toMatch(/applications? (are )?open/i);
  });
  it('a stale guide lists no project', () => {
    const g = buildGuide(ARH_RECORDS, STALE_NOW);
    expect(g.projects).toHaveLength(0);
    expect(g.chandigarhRent.result).toBe('rent_fact_not_available');
  });
});
