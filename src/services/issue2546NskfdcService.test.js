import { describe, it, expect } from 'vitest';
import {
  FACT_STATE,
  diffRecords,
  evaluateGuideFact,
  evaluateGuideRecord,
  findConflicts,
  indicativeRoute,
  printableGuide,
} from './issue2546NskfdcService.js';
import { NSKFDC_RECORDS, SOURCES, SAFETY_WARNINGS, BENEFIT_KIND_GUIDE } from '../data/issue2546NskfdcData.js';
import { checkSourceUrl, parseDay } from './issue2346ResearchFellowshipService.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');

// TEST DATA ONLY: placeholder host and years; not a real scheme, date or amount.
const liveFact = () => ({
  value: 'Test data.', sourceUrl: 'https://example.gov.in/test', publishedOn: '2099-01-01', locator: 'Test page', quote: 'Test quote',
  lastVerifiedOn: '2099-03-01', capturedOn: null,
});
const NOW = at('2099-03-10');

describe('guide facts', () => {
  it('shows a live, sourced, fresh fact as current', () => {
    expect(evaluateGuideFact(liveFact(), NOW)).toMatchObject({ shown: true, state: FACT_STATE.VERIFIED_LIVE, presentedAsCurrent: true });
  });
  it('shows a fact read from a capture as a snapshot, never current', () => {
    const r = evaluateGuideFact({ ...liveFact(), capturedOn: '2099-02-01' }, NOW);
    expect(r).toMatchObject({ shown: true, state: FACT_STATE.SNAPSHOT, presentedAsCurrent: false });
    expect(r.notes).toContain('live_page_not_rechecked');
  });
  it('withholds a fact without locator or quote', () => {
    expect(evaluateGuideFact({ ...liveFact(), locator: '' }, NOW)).toMatchObject({ shown: false, state: FACT_STATE.UNVERIFIED });
    expect(evaluateGuideFact({ ...liveFact(), quote: undefined }, NOW).notes).toContain('missing_locator_or_quote');
  });
  it('withholds stale, unsourced, non-official and empty facts', () => {
    expect(evaluateGuideFact({ ...liveFact(), publishedOn: null, lastVerifiedOn: '2098-01-01' }, NOW)).toMatchObject({ shown: false, state: FACT_STATE.STALE, presentedAsCurrent: false });
    expect(evaluateGuideFact({ ...liveFact(), sourceUrl: undefined }, NOW).shown).toBe(false);
    expect(evaluateGuideFact({ ...liveFact(), sourceUrl: 'https://example.com/a' }, NOW).state).toBe(FACT_STATE.UNVERIFIED);
    expect(evaluateGuideFact({ ...liveFact(), value: ' ' }, NOW).state).toBe(FACT_STATE.MISSING);
  });
  it('rejects a capture dated after the verification', () => {
    const r = evaluateGuideFact({ ...liveFact(), capturedOn: '2099-03-05' }, NOW);
    expect(r.shown).toBe(false);
    expect(r.notes).toContain('invalid_capture_date');
  });
  it('accepts a missing publication date and says so', () => {
    expect(evaluateGuideFact({ ...liveFact(), publishedOn: null, capturedOn: '2099-02-01' }, NOW).notes).toContain('publication_date_not_shown');
  });
  it('treats verification exactly 90 days old as fresh and 91 as stale', () => {
    expect(evaluateGuideFact({ ...liveFact(), publishedOn: null, lastVerifiedOn: '2098-12-10' }, NOW).shown).toBe(true);
    expect(evaluateGuideFact({ ...liveFact(), publishedOn: null, lastVerifiedOn: '2098-12-09' }, NOW).state).toBe(FACT_STATE.STALE);
  });
});

