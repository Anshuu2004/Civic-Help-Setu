import { describe, it, expect } from 'vitest';
import {
  OFFICE_LADDER,
  PROGRAMME_STATUS,
  UNIT_COST_PER_HA,
  contributionFor,
  evaluateRecord,
  evaluateSupportFact,
  individualActivityCapPerHa,
  listRecords,
  officeLadder,
  printableGuide,
} from './issue2561SoilWaterConservationService.js';
import { SOIL_WATER_RECORDS } from '../data/issue2561SoilWaterConservationData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => SOIL_WATER_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 6 unique pending_review records and every fact is shown with provenance', () => {
    expect(SOIL_WATER_RECORDS).toHaveLength(6);
    expect(new Set(SOIL_WATER_RECORDS.map((r) => r.id)).size).toBe(6);
    let n = 0;
    for (const r of SOIL_WATER_RECORDS) {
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
  it('official sources are on government hosts', () => {
    for (const r of SOIL_WATER_RECORDS) for (const f of Object.values(r.facts)) expect(new URL(f.sourceUrl).hostname).toMatch(/(^|\.)(dolr\.gov\.in|pmksy\.gov\.in|pib\.gov\.in)$/);
  });
  it('WDC records are shown as continued only on the PIB statement, with the caveat', () => {
    const v = evaluateRecord(byId('wdc-scheme-status'), TODAY);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.CONTINUED);
    expect(v.programme.continuation.value).toContain('No 2026-27 approval and no revised guidelines were read');
  });
  it('the MGNREGS convergence record is never current', () => {
    const v = evaluateRecord(byId('wdc-mgnregs-convergence-boundary'), TODAY);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(v.showAsCurrent).toBe(false);
  });
  it('states that no individual application form was found and shows no open window', () => {
    for (const r of SOIL_WATER_RECORDS) {
      expect(['open', 'accepting']).not.toContain(r.application.windowStatus);
      expect(r.application.selfRegistration === 'not_found' || r.application.selfRegistration === 'not_applicable').toBe(true);
    }
    expect(byId('wdc-eligible-works-and-unit-cost').application.note).toMatch(/no individual application form/);
  });
  it('quotes carry the numbers that the engine uses', () => {
    const f = byId('wdc-farmer-contribution').facts;
    expect(f.nrmContribution.quote).toMatch(/10%/);
    expect(f.smallMarginalScSt.quote).toMatch(/5%/);
    expect(f.livelihoodShare.quote).toMatch(/20 %/);
    expect(f.livelihoodShare.quote).toMatch(/10 %/);
    expect(byId('wdc-eligible-works-and-unit-cost').facts.unitCost.quote).toMatch(/22,000.*28,000/);
  });
  it('withholds stale facts after 90 days', () => {
    const v = evaluateRecord(byId('wdc-farmer-contribution'), at('2027-04-01'));
    expect(v.facts).toHaveLength(0);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(listRecords(SOIL_WATER_RECORDS, at('2027-04-01')).current).toHaveLength(0);
  });
  it('groups current and ended records', () => {
    const g = listRecords(SOIL_WATER_RECORDS, TODAY);
    expect(g.current).toHaveLength(5);
    expect(g.endedUnconfirmed.map((v) => v.id)).toEqual(['wdc-mgnregs-convergence-boundary']);
  });
});

