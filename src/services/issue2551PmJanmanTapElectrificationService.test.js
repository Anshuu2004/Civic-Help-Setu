import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  convergenceRoute,
  evaluateRecord,
  evaluateSupportFact,
  listRecords,
  printableGuide,
  programmeProgressFacts,
} from './issue2551PmJanmanTapElectrificationService.js';
import { PM_JANMAN_RECORDS } from '../data/issue2551PmJanmanTapElectrificationData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => PM_JANMAN_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 6 unique pending_review records, every fact shown with provenance', () => {
    expect(PM_JANMAN_RECORDS).toHaveLength(6);
    expect(new Set(PM_JANMAN_RECORDS.map((r) => r.id)).size).toBe(6);
    let n = 0;
    for (const r of PM_JANMAN_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || Boolean(f.dateBasis)).toBe(true);
      }
    }
    expect(n).toBe(23);
  });
  it('mission scope and identification records are ended, never current', () => {
    for (const id of ['pm-janman-scope', 'pm-janman-identification-route']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
      expect(v.showAsCurrent).toBe(false);
    }
  });
  it('tap record continues only because of the cited JJM extension, and says so', () => {
    const v = evaluateRecord(byId('pm-janman-tap-water'), TODAY);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.CONTINUED);
    expect(v.programme.continuation.value).toContain('not a PM-JANMAN-specific extension');
  });
  it('no record shows an open application window', () => {
    for (const r of PM_JANMAN_RECORDS) expect(['open', 'accepting']).not.toContain(r.application.windowStatus);
  });
  it('states that no self-registration or universal form was found for household records', () => {
    for (const id of ['pm-janman-scope', 'pm-janman-identification-route', 'pm-janman-tap-water', 'pm-janman-grid-electrification', 'pm-janman-solar-offgrid']) {
      expect(byId(id).application.selfRegistration).toBe('not_found');
    }
  });
  it('official sources are on government hosts', () => {
    for (const r of PM_JANMAN_RECORDS) for (const f of Object.values(r.facts)) expect(new URL(f.sourceUrl).hostname).toMatch(/(^|\.)(tribal\.nic\.in|pib\.gov\.in)$/);
  });
  it('contains no personal phone numbers or email addresses', () => {
    const all = JSON.stringify(PM_JANMAN_RECORDS);
    expect(all).not.toMatch(/\b0\d{2}-?\d{8}\b/);
    expect(all).not.toMatch(/@gov\.in/);
  });
  it('withholds stale facts after 90 days', () => {
    const v = evaluateRecord(byId('pm-janman-solar-offgrid'), at('2027-04-01'));
    expect(v.facts).toHaveLength(0);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
  });
  it('groups records by what may be said about them', () => {
    const g = listRecords(PM_JANMAN_RECORDS, TODAY);
    expect(g.endedUnconfirmed.map((v) => v.id).sort()).toEqual(['pm-janman-identification-route', 'pm-janman-scope']);
    expect(g.current).toHaveLength(4);
  });
});

describe('convergenceRoute', () => {
  it('returns records and steps for tap and electricity', () => {
    const t = convergenceRoute(PM_JANMAN_RECORDS, { need: 'tap_water', connectionState: 'no_connection' }, TODAY);
    expect(t.records.map((r) => r.id)).toContain('pm-janman-tap-water');
    expect(t.deliveredBy).toMatch(/Jal Jeevan/);
    const e = convergenceRoute(PM_JANMAN_RECORDS, { need: 'electricity', connectionState: 'connection_not_working' }, TODAY);
    expect(e.records.map((r) => r.id)).toEqual(expect.arrayContaining(['pm-janman-grid-electrification', 'pm-janman-solar-offgrid']));
    expect(e.steps[0]).toMatch(/Report the fault/);
  });
  it('rejects extra keys and values outside the lists', () => {
    expect(() => convergenceRoute(PM_JANMAN_RECORDS, { need: 'tap_water', connectionState: 'no_connection', aadhaar: '1234' }, TODAY)).toThrow(/not accepted/);
    expect(() => convergenceRoute(PM_JANMAN_RECORDS, { need: 'x', connectionState: 'no_connection' }, TODAY)).toThrow();
    expect(() => convergenceRoute(PM_JANMAN_RECORDS, { need: 'tap_water', connectionState: 'free text' }, TODAY)).toThrow();
  });
  it('never claims eligibility', () => {
    const r = convergenceRoute(PM_JANMAN_RECORDS, { need: 'unsure_what_applies', connectionState: 'not_sure' }, TODAY);
    expect(r.disclaimer).toMatch(/not an eligibility decision/);
    expect(r.steps.join(' ')).not.toMatch(/you are eligible/i);
  });
});

describe('progress and printable guide', () => {
  it('labels counts as programme-level and hides them when stale', () => {
    const shown = programmeProgressFacts(PM_JANMAN_RECORDS, TODAY);
    expect(shown.length).toBeGreaterThanOrEqual(3);
    expect(shown.every((p) => p.shown && /Programme-level/.test(p.note))).toBe(true);
    expect(programmeProgressFacts(PM_JANMAN_RECORDS, at('2027-04-01')).every((p) => !p.shown && p.value === null)).toBe(true);
  });
  it('printable guide lists sources and withheld markers', () => {
    expect(printableGuide(PM_JANMAN_RECORDS, TODAY).some((l) => l.includes('tribal.nic.in'))).toBe(true);
    expect(printableGuide(PM_JANMAN_RECORDS, at('2027-04-01')).some((l) => l.includes('withheld'))).toBe(true);
  });
});
