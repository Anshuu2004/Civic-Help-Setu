import { describe, it, expect } from 'vitest';
import {
  evaluateFact, laptopEStatus, schemeBoundary, pastWindowNote, enquiryRoute, claimsToConfirm, buildGuide, printableGuide,
  SCHEME_BOUNDARIES, UNVERIFIED_CLAIMS, SAFETY_WARNINGS,
} from './issue2450GoaLaptopEService.js';
import { GOA_LAPTOP_E_RECORDS, LAST_VERIFIED } from '../data/issue2450GoaLaptopEData.js';

const NOW = new Date('2026-12-07T10:00:00+05:30');
const byId = (id) => GOA_LAPTOP_E_RECORDS.find((r) => r.id === id);
const clone = (x) => JSON.parse(JSON.stringify(x));

describe('records', () => {
  it('are all pending_review, https official-domain and carry a verification date', () => {
    for (const r of GOA_LAPTOP_E_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.lastVerifiedOn).toBe(LAST_VERIFIED);
      expect(r.sourceUrl.startsWith('https://')).toBe(true);
      expect(r.application.opensOn).toBeNull();
      expect(r.application.closesOn).toBeNull();
      expect(r.application.applyUrl).toBeNull();
    }
  });

  it('every fact has a locator, a quote of at most 25 words, a machine-checked basis and a date or a date basis', () => {
    for (const r of GOA_LAPTOP_E_RECORDS) {
      for (const f of Object.values(r.facts)) {
        expect(f.locator).toBeTruthy();
        expect(f.quote.split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.quoteBasis).toBe('machine_checked_text');
        expect(f.publishedOn !== null || Boolean(f.dateBasis)).toBe(true);
      }
    }
  });

  it('has a record for the unverified scheme with no facts', () => {
    expect(Object.keys(byId('goa-laptop-e-class-xi-unverified').facts)).toHaveLength(0);
  });
});

describe('evaluateFact', () => {
  const fact = byId('goa-cm-portal-laptop-boundary').facts.listedLaptopScheme;
  it('shows a verified fact', () => expect(evaluateFact(fact, NOW).shown).toBe(true));
  it('withholds a fact verified more than 90 days earlier', () => {
    const r = evaluateFact(fact, new Date('2027-04-01T10:00:00+05:30'));
    expect(r.shown).toBe(false);
    expect(r.state).toBe('stale');
  });
  it('withholds a fact without a quote or with a long quote or an unchecked basis', () => {
    expect(evaluateFact({ ...fact, quote: '' }, NOW).shown).toBe(false);
    expect(evaluateFact({ ...fact, quote: Array(26).fill('word').join(' ') }, NOW).notes).toContain('quote_over_25_words');
    expect(evaluateFact({ ...fact, quoteBasis: 'unchecked' }, NOW).notes).toContain('quote_basis_missing');
  });
  it('withholds a non-official source', () => {
    expect(evaluateFact({ ...fact, sourceUrl: 'https://example.com/x' }, NOW).shown).toBe(false);
  });
  it('withholds a fact verified in the future', () => {
    expect(evaluateFact(fact, new Date('2026-12-06T10:00:00+05:30')).shown).toBe(false);
  });
});

describe('laptopEStatus', () => {
  it('has no official source and is never open on the shipped records', () => {
    const s = laptopEStatus(GOA_LAPTOP_E_RECORDS, NOW);
    expect(s.status).toBe('no_official_source');
    expect(s.showAsOpen).toBe(false);
    expect(s.applyUrl).toBeNull();
  });
  it('stays not open for a hypothetical official record without notice and review', () => {
    const rec = {
      id: 'x', kind: 'laptop_e_official', administeringBody: 'Directorate of Education', sourceUrl: 'https://education.goa.gov.in/x.pdf',
      lastVerifiedOn: LAST_VERIFIED, reviewStatus: 'pending_review', academicYear: '2026-27',
      application: { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: null, applyUrl: 'https://education.goa.gov.in/apply' },
      facts: clone(byId('goa-cm-portal-laptop-boundary').facts),
    };
    const s = laptopEStatus([rec], NOW);
    expect(s.showAsOpen).toBe(false);
    expect(s.applyUrl).toBeNull();
    expect(s.status).toBe('unverified');
  });
  it('is open only with a dated notice, approved review and fresh verification', () => {
    const rec = {
      id: 'x', kind: 'laptop_e_official', administeringBody: 'Directorate of Education', sourceUrl: 'https://education.goa.gov.in/x.pdf',
      lastVerifiedOn: LAST_VERIFIED, reviewStatus: 'approved', academicYear: '2026-27',
      application: { opensOn: '2026-12-01', closesOn: '2026-12-31', noticeUrl: 'https://education.goa.gov.in/n.pdf', noticeDate: '2026-11-30', applyUrl: 'https://education.goa.gov.in/apply' },
      facts: clone(byId('goa-cm-portal-laptop-boundary').facts),
    };
    expect(laptopEStatus([rec], NOW).showAsOpen).toBe(true);
    expect(laptopEStatus([rec], new Date('2027-01-05T10:00:00+05:30')).status).toBe('closed');
  });
  it('falls back to no_official_source when the official record has no shown fact', () => {
    const rec = { id: 'x', kind: 'laptop_e_official', sourceUrl: 'https://education.goa.gov.in/x.pdf', lastVerifiedOn: LAST_VERIFIED, application: {}, facts: {} };
    expect(laptopEStatus([rec], NOW).status).toBe('no_official_source');
  });
});

