import { describe, it, expect } from 'vitest';
import {
  checkSourceUrl,
  diffRecords,
  escalationGuidance,
  escalationPath,
  evaluateFact,
  evaluateRecord,
  findIntegrityProblems,
  istDay,
  listLevels,
  parseDay,
  printableGuide,
} from './issue2460PmayGrievanceService.js';
import {
  ESCALATION_ORDER,
  GRIEVANCE_RECORDS,
  NODAL_APPEAL_PAGE,
  REFERENCE_CHECKLIST,
  SAFETY_NOTES,
} from '../data/issue2460PmayGrievanceData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2026-12-08');
const byId = (id) => GRIEVANCE_RECORDS.find((r) => r.id === id);

// TEST DATA ONLY: placeholder host, years and clause; not a real scheme, date or timeline.
const base = () => ({
  id: 'test-level',
  name: 'TEST DATA level',
  level: 1,
  kind: 'office',
  status: 'current_scheme_document',
  implementingBody: 'TEST DATA body',
  schemeYears: '2099',
  sourceUrl: 'https://example.gov.in/test',
  publishedOn: null,
  lastVerifiedOn: '2099-03-01',
  reviewStatus: 'approved',
  version: 1,
  timelines: { replyDays: { days: 7, factKey: 'reply', basis: 'official' } },
  facts: {
    reply: { value: 'Test data.', sourceUrl: 'https://example.gov.in/test', publishedOn: null, publishedBasis: 'test', locator: 'Clause 1', quote: 'test quote', lastVerifiedOn: '2099-03-01' },
  },
  gaps: [],
  history: [{ version: 1, at: '2099-03-01', summary: 'test' }],
});
const T = at('2099-03-10');