describe('contributionFor', () => {
  it('returns printed percentages for each category', () => {
    const a = (activityKind, farmerCategory) => contributionFor(SOIL_WATER_RECORDS, { activityKind, farmerCategory }, TODAY).percentOfCost;
    expect(a('soil_and_water_conservation_works', 'general')).toBe(10);
    expect(a('soil_and_water_conservation_works', 'sc_st')).toBe(5);
    expect(a('soil_and_water_conservation_works', 'small_or_marginal_not_sc_st')).toBe(5);
    expect(a('individual_livelihood_activity', 'general')).toBe(20);
    expect(a('individual_livelihood_activity', 'sc_st')).toBe(10);
  });
  it('does not guess a share the text does not state', () => {
    const r = contributionFor(SOIL_WATER_RECORDS, { activityKind: 'individual_livelihood_activity', farmerCategory: 'small_or_marginal_not_sc_st' }, TODAY);
    expect(r.percentOfCost).toBeNull();
    expect(r.reason).toMatch(/do not state/);
  });
  it('adds a labelled arithmetic illustration only with a numeric estimate', () => {
    const r = contributionFor(SOIL_WATER_RECORDS, { activityKind: 'soil_and_water_conservation_works', farmerCategory: 'general', estimatedCostRupees: 60000 }, TODAY);
    expect(r.illustration.farmerShareRupees).toBe(6000);
    expect(r.illustration.note).toMatch(/illustration/i);
    expect(contributionFor(SOIL_WATER_RECORDS, { activityKind: 'soil_and_water_conservation_works', farmerCategory: 'general' }, TODAY).illustration).toBeUndefined();
  });
  it('rejects extra keys, bad values and negative amounts', () => {
    const ok = { activityKind: 'soil_and_water_conservation_works', farmerCategory: 'general' };
    expect(() => contributionFor(SOIL_WATER_RECORDS, { ...ok, aadhaar: '1' }, TODAY)).toThrow(/not accepted/);
    expect(() => contributionFor(SOIL_WATER_RECORDS, { ...ok, farmerCategory: 'rich' }, TODAY)).toThrow();
    expect(() => contributionFor(SOIL_WATER_RECORDS, { ...ok, activityKind: 'x' }, TODAY)).toThrow();
    expect(() => contributionFor(SOIL_WATER_RECORDS, { ...ok, estimatedCostRupees: -5 }, TODAY)).toThrow();
    expect(() => contributionFor(SOIL_WATER_RECORDS, { ...ok, estimatedCostRupees: '100' }, TODAY)).toThrow();
  });
  it('withholds the percentage when the source is stale', () => {
    const r = contributionFor(SOIL_WATER_RECORDS, { activityKind: 'soil_and_water_conservation_works', farmerCategory: 'general', estimatedCostRupees: 1000 }, at('2027-04-01'));
    expect(r.percentOfCost).toBeNull();
    expect(r.illustration).toBeUndefined();
    expect(r.source).toBeNull();
  });
});

describe('caps, offices and guide', () => {
  it('doubles the unit cost for the individual-activity cap', () => {
    expect(individualActivityCapPerHa('plain').projectMoneyCapPerHaRupees).toBe(44000);
    expect(individualActivityCapPerHa('hilly_or_difficult').projectMoneyCapPerHaRupees).toBe(56000);
    expect(UNIT_COST_PER_HA.plain).toBe(22000);
    expect(() => individualActivityCapPerHa('desert')).toThrow();
  });
  it('builds a four-level office ladder from shown facts', () => {
    const l = officeLadder(SOIL_WATER_RECORDS, TODAY);
    expect(l.levels.map((x) => x.level)).toEqual([1, 2, 3, 4]);
    expect(l.levels.every((x) => x.showAsCurrent && x.sourceUrl && x.quote)).toBe(true);
    expect(OFFICE_LADDER.every((x) => byId(x.recordId).facts[x.field])).toBe(true);
    expect(officeLadder(SOIL_WATER_RECORDS, at('2027-04-01')).withheld).toHaveLength(4);
  });
  it('never advises claiming a refund for self-started work', () => {
    expect(printableGuide(SOIL_WATER_RECORDS, TODAY)[0]).toMatch(/Do not start or pay for field works expecting a refund/);
  });
  it('printable guide lists sources and withheld markers', () => {
    expect(printableGuide(SOIL_WATER_RECORDS, TODAY).some((l) => l.includes('wdcpmksy.dolr.gov.in'))).toBe(true);
    expect(printableGuide(SOIL_WATER_RECORDS, at('2027-04-01')).some((l) => l.includes('withheld'))).toBe(true);
  });
});
