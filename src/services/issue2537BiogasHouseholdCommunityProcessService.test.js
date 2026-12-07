import { describe, it, expect } from 'vitest';
import {
  HOUSEHOLD_JOURNEY,
  PROGRAMME_STATUS,
  evaluateRecord,
  evaluateSupportFact,
  householdJourney,
  listRecords,
  printableGuide,
  recordsForStage,
  routeBySize,
  warrantyWindow,
} from './issue2537BiogasHouseholdCommunityProcessService.js';
import { BIOGAS_PROCESS_RECORDS, SAFETY_WARNINGS } from '../data/issue2537BiogasHouseholdCommunityProcessData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => BIOGAS_PROCESS_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 6 unique records and every fact is complete and shown on 2026-12-07', () => {
    expect(BIOGAS_PROCESS_RECORDS).toHaveLength(6);
    expect(new Set(BIOGAS_PROCESS_RECORDS.map((r) => r.id)).size).toBe(6);
    let n = 0;
    for (const r of BIOGAS_PROCESS_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.sourceUrl.startsWith('https://biogas.mnre.gov.in/')).toBe(true);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || Boolean(f.dateBasis)).toBe(true);
      }
    }
    expect(n).toBe(29);
  });
  it('never shows a Phase-I record as current or as an open window', () => {
    for (const r of BIOGAS_PROCESS_RECORDS.filter((x) => x.programme.periodEndsOn)) {
      const v = evaluateRecord(r, TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
      expect(v.showAsCurrent).toBe(false);
    }
    for (const r of BIOGAS_PROCESS_RECORDS) expect(['open', 'accepting']).not.toContain(r.application.windowStatus);
  });
  it('groups ended records separately from current ones', () => {
    const g = listRecords(BIOGAS_PROCESS_RECORDS, TODAY);
    expect(g.endedUnconfirmed).toHaveLength(5);
    expect(g.current.map((v) => v.id)).toEqual(['biogas-programme-help-desk']);
  });
  it('withholds stale facts after 90 days', () => {
    const late = at('2027-04-01');
    const v = evaluateRecord(byId('biogas-household-apply'), late);
    expect(v.facts).toHaveLength(0);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
  });
  it('does not state a beneficiary share or amount the guideline does not give', () => {
    const c = byId('biogas-household-subsidy-payment').facts.contribution.value;
    expect(c).toContain('do not fix the beneficiary share');
    for (const r of BIOGAS_PROCESS_RECORDS) for (const f of Object.values(r.facts)) expect(f.value).not.toMatch(/Rs\.? ?\d/);
  });
  it('help desk record carries an institutional address only, no personal phone number', () => {
    for (const f of Object.values(byId('biogas-programme-help-desk').facts)) expect(f.value).not.toMatch(/\d{3}-?\d{7,8}/);
  });
});

describe('householdJourney', () => {
  it('returns 8 numbered steps with sources and warnings', () => {
    const j = householdJourney(BIOGAS_PROCESS_RECORDS, TODAY);
    expect(j.steps.map((s) => s.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(j.steps.every((s) => s.sourceUrl && s.quote && s.lastVerifiedOn)).toBe(true);
    expect(j.warnings).toBe(SAFETY_WARNINGS);
    expect(HOUSEHOLD_JOURNEY.every((s) => byId(s.recordId)?.facts[s.field])).toBe(true);
  });
  it('marks phase-I steps as not current', () => {
    const j = householdJourney(BIOGAS_PROCESS_RECORDS, TODAY);
    expect(j.steps.find((s) => s.step === 2).showAsCurrent).toBe(false);
  });
  it('omits steps whose facts are stale and reports them as withheld', () => {
    const j = householdJourney(BIOGAS_PROCESS_RECORDS, at('2027-04-01'));
    expect(j.steps).toHaveLength(0);
    expect(j.withheld).toHaveLength(8);
  });
});

describe('routing and helpers', () => {
  it('routes by plant size and rejects non-numbers', () => {
    expect(routeBySize(2).category).toBe('household_small_plant');
    expect(routeBySize(25).category).toBe('household_small_plant');
    expect(routeBySize(25.5).category).toBe('community_or_farm_medium_plant');
    expect(routeBySize(2500).category).toBe('community_or_farm_medium_plant');
    expect(routeBySize(2501).category).toBe('outside_biogas_programme_size_range');
    expect(() => routeBySize('Aadhaar 1234')).toThrow();
    expect(() => routeBySize(0)).toThrow();
    expect(() => routeBySize(NaN)).toThrow();
  });
  it('never uses the word eligible as a verdict', () => {
    for (const n of [1, 30, 3000]) expect(JSON.stringify(routeBySize(n))).not.toMatch(/you (are|may be) eligible/i);
  });
  it('warranty window is five years inclusive', () => {
    expect(warrantyWindow(0).insideFiveYearWarranty).toBe(true);
    expect(warrantyWindow(5).insideFiveYearWarranty).toBe(true);
    expect(warrantyWindow(5.1).insideFiveYearWarranty).toBe(false);
    expect(() => warrantyWindow(-1)).toThrow();
    expect(() => warrantyWindow('3')).toThrow();
  });
  it('finds records by stage', () => {
    expect(recordsForStage(BIOGAS_PROCESS_RECORDS, 'complaint').map((r) => r.id)).toEqual(['biogas-programme-help-desk']);
    expect(() => recordsForStage(BIOGAS_PROCESS_RECORDS, 'x')).toThrow();
  });
  it('printable guide includes sources and withheld markers', () => {
    const lines = printableGuide(BIOGAS_PROCESS_RECORDS, TODAY);
    expect(lines[0]).toContain('2026-12-07');
    expect(lines.some((l) => l.includes('biogas.mnre.gov.in'))).toBe(true);
    expect(printableGuide(BIOGAS_PROCESS_RECORDS, at('2027-04-01')).some((l) => l.includes('withheld'))).toBe(true);
  });
});