describe('dates, sources and facts', () => {
  it('parses days and India calendar day', () => {
    expect(parseDay('2099-02-30')).toBeNull();
    expect(parseDay('2099-02-28')).toBe('2099-02-28');
    expect(istDay(new Date('2099-03-09T19:00:00Z'))).toBe('2099-03-10');
    expect(() => istDay('nope')).toThrow(TypeError);
  });
  it('accepts official grievance hosts and rejects lookalikes', () => {
    expect(checkSourceUrl('https://pgportal.gov.in/Home/Faq').ok).toBe(true);
    expect(checkSourceUrl('https://pmay-urban.gov.in/pgrams/login').ok).toBe(true);
    expect(checkSourceUrl('https://pgportal-gov.in/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('https://pgportal.gov.in.evil.com/x').reason).toBe('non_official_domain');
    expect(checkSourceUrl('http://pgportal.gov.in').reason).toBe('source_not_https_or_invalid');
    expect(checkSourceUrl('https://bit.ly/x').reason).toBe('shortened_or_ip_link');
  });
  it('requires locator, quote, valid dates and freshness', () => {
    const f = base().facts.reply;
    expect(evaluateFact(f, T).shown).toBe(true);
    expect(evaluateFact(f, T).notes).toContain('publication_date_not_printed');
    expect(evaluateFact({ ...f, locator: '' }, T).notes).toEqual(['missing_locator']);
    expect(evaluateFact({ ...f, quote: '' }, T).notes).toEqual(['missing_quote']);
    expect(evaluateFact({ ...f, quote: 'x'.repeat(126) }, T).notes).toEqual(['quote_too_long']);
    expect(evaluateFact({ ...f, lastVerifiedOn: '2099-12-31' }, T).notes).toEqual(['verified_in_future']);
    expect(evaluateFact(f, at('2099-09-01')).state).toBe('stale');
    expect(evaluateFact({ ...f, publishedOn: '2099-04-01' }, T).notes).toEqual(['published_in_future']);
  });
});

describe('timelines', () => {
  it('shows a timeline only while its carrier fact is verified', () => {
    expect(evaluateRecord(base(), T).timelines.replyDays).toMatchObject({ shown: true, days: 7 });
    const stale = evaluateRecord(base(), at('2099-09-01'));
    expect(stale.timelines.replyDays).toEqual({ shown: false, days: null, reason: 'carrier_fact_not_verified' });
    expect(stale.status).toBe('stale');
  });
  it('never shows an unofficial or non-integer timeline', () => {
    const r = base();
    r.timelines.replyDays.basis = 'guess';
    expect(evaluateRecord(r, T).timelines.replyDays.shown).toBe(false);
    expect(findIntegrityProblems([r], T).map((p) => p.problem)).toContain('timeline_not_official');
    const bad = base();
    bad.timelines.replyDays.days = 7.5;
    expect(evaluateRecord(bad, T).timelines.replyDays.shown).toBe(false);
    const orphan = base();
    orphan.timelines.replyDays.factKey = 'nope';
    expect(findIntegrityProblems([orphan], T).map((p) => p.problem)).toContain('timeline_without_carrier_fact');
  });
});

describe('researched records', () => {
  it('has seven records and clean integrity on the verification week', () => {
    expect(GRIEVANCE_RECORDS).toHaveLength(7);
    expect(findIntegrityProblems(GRIEVANCE_RECORDS, NOW)).toEqual([]);
  });
  it('every fact has an official https source, locator, short quote and 2026-12-07 verification', () => {
    for (const r of GRIEVANCE_RECORDS) {
      for (const [name, f] of Object.entries(r.facts)) {
        expect(f.sourceUrl, `${r.id}.${name}`).toMatch(/^https:\/\/(pmaymis|pmay-urban|pgportal)\.gov\.in\//);
        expect(f.locator.length).toBeGreaterThan(5);
        expect(f.quote.length).toBeLessThanOrEqual(125);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.publishedOn === null ? f.publishedBasis : f.publishedOn).toBeTruthy();
      }
    }
  });
  it('states the official 21-day and 30-day figures only through verified facts', () => {
    const g = evaluateRecord(byId('cpgrams-grievance'), NOW);
    const a = evaluateRecord(byId('cpgrams-appeal'), NOW);
    expect(g.timelines.redressalDays).toMatchObject({ shown: true, days: 21 });
    expect(a.timelines.appealFilingDays).toMatchObject({ shown: true, days: 30 });
    expect(a.timelines.appealDisposalDays).toMatchObject({ shown: true, days: 30 });
    expect(byId('cpgrams-grievance').facts.timeLimit.value).toMatch(/21 days/);
    expect(byId('cpgrams-appeal').facts.appealFilingWindow.value).toMatch(/30 days/);
  });
  it('no timeline is recorded for ULB, district, State or portal levels', () => {
    for (const id of ['pmay-u2-ulb-implementing-agency', 'pmay-u2-district-level', 'pmay-u2-state-mission', 'pmay-u2-portal-grievance']) {
      expect(byId(id).timelines).toEqual({});
    }
  });
  it('district level is recorded as unverified, not as an official step', () => {
    const v = evaluateRecord(byId('pmay-u2-district-level'), NOW);
    expect(v.gaps[0].topic).toMatch(/district-level/);
    expect(v.gaps[0].status).toBe('unverified');
  });
  it('MoHUA appellate officer is an unverified gap and the nodal page records no housing entry', () => {
    const v = evaluateRecord(byId('cpgrams-appeal'), NOW);
    expect(v.gaps.map((g) => g.topic).join('|')).toMatch(/Nodal Appellate Authority for the Ministry of Housing/);
    expect(NODAL_APPEAL_PAGE.housingEntryFound).toBe(false);
  });
  it('contact conflicts between official pages are flagged in the record', () => {
    const p = byId('pmay-u2-portal-grievance');
    expect(p.facts.helpdeskEmails.value).toMatch(/differ between pages/);
    expect(p.facts.helpdeskPhones.value).toMatch(/Confirm the number/);
    expect(p.facts.postalAddress.value).toMatch(/different address/);
  });
  it('the 2021 edition is legacy and kept out of current levels', () => {
    const g = listLevels(GRIEVANCE_RECORDS, NOW);
    expect(g.legacy.map((l) => l.id)).toEqual(['pmay-u-2021-grievance-legacy']);
    expect(g.current.map((l) => l.id)).not.toContain('pmay-u-2021-grievance-legacy');
    expect(g.current.map((l) => l.level)).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it('everything turns stale after 90 days instead of staying current', () => {
    const g = listLevels(GRIEVANCE_RECORDS, at('2027-03-10'));
    expect(g.current).toEqual([]);
    expect(g.needsAttention.length).toBe(6);
    expect(evaluateRecord(byId('cpgrams-grievance'), at('2027-03-10')).timelines.redressalDays.shown).toBe(false);
  });
});

describe('escalation path', () => {
  it('labels the order as a suggestion, not official', () => {
    const p = escalationPath(GRIEVANCE_RECORDS, ESCALATION_ORDER, NOW);
    expect(p.official).toBe(false);
    expect(p.orderBasis).toBe('civic_help_setu_suggestion_not_official');
    expect(p.steps.map((s) => s.id)).toEqual(ESCALATION_ORDER.levels);
    expect(p.steps.every((s) => s.status === 'partly_verified' || s.status === 'verified')).toBe(true);
    expect(escalationPath([], ESCALATION_ORDER, NOW).steps[0]).toMatchObject({ missing: true, status: 'unverified' });
  });
});

describe('indicative guidance', () => {
  it('compares days with the verified 21-day limit', () => {
    const late = escalationGuidance(GRIEVANCE_RECORDS, { stage: 'grievance_lodged_no_reply', daysSince: 30 }, NOW);
    expect(late.notes[0]).toMatch(/More than the official 21 days.*Director of Public Grievances/);
    const early = escalationGuidance(GRIEVANCE_RECORDS, { stage: 'grievance_lodged_no_reply', daysSince: 10 }, NOW);
    expect(early.notes[0]).toMatch(/11 day\(s\) remain/);
    expect(late.decision).toBe('none');
  });
  it('compares days with the 30-day appeal window and does not guess for late appeals', () => {
    const late = escalationGuidance(GRIEVANCE_RECORDS, { stage: 'grievance_closed_not_satisfied', daysSince: 45 }, NOW);
    expect(late.notes[0]).toMatch(/do not say whether a late appeal is accepted \(unverified\)/);
    const ok = escalationGuidance(GRIEVANCE_RECORDS, { stage: 'grievance_closed_not_satisfied', daysSince: 5 }, NOW);
    expect(ok.notes[0]).toMatch(/within 30 days.*25 day\(s\) remain/);
  });
  it('withholds the deadline when the source is stale', () => {
    const g = escalationGuidance(GRIEVANCE_RECORDS, { stage: 'grievance_lodged_no_reply', daysSince: 30 }, at('2027-03-10'));
    expect(g.notes[0]).toMatch(/could not be verified, so no deadline is shown/);
  });
  it('says no ULB time limit exists in the sources for application stages', () => {
    const g = escalationGuidance(GRIEVANCE_RECORDS, { stage: 'application_rejected' }, NOW);
    expect(g.notes.join(' ')).toMatch(/No official time limit/);
    expect(g.levels.map((l) => l.id)).toContain('pmay-u2-ulb-implementing-agency');
  });
  it('rejects extra answers, bad stages, bad day counts and identifier-like input', () => {
    expect(() => escalationGuidance(GRIEVANCE_RECORDS, { stage: 'appeal_filed', aadhaar: '1' }, NOW)).toThrow(/not accepted/);
    expect(() => escalationGuidance(GRIEVANCE_RECORDS, { stage: 'x' }, NOW)).toThrow(/stage/);
    expect(() => escalationGuidance(GRIEVANCE_RECORDS, { stage: 'appeal_filed', daysSince: -1 }, NOW)).toThrow(/daysSince/);
    expect(() => escalationGuidance(GRIEVANCE_RECORDS, { stage: 'appeal_filed', daysSince: 2.5 }, NOW)).toThrow(/daysSince/);
    expect(() => escalationGuidance(GRIEVANCE_RECORDS, { stage: 'appeal_filed', daysSince: '9876543210' }, NOW)).toThrow(/daysSince/);
    expect(() => escalationGuidance(GRIEVANCE_RECORDS, null, NOW)).toThrow();
  });
});

describe('change detection and printable guide', () => {
  it('lists changes including timelines and requires a higher version', () => {
    const a = base();
    const b = { ...base(), version: 2, timelines: { replyDays: { days: 14, factKey: 'reply', basis: 'official' } } };
    const d = diffRecords(a, b);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes.map((c) => c.field)).toEqual(['timelines']);
    expect(() => diffRecords(a, { ...a })).toThrow(/higher version/);
    expect(() => diffRecords(a, { ...b, id: 'other' })).toThrow(/same id/);
  });
  it('prints provenance, unverified gaps, safety lines and the checklist', () => {
    const text = printableGuide(GRIEVANCE_RECORDS, ESCALATION_ORDER, NOW, { safetyNotes: SAFETY_NOTES, referenceChecklist: REFERENCE_CHECKLIST }).join('\n');
    expect(text).toMatch(/Safety: Civic Help Setu never asks for Aadhaar/);
    expect(text).toMatch(/civic help setu suggestion not official/);
    expect(text).toMatch(/UNVERIFIED - the Nodal Appellate Authority for the Ministry of Housing/);
    expect(text).toMatch(/OM para 6, PDF page 4/);
    expect(text).toMatch(/LEGACY document, not current/);
    expect(text).toMatch(/Before escalating, note down/);
  });
});
