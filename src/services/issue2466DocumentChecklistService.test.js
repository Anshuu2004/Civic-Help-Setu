import { describe, it, expect } from 'vitest';
import {
  SCHEME_STATUS,
  academicYearEnd,
  commonDocuments,
  evaluateScheme,
  generateChecklist,
  getScheme,
  listCatalogue,
  listDocumentCategories,
  listSchemes,
  printableChecklist,
  validateScheme,
} from './issue2466DocumentChecklistService.js';
import { DOCUMENT_CATALOGUE, SCHEME_RECORDS } from '../data/issue2466DocumentChecklistData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');

// TEST DATA ONLY for FIXTURE: an invented scheme on a placeholder host, never a real scheme, rule or office.
const FIXTURE = Object.freeze({
  id: 'test-data-scheme',
  name: 'TEST DATA scheme',
  implementingBody: 'TEST DATA body',
  benefitType: 'test',
  academicYear: '2099-00',
  validThrough: null,
  validThroughFact: null,
  sourceUrl: 'https://example.gov.in/test-data',
  sourceTitle: 'TEST DATA',
  publishedOn: '2099-01-01',
  publishedBasis: null,
  lastVerifiedOn: '2099-01-10',
  targetGroup: null,
  applicationRoute: null,
  conditions: { 'test-condition': 'TEST DATA condition' },
  requirements: [
    { documentId: 'aadhaar-card', necessity: 'mandatory', conditionKey: null, conditionText: null, issuer: null, quote: 'TEST DATA', locator: 'TEST DATA locator', quoteBasis: 'verbatim_pdf_text' },
    { documentId: 'caste-certificate', necessity: 'conditional', conditionKey: 'test-condition', conditionText: 'TEST DATA condition', issuer: 'TEST DATA issuer', issuerQuote: 'TEST DATA', issuerLocator: 'TEST DATA locator', quote: 'TEST DATA', locator: 'TEST DATA locator', quoteBasis: 'verbatim_pdf_text' },
  ],
});
const FIXTURE_NOW = at('2099-01-20');

