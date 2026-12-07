import { describe, it, expect } from 'vitest';
import {
  applicationRoute,
  diffRecords,
  evaluateTerm,
  findIntegrityProblems,
  findTerm,
  listTerms,
  printableGlossary,
  requirementFor,
} from './issue2458HousingDocumentGlossaryService.js';
import { GLOSSARY_RECORDS, APPLICATION_ROUTES, SAFETY_NOTES } from '../data/issue2458HousingDocumentGlossaryData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2026-12-08');
const byId = (id) => GLOSSARY_RECORDS.find((r) => r.id === id);

describe('researched glossary records', () => {
  it('cover the nine terms named in the issue, all pending review with history', () => {
    expect(GLOSSARY_RECORDS.map((r) => r.id)).toEqual([
      'term-income-certificate', 'term-domicile-certificate', 'term-caste-certificate', 'term-disability-udid', 'term-land-title',
      'term-patta', 'term-bank-proof', 'term-family-details', 'term-prescribed-undertaking',
    ]);
    for (const r of GLOSSARY_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.history.length).toBeGreaterThan(0);
    }
  });

  it('pass the integrity check on the verification date', () => {
    expect(findIntegrityProblems(GLOSSARY_RECORDS, NOW)).toEqual([]);
  });

  it('show every researched fact on 2026-12-08 and withhold none', () => {
    for (const r of GLOSSARY_RECORDS) {
      const v = evaluateTerm(r, NOW);
      expect(v.withheld).toEqual([]);
      expect(v.facts.length).toBe(Object.keys(r.facts).length);
      for (const f of v.facts) {
        expect(f.quote.length).toBeLessThanOrEqual(125);
        expect(f.sourceUrl.startsWith('https://')).toBe(true);
      }
    }
  });

  it('withhold everything once verification is older than 90 days (nothing stale shows as current)', () => {
    const v = evaluateTerm(byId('term-patta'), at('2027-04-01'));
    expect(v.facts).toEqual([]);
    expect(v.withheld.every((w) => w.state === 'stale')).toBe(true);
    expect(requirementFor(byId('term-patta'), 'blc', at('2027-04-01')).level).toBe('not_listed');
  });
});

describe('mandatory versus priority', () => {
  it('treats the caste certificate and UDID as priority proof, never as eligibility', () => {
    for (const id of ['term-caste-certificate', 'term-disability-udid']) {
      const r = requirementFor(byId(id), 'blc', NOW);
      expect(r.level).toBe('priority_proof');
      expect(r.explanation).toMatch(/not an eligibility condition/);
    }
  });

  it('lists the income certificate as required for BLC, may-include for ISS and unlisted for AHP', () => {
    const rec = byId('term-income-certificate');
    expect(requirementFor(rec, 'blc', NOW).level).toBe('required');
    expect(requirementFor(rec, 'iss', NOW).level).toBe('may_be_required');
    const ahp = requirementFor(rec, 'ahp', NOW);
    expect(ahp.level).toBe('not_listed');
    expect(ahp.explanation).toMatch(/unverified, not a statement that it is not needed/);
  });

  it('never claims a domicile certificate is required or not required', () => {
    const v = evaluateTerm(byId('term-domicile-certificate'), NOW);
    expect(Object.values(v.requirements).every((r) => r.level === 'not_listed')).toBe(true);
    expect(v.gaps.some((g) => /domicile certificate is required/.test(g.topic))).toBe(true);
  });

  it('rejects an unknown vertical', () => {
    expect(() => requirementFor(byId('term-patta'), 'xyz', NOW)).toThrow(/vertical/);
  });

  it('groups terms by what a vertical lists', () => {
    const g = listTerms(GLOSSARY_RECORDS, NOW, { vertical: 'blc' });
    expect(g.required.map((v) => v.id)).toEqual(expect.arrayContaining(['term-income-certificate', 'term-land-title', 'term-prescribed-undertaking']));
    expect(g.priorityProof.map((v) => v.id)).toEqual(['term-caste-certificate', 'term-disability-udid']);
    expect(g.localOrUnlisted.map((v) => v.id)).toContain('term-domicile-certificate');
  });
});

describe('privacy and handling', () => {
  it('flags sensitive papers and gives a never-upload note', () => {
    expect(evaluateTerm(byId('term-bank-proof'), NOW).handlingNote).toMatch(/never type it/);
    expect(evaluateTerm(byId('term-income-certificate'), NOW).handlingNote).toBeNull();
  });

  it('refuses identifier-like searches', () => {
    expect(() => findTerm(GLOSSARY_RECORDS, '123456789012', NOW)).toThrow(/identifiers/);
    expect(() => findTerm(GLOSSARY_RECORDS, 'otp 1234', NOW)).toThrow(/identifiers/);
    expect(() => findTerm(GLOSSARY_RECORDS, '', NOW)).toThrow();
  });

  it('finds a term by name', () => {
    expect(findTerm(GLOSSARY_RECORDS, 'patta', NOW).map((v) => v.id)).toEqual(['term-patta']);
    expect(findTerm(GLOSSARY_RECORDS, 'zzzz', NOW)).toEqual([]);
  });
});

describe('application route', () => {
  it('shows routes with provenance and never an open window', () => {
    const r = applicationRoute(APPLICATION_ROUTES, NOW);
    expect(r.routes.value).toMatch(/Common Service Centre/);
    expect(r.windowStatus).toBe('not_announced');
    expect(applicationRoute({ ...APPLICATION_ROUTES, windowStatus: 'open' }, NOW).windowStatus).toBe('unverified');
  });
});

describe('change detection and printing', () => {
  it('diffRecords flags changed facts for human review', () => {
    const before = byId('term-patta');
    const after = { ...before, version: 2, facts: { ...before.facts, pattaOption: { ...before.facts.pattaOption, value: 'changed' } } };
    const d = diffRecords(before, after);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes[0].field).toBe('facts.pattaOption');
  });

  it('printable glossary carries provenance, gaps and safety notes', () => {
    const lines = printableGlossary(GLOSSARY_RECORDS, 'blc', NOW, SAFETY_NOTES);
    const text = lines.join('\n');
    expect(text).toMatch(/UNVERIFIED - whether a domicile certificate is required/);
    expect(text).toMatch(/Safety: Civic Help Setu never asks for Aadhaar/);
    expect(text).toMatch(/awaiting maintainer review/);
    expect(text).not.toMatch(/applications are open/i);
  });
});