describe('researched NSKFDC records', () => {
  const view = (r, now = TODAY) => evaluateGuideRecord(r, now);

  it('has the expected records, each pending review', () => {
    expect(NSKFDC_RECORDS.map((r) => r.id)).toEqual([
      'nskfdc-target-group-eligibility',
      'nskfdc-general-term-loan',
      'nskfdc-micro-credit-finance',
      'nskfdc-education-loan',
      'nskfdc-swachhta-udyami-yojana',
      'nskfdc-srms-and-namaste',
      'nskfdc-application-and-grievance-route',
    ]);
    for (const r of NSKFDC_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.administeringBody).toMatch(/NSKFDC/);
      expect(r.geographicCoverage).toBeTruthy();
      expect(r.history.length).toBeGreaterThan(0);
    }
  });

  it('gives every fact an official https source, locator, quote and valid dates', () => {
    let count = 0;
    for (const r of NSKFDC_RECORDS) {
      for (const [name, f] of Object.entries(r.facts)) {
        count += 1;
        expect(checkSourceUrl(f.sourceUrl).ok, `${r.id}.${name} source`).toBe(true);
        expect(f.sourceUrl.startsWith('https://nskfdc.nic.in/'), `${r.id}.${name} host`).toBe(true);
        expect(f.locator.length, `${r.id}.${name} locator`).toBeGreaterThan(3);
        expect(f.quote.length, `${r.id}.${name} quote`).toBeGreaterThan(3);
        expect(f.quote.split(/\s+/).length, `${r.id}.${name} quote is short`).toBeLessThanOrEqual(25);
        expect(parseDay(f.lastVerifiedOn)).toBe('2026-12-07');
        expect(parseDay(f.capturedOn)).not.toBeNull();
        expect(f.capturedOn <= f.lastVerifiedOn).toBe(true);
        if (f.publishedOn !== null) {
          expect(parseDay(f.publishedOn)).not.toBeNull();
          expect(f.publishedOn <= f.capturedOn).toBe(true);
        }
        expect(f.publishedBasis).toBeTruthy();
        expect(f.captureUrl.startsWith('https://web.archive.org/web/')).toBe(true);
        expect(f.readVia).toMatch(/Internet Archive/);
      }
    }
    expect(count).toBeGreaterThanOrEqual(30);
  });

  it('keeps the source table in step with the facts', () => {
    const used = new Set(NSKFDC_RECORDS.flatMap((r) => Object.values(r.facts).map((f) => f.sourceUrl)));
    const known = new Set(Object.values(SOURCES).map((s) => s.url));
    for (const u of used) expect(known.has(u)).toBe(true);
  });

  it('shows every fact as a snapshot today and never as current', () => {
    for (const r of NSKFDC_RECORDS) {
      const v = view(r);
      expect(v.withheld).toEqual([]);
      expect(v.facts.length).toBe(Object.keys(r.facts).length);
      for (const f of v.facts) {
        expect(f.state).toBe(FACT_STATE.SNAPSHOT);
        expect(f.presentedAsCurrent).toBe(false);
      }
      expect(v.showAsOpen).toBe(false);
      expect(v.applicationStatus).toBe('no_dated_window');
    }
  });

  it('withholds every fact as stale once the verification passes 90 days', () => {
    const v = view(NSKFDC_RECORDS[1], at('2027-03-08'));
    expect(v.facts).toEqual([]);
    expect(v.withheld.every((w) => w.state === FACT_STATE.STALE)).toBe(true);
    expect(view(NSKFDC_RECORDS[1], at('2027-03-07')).facts.length).toBeGreaterThan(0);
  });

  it('labels loans as repayable and keeps subsidy separate from loans', () => {
    const byId = Object.fromEntries(NSKFDC_RECORDS.map((r) => [r.id, view(r)]));
    for (const id of ['nskfdc-general-term-loan', 'nskfdc-micro-credit-finance', 'nskfdc-education-loan', 'nskfdc-swachhta-udyami-yojana']) {
      expect(byId[id].isRepayable).toBe(true);
      expect(byId[id].benefitMeaning).toBe(BENEFIT_KIND_GUIDE.loan);
    }
    expect(byId['nskfdc-srms-and-namaste'].isRepayable).toBe(false);
    expect(byId['nskfdc-srms-and-namaste'].benefitKind).toBe('subsidy');
    expect(byId['nskfdc-general-term-loan'].facts.find((f) => f.field === 'benefitType').value).toMatch(/not a grant/);
  });

  it('surfaces official-page disagreements instead of hiding them', () => {
    const conflicts = findConflicts(NSKFDC_RECORDS);
    expect(conflicts.map((c) => c.id)).toEqual(['nskfdc-general-term-loan', 'nskfdc-micro-credit-finance']);
    const mcf = NSKFDC_RECORDS.find((r) => r.id === 'nskfdc-micro-credit-finance');
    expect(mcf.facts.ratesAndRepayment.value).toMatch(/2% p\.a\./);
    expect(mcf.facts.conflictingFigures.value).toMatch(/3% p\.a\./);
    expect(view(mcf).conflicts).toEqual(['conflictingFigures']);
    const suy = NSKFDC_RECORDS.find((r) => r.id === 'nskfdc-swachhta-udyami-yojana');
    expect(suy.facts.rates.value).toMatch(/unverified/);
  });

  it('marks unread NAMASTE guideline amounts as unverified', () => {
    const r = NSKFDC_RECORDS.find((x) => x.id === 'nskfdc-srms-and-namaste');
    expect(r.facts.namasteStatus.value).toMatch(/unverified/);
    expect(r.facts.namasteStatus.value).toMatch(/0 bytes/);
  });

  it('states no deadline and warns against agents, fees, OTP and Aadhaar', () => {
    const route = NSKFDC_RECORDS.find((r) => r.id === 'nskfdc-application-and-grievance-route');
    expect(route.application.note).toMatch(/No application deadline/);
    expect(route.facts.feesAndAgents.value).toMatch(/OTP, Aadhaar or bank credentials/);
    expect(route.facts.onlineApplication.value).toMatch(/does not collect/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/Aadhaar/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
  });
});