describe('catalogue and bundled data', () => {
  it('has unique catalogue ids in known categories and states no authority itself', () => {
    const ids = DOCUMENT_CATALOGUE.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    const cats = new Set(listDocumentCategories().map((c) => c.id));
    for (const d of listCatalogue()) {
      expect(cats.has(d.category)).toBe(true);
      expect(d).not.toHaveProperty('issuer');
      expect(d).not.toHaveProperty('issuingAuthority');
    }
    for (const id of ['identity', 'domicile', 'income', 'caste', 'disability', 'education', 'bank', 'land', 'institution']) expect(cats.has(id)).toBe(true);
  });

  it('holds five researched schemes and every one passes validation', () => {
    expect(SCHEME_RECORDS.length).toBe(5);
    for (const s of SCHEME_RECORDS) expect(validateScheme(s)).toEqual([]);
  });

  it('carries source, locator, quote and verification date on every requirement', () => {
    let count = 0;
    for (const s of SCHEME_RECORDS) {
      expect(s.sourceUrl).toMatch(/^https:\/\/.+\.gov\.in\//);
      expect(s.lastVerifiedOn).toBe('2026-12-07');
      expect(s.publishedOn !== null || s.publishedBasis).toBeTruthy();
      for (const r of s.requirements) {
        count += 1;
        expect(r.quote).toBeTruthy();
        expect(r.locator).toBeTruthy();
        expect(r.quoteBasis).toMatch(/^(verbatim_pdf_text|verbatim_per_page_reader|paraphrase_per_page_reader)$/);
        if (r.issuer) {
          expect(r.issuerQuote).toBeTruthy();
          expect(r.issuerLocator).toBeTruthy();
        }
      }
    }
    expect(count).toBe(31);
  });

  it('maps no land record because no covered source lists one', () => {
    expect(SCHEME_RECORDS.flatMap((s) => s.requirements).some((r) => r.documentId === 'land-record')).toBe(false);
  });
});

describe('validation', () => {
  it('accepts the fixture and rejects each kind of defect', () => {
    expect(validateScheme(FIXTURE)).toEqual([]);
    expect(validateScheme(null)).toEqual(['not_an_object']);
    expect(validateScheme({ ...FIXTURE, sourceUrl: 'http://example.gov.in/x' })).toContain('source_not_official_https');
    expect(validateScheme({ ...FIXTURE, sourceUrl: 'https://example.com/x' })).toContain('source_not_official_https');
    expect(validateScheme({ ...FIXTURE, lastVerifiedOn: '2099-02-30' })).toContain('missing_or_invalid_last_verified_date');
    expect(validateScheme({ ...FIXTURE, publishedOn: null })).toContain('missing_published_date_and_basis');
    expect(validateScheme({ ...FIXTURE, publishedOn: null, publishedBasis: 'No date printed' })).toEqual([]);
    expect(validateScheme({ ...FIXTURE, validThrough: '2099-12-31' })).toContain('valid_through_without_quote');
    expect(validateScheme({ ...FIXTURE, applicationRoute: { value: 'x' } })).toContain('applicationRoute_missing_quote_or_locator');
    expect(validateScheme({ ...FIXTURE, requirements: [] })).toContain('no_requirements');
  });

  it('rejects bad requirements', () => {
    const bad = (patch) => validateScheme({ ...FIXTURE, requirements: [{ ...FIXTURE.requirements[0], ...patch }] });
    expect(bad({ documentId: 'passport-to-mars' })).toContain('requirement:passport-to-mars:unknown_document');
    expect(bad({ necessity: 'maybe' })).toContain('requirement:aadhaar-card:bad_necessity');
    expect(bad({ quote: '' })).toContain('requirement:aadhaar-card:missing_quote');
    expect(bad({ locator: null })).toContain('requirement:aadhaar-card:missing_locator');
    expect(bad({ issuer: 'Someone', issuerQuote: null })).toContain('requirement:aadhaar-card:issuer_without_quote');
    expect(bad({ necessity: 'conditional' })).toContain('requirement:aadhaar-card:conditional_without_condition');
    expect(bad({ necessity: 'conditional', conditionKey: 'undeclared', conditionText: 'x' })).toContain('requirement:aadhaar-card:condition_not_declared');
    const dup = validateScheme({ ...FIXTURE, requirements: [FIXTURE.requirements[0], FIXTURE.requirements[0]] });
    expect(dup).toContain('requirement:aadhaar-card:duplicate');
  });
});

describe('currency of a scheme', () => {
  it('is current when verified recently, in period and published within a year', () => {
    const ev = evaluateScheme(FIXTURE, FIXTURE_NOW);
    expect(ev.status).toBe(SCHEME_STATUS.CURRENT);
    expect(ev.showAsCurrent).toBe(true);
    expect(ev.caveats).toEqual(expect.arrayContaining(['application_route_not_stated']));
  });

  it('is stale on day 31 after verification, current on day 30', () => {
    expect(evaluateScheme(FIXTURE, at('2099-02-09')).status).toBe('current');
    const ev = evaluateScheme(FIXTURE, at('2099-02-10'));
    expect(ev.status).toBe('stale');
    expect(ev.showAsCurrent).toBe(false);
  });

  it('is period_ended after the stated period and current on its last day', () => {
    const s = { ...FIXTURE, academicYear: null, validThrough: '2099-01-25', validThroughFact: { quote: 'TEST DATA', locator: 'TEST DATA' } };
    expect(evaluateScheme(s, at('2099-01-25', '23:30:00')).status).toBe('current');
    const ended = evaluateScheme(s, at('2099-01-26', '00:30:00'));
    expect(ended.status).toBe('period_ended');
    expect(ended.showAsCurrent).toBe(false);
  });

  it('treats an academic year as ended after 31 March of its second year', () => {
    expect(academicYearEnd('2025-26')).toBe('2026-03-31');
    expect(academicYearEnd('2099-00')).toBe('2100-03-31');
    expect(academicYearEnd('2025-27')).toBeNull();
    expect(academicYearEnd('garbage')).toBeNull();
    const s = { ...FIXTURE, academicYear: '2025-26', publishedOn: null, publishedBasis: 'No date printed', lastVerifiedOn: '2026-03-20' };
    expect(evaluateScheme(s, at('2026-03-31')).status).toBe('current');
    expect(evaluateScheme(s, at('2026-04-02')).status).toBe('cycle_ended');
  });

  it('flags a source over a year old as source_old, not current', () => {
    const s = { ...FIXTURE, academicYear: null, publishedOn: '2098-01-01', lastVerifiedOn: '2099-01-10' };
    expect(evaluateScheme(s, FIXTURE_NOW).status).toBe('source_old');
    expect(evaluateScheme({ ...s, publishedOn: '2098-01-25' }, FIXTURE_NOW).status).toBe('current');
  });

  it('marks invalid records and future verification as invalid', () => {
    expect(evaluateScheme({ ...FIXTURE, sourceUrl: null }, FIXTURE_NOW).status).toBe('invalid');
    expect(evaluateScheme(FIXTURE, at('2099-01-05')).status).toBe('invalid');
  });

  it('gives the expected status for each researched scheme on 2026-12-07', () => {
    const byId = Object.fromEntries(listSchemes(TODAY).map(({ scheme, evaluation }) => [scheme.id, evaluation.status]));
    expect(byId).toEqual({
      'adip-aids-appliances-2024': 'period_ended',
      'ap-apdascac-laptops': 'current',
      'goa-sc-st-class-x-laptop-2025-26': 'cycle_ended',
      'zp-dharashiv-girls-bicycle-2023-24': 'period_ended',
      'zp-palghar-girls-cycle': 'source_old',
    });
  });

  it('turns the only current scheme stale after 30 days', () => {
    const s = listSchemes(at('2027-01-10')).find((x) => x.scheme.id === 'ap-apdascac-laptops');
    expect(s.evaluation.status).toBe('stale');
  });
});

describe('generator', () => {
  it('gives deterministic output ordered by category', () => {
    const a = generateChecklist(FIXTURE, { now: FIXTURE_NOW, answers: { 'test-condition': true } });
    const b = generateChecklist(FIXTURE, { now: FIXTURE_NOW, answers: { 'test-condition': true } });
    expect(a).toEqual(b);
    expect(a.sections.map((s) => s.category)).toEqual(['identity', 'caste']);
    expect(printableChecklist(a)).toBe(printableChecklist(b));
  });

  it('resolves conditional documents from boolean answers', () => {
    const yes = generateChecklist(FIXTURE, { now: FIXTURE_NOW, answers: { 'test-condition': true } });
    expect(yes.sections[1].items[0].necessity).toBe('required_because_condition_met');
    const no = generateChecklist(FIXTURE, { now: FIXTURE_NOW, answers: { 'test-condition': false } });
    expect(no.notNeeded.map((i) => i.documentId)).toEqual(['caste-certificate']);
    expect(no.sections.map((s) => s.category)).toEqual(['identity']);
    const unanswered = generateChecklist(FIXTURE, { now: FIXTURE_NOW });
    expect(unanswered.sections[1].items[0].necessity).toBe('check_if_this_applies');
    expect(unanswered.sections[1].items[0].condition).toBe('Only TEST DATA condition');
  });

  it('refuses anything but boolean answers to declared conditions (no numbers, scans or text)', () => {
    const gen = (answers) => generateChecklist(FIXTURE, { now: FIXTURE_NOW, answers });
    expect(() => gen({ 'test-condition': '1234 5678 9012' })).toThrow(/true or false/);
    expect(() => gen({ 'test-condition': 1 })).toThrow(/true or false/);
    expect(() => gen({ 'test-condition': { file: 'scan.pdf' } })).toThrow(/true or false/);
    expect(() => gen({ aadhaarNumber: true })).toThrow(/Unknown condition/);
    expect(() => gen({ __proto__x: true, 'constructor': true })).toThrow(/Unknown condition/);
    expect(() => gen([true])).toThrow(/object/);
    expect(() => gen('text')).toThrow(/object/);
  });

  it('prints an issuer only where the source states one', () => {
    const c = generateChecklist(FIXTURE, { now: FIXTURE_NOW, answers: { 'test-condition': true } });
    const aadhaar = c.sections[0].items[0];
    expect(aadhaar.issuer).toBeNull();
    expect(aadhaar.issuerNote).toBe('The source does not state who issues this.');
    expect(c.sections[1].items[0].issuer).toBe('TEST DATA issuer');
  });

  it('refuses invalid records and unknown ids and needs a date', () => {
    expect(() => generateChecklist({ ...FIXTURE, sourceUrl: 'http://x' }, { now: FIXTURE_NOW })).toThrow(/failed validation/);
    expect(() => generateChecklist('nope', { now: TODAY })).toThrow(/Unknown scheme/);
    expect(() => generateChecklist(FIXTURE, {})).toThrow(/date is required/);
  });

  it('works from bundled ids and shows REFERENCE ONLY when not current', () => {
    const c = generateChecklist('adip-aids-appliances-2024', { now: TODAY });
    expect(c.showAsCurrent).toBe(false);
    expect(c.banner).toMatch(/^REFERENCE ONLY/);
    expect(c.status).toBe('period_ended');
    expect(c.sections.map((s) => s.category)).toEqual(['identity', 'income', 'disability']);
    const disability = c.sections[2].items[0];
    expect(disability.issuer).toMatch(/prescribed Medical Authority/);
    expect(disability.source.locator).toMatch(/Note \(c\)|Para 6\.0/);
    const income = c.sections[1].items[0];
    expect(income.issuer).toMatch(/Revenue Agencies/);
  });

  it('shows the current Andhra Pradesh record with its caveats and conditional caste certificate', () => {
    const c = generateChecklist('ap-apdascac-laptops', { now: TODAY, answers: { 'sc-st-bc-applicant': false } });
    expect(c.showAsCurrent).toBe(true);
    expect(c.caveats).toEqual(expect.arrayContaining(['publication_date_not_printed', 'application_route_not_stated', 'cycle_not_stated']));
    expect(c.notNeeded.map((i) => i.documentId)).toEqual(['caste-certificate']);
    expect(c.source.publishedBasis).toBe('No date is printed on the page.');
    expect(c.applicationRoute.value).toBeNull();
  });

  it('keeps the Goa record, flags paraphrased issuers and marks the cycle as ended', () => {
    const c = generateChecklist('goa-sc-st-class-x-laptop-2025-26', { now: TODAY });
    expect(c.status).toBe('cycle_ended');
    const text = printableChecklist(c);
    expect(text).toContain('Goa Board of Secondary and Higher Secondary Education');
    expect(text).toContain('(wording paraphrased)');
    expect(c.applicationRoute.value).toMatch(/not printed/);
  });

  it('lists categories a source does not cover, including land', () => {
    const c = generateChecklist('zp-palghar-girls-cycle', { now: TODAY, answers: { 'tribal-area': false } });
    expect(c.emptyCategories.map((e) => e.category)).toEqual(expect.arrayContaining(['land', 'caste', 'disability']));
    expect(c.status).toBe('source_old');
  });

  it('handles Dharashiv conditions and states when no issuer is given for income', () => {
    const c = generateChecklist('zp-dharashiv-girls-bicycle-2023-24', { now: TODAY, answers: { 'below-poverty-line-family': true, 'disabled-applicant': false } });
    const income = c.sections.find((s) => s.category === 'income').items;
    expect(income.map((i) => i.documentId)).toEqual(['income-proof', 'bpl-certificate']);
    expect(income[0].issuer).toBeNull();
    expect(income[1].issuer).toBe('the Gram Sevak');
    expect(c.notNeeded.map((i) => i.documentId)).toEqual(['disability-certificate']);
  });
});

describe('printable output and safety', () => {
  it('is plain text with checkboxes, source and verification date and the safety notes', () => {
    const text = printableChecklist(generateChecklist('ap-apdascac-laptops', { now: TODAY }));
    expect(text).toContain('[ ] Aadhaar card');
    expect(text).toContain('https://apdascac.ap.gov.in/Schemes/laptops/');
    expect(text).toContain('Last verified: 2026-12-07');
    expect(text).toContain('not printed (No date is printed on the page.)');
    expect(text).toContain('Do not write document numbers on it');
    expect(text).toContain('NOT LISTED BY THIS SOURCE');
  });

  it('never asks for a number, scan, OTP or password, or promises an outcome', () => {
    for (const id of SCHEME_RECORDS.map((s) => s.id)) {
      const text = printableChecklist(generateChecklist(id, { now: TODAY }));
      expect(text).not.toMatch(/enter your|upload your|send us|share your/i);
      expect(text).not.toMatch(/guarantee|assured|will be approved/i);
    }
  });

  it('never invents a deadline, amount or contact', () => {
    for (const id of SCHEME_RECORDS.map((s) => s.id)) {
      const text = printableChecklist(generateChecklist(id, { now: TODAY }));
      expect(text).not.toMatch(/helpline|toll[- ]free|\b\d{10}\b|@/i);
      expect(text).not.toMatch(/last date is|deadline is/i);
    }
  });
});

describe('reuse across schemes', () => {
  it('finds documents common to several schemes', () => {
    expect(commonDocuments(['ap-apdascac-laptops', 'adip-aids-appliances-2024'])).toEqual(['aadhaar-card', 'income-proof', 'disability-certificate']);
    expect(commonDocuments(['zp-dharashiv-girls-bicycle-2023-24', 'zp-palghar-girls-cycle'])).toEqual(['aadhaar-card', 'income-proof', 'bank-passbook']);
    expect(commonDocuments([])).toEqual([]);
    expect(() => commonDocuments(['nope'])).toThrow(/Unknown scheme/);
  });

  it('looks up schemes from a custom list', () => {
    expect(getScheme('test-data-scheme', [FIXTURE])).toBe(FIXTURE);
    expect(getScheme('x')).toBeNull();
    expect(generateChecklist('test-data-scheme', { now: FIXTURE_NOW, schemes: [FIXTURE] }).schemeName).toBe('TEST DATA scheme');
  });
});