describe('schemeBoundary', () => {
  it('keeps the SC/ST Class X scheme apart from Laptop-e', () => {
    const b = schemeBoundary('class-x-sc-st-merit', GOA_LAPTOP_E_RECORDS, NOW);
    expect(b.isLaptopE).toBe(false);
    expect(b.facts.some((f) => /Class X examination/.test(f.quote))).toBe(true);
    expect(b.doNotReuse).toMatch(/not the Class XI Laptop-e/);
  });
  it('marks Laptop-e and returns no scheme facts of its own', () => {
    const b = schemeBoundary('class-xi-laptop-e', GOA_LAPTOP_E_RECORDS, NOW);
    expect(b.isLaptopE).toBe(true);
    expect(b.facts.every((f) => f.recordId !== 'goa-laptop-e-class-xi-unverified')).toBe(true);
    expect(b.doNotReuse).toMatch(/SC\/ST Class X conditions do not apply/);
  });
  it('treats school ICT laptops as not a student benefit', () => {
    const b = schemeBoundary('school-ict-laptops', GOA_LAPTOP_E_RECORDS, NOW);
    expect(b.facts[0].value).toMatch(/school managements/);
    expect(b.facts[0].value).toMatch(/not a student laptop benefit/);
  });
  it('rejects an unknown choice and lists the choices', () => {
    const b = schemeBoundary('anything-else', GOA_LAPTOP_E_RECORDS, NOW);
    expect(b.found).toBe(false);
    expect(b.choices).toHaveLength(SCHEME_BOUNDARIES.length);
  });
  it('withholds facts that go stale', () => {
    const b = schemeBoundary('class-x-sc-st-merit', GOA_LAPTOP_E_RECORDS, new Date('2027-06-01T10:00:00+05:30'));
    expect(b.facts).toHaveLength(0);
    expect(b.withheld.length).toBeGreaterThan(0);
  });
  it('reports a missing record instead of throwing', () => {
    expect(schemeBoundary('cyberage-historical', [], NOW).withheld[0].state).toBe('missing');
  });
});

describe('pastWindowNote', () => {
  const rec = byId('goa-sc-st-laptop-2023-notice');
  it('says the 2023 date has passed and is not Laptop-e', () => {
    const n = pastWindowNote(rec, NOW);
    expect(n.hasDate).toBe(true);
    expect(n.hasPassed).toBe(true);
    expect(n.forLaptopE).toBe(false);
    expect(n.text).toMatch(/says nothing about Laptop-e/);
  });
  it('has no date when the fact is not shown', () => {
    expect(pastWindowNote(rec, new Date('2027-06-01T10:00:00+05:30')).hasDate).toBe(false);
  });
  it('handles a record without a date', () => {
    expect(pastWindowNote(byId('goa-cyberage-dip-release-2017'), NOW).hasDate).toBe(false);
    expect(pastWindowNote(undefined, NOW).hasDate).toBe(false);
  });
  it('does not call a future date passed', () => {
    const r = clone(rec);
    r.lastDateIso = '2027-01-31';
    expect(pastWindowNote(r, NOW).hasPassed).toBe(false);
  });
});

describe('enquiryRoute', () => {
  it('names the Directorate email from the Charter and offers no application link', () => {
    const r = enquiryRoute(GOA_LAPTOP_E_RECORDS, NOW);
    expect(r.publicApplicationUrl).toBeNull();
    expect(r.steps.some((s) => s.text.includes('dir-educ.goa@nic.in'))).toBe(true);
    expect(r.notDescribed).toContain('Online application link');
  });
  it('drops the email step when the Charter fact is stale', () => {
    const r = enquiryRoute(GOA_LAPTOP_E_RECORDS, new Date('2027-06-01T10:00:00+05:30'));
    expect(r.steps.some((s) => s.text.includes('dir-educ'))).toBe(false);
  });
});

describe('claims and guide', () => {
  it('lists every unofficial claim as unverified', () => {
    const c = claimsToConfirm();
    expect(c).toHaveLength(UNVERIFIED_CLAIMS.length);
    expect(c.every((x) => x.status === 'unverified' && x.verified === false)).toBe(true);
  });
  it('builds a guide that is not open and carries the warnings', () => {
    const g = buildGuide(GOA_LAPTOP_E_RECORDS, NOW);
    expect(g.laptopE.showAsOpen).toBe(false);
    expect(g.records).toHaveLength(GOA_LAPTOP_E_RECORDS.length);
    expect(g.safetyWarnings).toBe(SAFETY_WARNINGS);
    expect(g.safetyWarnings.join(' ')).toMatch(/Aadhaar/);
    expect(g.safetyWarnings.join(' ')).toMatch(/fee/);
    expect(g.pastWindow.hasPassed).toBe(true);
  });
  it('prints the status first and no record shows as open', () => {
    const lines = printableGuide(GOA_LAPTOP_E_RECORDS, NOW);
    expect(lines[0]).toMatch(/No official Goa document/);
    expect(lines.join('\n')).not.toMatch(/window is open/);
  });
  it('searchNotes record the checked absences', () => {
    const notes = GOA_LAPTOP_E_RECORDS.flatMap((r) => r.searchNotes || []);
    expect(notes.length).toBeGreaterThanOrEqual(3);
    expect(notes.every((n) => n.matches === 0)).toBe(true);
  });
});