describe('indicative route', () => {
  it('returns relevant loans for a need and never says eligible', () => {
    const r = indicativeRoute(NSKFDC_RECORDS, { occupation: 'dependant', need: 'equipment' });
    expect(r.matches.map((m) => m.id)).toEqual(['nskfdc-general-term-loan', 'nskfdc-swachhta-udyami-yojana', 'nskfdc-srms-and-namaste']);
    expect(r.matches.every((m) => m.relevance === 'may_be_relevant' && /not an eligibility decision/.test(m.disclaimer))).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/"eligible"/);
    expect(r.readFirst).toContain('nskfdc-application-and-grievance-route');
    expect(r.warnings.length).toBe(SAFETY_WARNINGS.length);
  });
  it('maps education and small-business needs', () => {
    expect(indicativeRoute(NSKFDC_RECORDS, { occupation: 'safai-karamchari', need: 'education-abroad' }).matches.map((m) => m.id)).toEqual(['nskfdc-education-loan']);
    expect(indicativeRoute(NSKFDC_RECORDS, { occupation: 'waste-picker', need: 'small-business' }).matches.map((m) => m.id)).toContain('nskfdc-micro-credit-finance');
  });
  it('says unclear when the occupation is unsure', () => {
    expect(indicativeRoute(NSKFDC_RECORDS, { occupation: 'unsure', need: 'training' }).matches.every((m) => m.relevance === 'unclear')).toBe(true);
  });
  it('rejects extra fields, unknown values and identifiers', () => {
    expect(() => indicativeRoute(NSKFDC_RECORDS, { occupation: 'dependant', need: 'equipment', aadhaar: '123412341234' })).toThrow(/not accepted/);
    expect(() => indicativeRoute(NSKFDC_RECORDS, { occupation: 'dependant', need: 'equipment', otp: '1' })).toThrow(/not accepted/);
    expect(() => indicativeRoute(NSKFDC_RECORDS, { occupation: 'nope', need: 'equipment' })).toThrow(/occupation/);
    expect(() => indicativeRoute(NSKFDC_RECORDS, { occupation: 'dependant', need: '123412341234' })).toThrow(/need/);
    expect(() => indicativeRoute(NSKFDC_RECORDS, null)).toThrow(/occupation/);
  });
});

describe('change detection and printable guide', () => {
  it('reports a changed rate for human review and needs a higher version', () => {
    const before = NSKFDC_RECORDS[2];
    const after = { ...before, version: 2, facts: { ...before.facts, ratesAndRepayment: { ...before.facts.ratesAndRepayment, value: 'Changed for test.' } } };
    const d = diffRecords(before, after);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes[0].field).toBe('facts.ratesAndRepayment');
    expect(() => diffRecords(before, { ...after, version: 1 })).toThrow(/higher version/);
  });
  it('prints every line with source, locator, capture and verification date, and warns first', () => {
    const lines = printableGuide(NSKFDC_RECORDS, TODAY);
    expect(lines[0]).toMatch(/not a live check/);
    expect(lines[0]).toMatch(/Never pay a fee/);
    const text = lines.join('\n');
    expect(text).toMatch(/source https:\/\/nskfdc\.nic\.in\//);
    expect(text).toMatch(/verified 2026-12-07/);
    expect(text).toMatch(/read from capture of 2026-01-19/);
    expect(text).toMatch(/page date not printed/);
    expect(text).toMatch(/awaiting maintainer review/);
    expect(text).not.toMatch(/\bOPEN\b/);
  });
  it('collects no personal data in the records', () => {
    const text = JSON.stringify(NSKFDC_RECORDS);
    expect(text).not.toMatch(/\b\d{4}\s\d{4}\s\d{4}\b/);
  });
});
