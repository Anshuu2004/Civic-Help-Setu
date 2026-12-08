import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  checkCattleUnitCap,
  evaluateProgrammeStatus,
  evaluateRecord,
  evaluateSupportFact,
  indicativeMatches,
  listRecords,
  printableGuide,
  smallAnimalsToCattleUnits,
  splitPremium,
  stateGuide,
} from './issue2505LivestockInsuranceService.js';
import { BENEFIT_TYPES, LIVESTOCK_INSURANCE_RECORDS, NOT_READ, SAFETY_WARNINGS, STATES_AND_UTS } from '../data/issue2505LivestockInsuranceData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => LIVESTOCK_INSURANCE_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 4 records: 2 central and 2 state/UT', () => {
    expect(LIVESTOCK_INSURANCE_RECORDS).toHaveLength(4);
    expect(LIVESTOCK_INSURANCE_RECORDS.filter((r) => r.scope === 'central')).toHaveLength(2);
    expect(LIVESTOCK_INSURANCE_RECORDS.filter((r) => r.scope === 'state').map((r) => r.state).sort()).toEqual(['Puducherry', 'Tamil Nadu']);
  });
  it('every fact has an official source, locator, short quote, 2026-12-07 verification and a date or basis', () => {
    let n = 0;
    for (const r of LIVESTOCK_INSURANCE_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    expect(n).toBe(25);
  });
  it('all records are pending review, use allowed benefit types and show no open application window', () => {
    for (const r of LIVESTOCK_INSURANCE_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.status).toBe('not_announced');
      expect(r.application.selfRegistration).toBe('not_found');
    }
  });
  it('states the farmer share and caps only as printed', () => {
    const c = byId('lis-central-premium-subsidy');
    expect(c.facts.farmerShare.value).toMatch(/15%/);
    expect(c.facts.subsidyCap.value).toMatch(/10 cattle units.*5 cattle units/);
    expect(c.facts.governmentShare.value).toMatch(/60:40.*90:10.*100% Centre/);
    expect(byId('lis-puducherry-ut').facts.share.value).toMatch(/Centre 85%, State nil, farmer 15%/);
  });
  it('flags the old 20-50% shares as out of date and says the premium ceilings are not a State rate', () => {
    expect(byId('lis-central-2024-simplification').facts.oldShares.value).toMatch(/OLD rates/);
    expect(byId('lis-central-premium-subsidy').facts.premiumCeiling.value).toMatch(/ceilings.*not the rate in a given State/);
  });
  it('does not reproduce the stale Tamil Nadu rates', () => {
    const v = JSON.stringify(byId('lis-tamil-nadu-ratesheet-2023-24'));
    expect(v).toMatch(/NOT reproduced/);
    expect(v).not.toMatch(/1\.7|4\.49|1\.98/);
  });
  it('has anti-fraud warnings, a not-read list and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/Nobody can promise that a claim will be settled/);
    expect(NOT_READ.length).toBeGreaterThanOrEqual(4);
    const keys = new Set(LIVESTOCK_INSURANCE_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
});

describe('programme status on 2026-12-07', () => {
  it('central and Puducherry records have no stated period and are shown without a period claim', () => {
    for (const id of ['lis-central-premium-subsidy', 'lis-puducherry-ut']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.NO_PERIOD);
      expect(v.facts.length).toBeGreaterThan(0);
      expect(v.withheld).toHaveLength(0);
    }
  });
  it('the Tamil Nadu 2023-24 sheet is an ended period and never current', () => {
    const v = evaluateRecord(byId('lis-tamil-nadu-ratesheet-2023-24'), TODAY);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(v.showAsCurrent).toBe(false);
    const g = listRecords(LIVESTOCK_INSURANCE_RECORDS, TODAY);
    expect(g.endedUnconfirmed.map((x) => x.id)).toEqual(['lis-tamil-nadu-ratesheet-2023-24']);
    expect(g.current).toHaveLength(3);
  });
  it('shows stale and withholds facts after the 90-day limit', () => {
    const v = evaluateRecord(byId('lis-central-premium-subsidy'), at('2027-03-08'));
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(evaluateRecord(byId('lis-central-premium-subsidy'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
  it('a record with an invalid period end is unverified', () => {
    expect(evaluateProgrammeStatus({ ...byId('lis-puducherry-ut'), programme: { periodEndsOn: '2026-02-30' } }, TODAY).status).toBe(PROGRAMME_STATUS.UNVERIFIED);
  });
});

describe('premium split', () => {
  it('splits 1000 rupees 15% farmer, then 60:40 of the rest in a normal State', () => {
    expect(splitPremium({ premiumRupees: 1000, region: 'normal' })).toMatchObject({ farmerShare: 150, centralShare: 510, stateShare: 340 });
  });
  it('uses 90:10 for Himalayan/North-Eastern States and 100% Centre for a UT', () => {
    expect(splitPremium({ premiumRupees: 1000, region: 'ner_himalayan' })).toMatchObject({ farmerShare: 150, centralShare: 765, stateShare: 85 });
    expect(splitPremium({ premiumRupees: 1000, region: 'ut' })).toMatchObject({ farmerShare: 150, centralShare: 850, stateShare: 0 });
  });
  it('parts always add up to the premium, including odd paise', () => {
    for (const p of [33.33, 101.01, 777.77, 1234.56]) {
      const s = splitPremium({ premiumRupees: p, region: 'normal' });
      expect(Math.round((s.farmerShare + s.centralShare + s.stateShare) * 100)).toBe(Math.round(p * 100));
    }
  });
  it('is labelled as an illustration, not a quote', () => {
    expect(splitPremium({ premiumRupees: 500, region: 'ut' }).disclaimer).toMatch(/not a quote/);
  });
  it('rejects bad input and unknown regions', () => {
    expect(() => splitPremium({ premiumRupees: 0, region: 'normal' })).toThrow(/positive/);
    expect(() => splitPremium({ premiumRupees: -5, region: 'normal' })).toThrow();
    expect(() => splitPremium({ premiumRupees: 'abc', region: 'normal' })).toThrow();
    expect(() => splitPremium({ premiumRupees: 1e9, region: 'normal' })).toThrow();
    expect(() => splitPremium({ premiumRupees: 100, region: 'Kerala' })).toThrow(/region must be one of/);
  });
});

describe('cattle unit cap', () => {
  it('uses 10 units for standard animals and 5 for pig and rabbit', () => {
    expect(checkCattleUnitCap({ cattleUnits: 10, speciesGroup: 'standard' })).toMatchObject({ cap: 10, withinSubsidyCap: true, extra: 0 });
    expect(checkCattleUnitCap({ cattleUnits: 6, speciesGroup: 'pig_rabbit' })).toMatchObject({ cap: 5, withinSubsidyCap: false, extra: 1 });
    expect(checkCattleUnitCap({ cattleUnits: 12, speciesGroup: 'standard' }).message).toMatch(/full premium for the extra animals/);
  });
  it('converts small animals at 10 per cattle unit', () => {
    expect(smallAnimalsToCattleUnits(100)).toBe(10);
    expect(smallAnimalsToCattleUnits(5)).toBe(0.5);
  });
  it('rejects bad input', () => {
    expect(() => checkCattleUnitCap({ cattleUnits: -1, speciesGroup: 'standard' })).toThrow();
    expect(() => checkCattleUnitCap({ cattleUnits: 3, speciesGroup: 'cow' })).toThrow(/speciesGroup/);
    expect(() => smallAnimalsToCattleUnits(2.5)).toThrow();
    expect(() => smallAnimalsToCattleUnits('x')).toThrow();
  });
});

describe('state-wise guide', () => {
  it('lists 36 States/UTs', () => {
    expect(STATES_AND_UTS).toHaveLength(36);
    expect(new Set(STATES_AND_UTS).size).toBe(36);
  });
  it('returns the Puducherry record when one was read', () => {
    const g = stateGuide('Puducherry', TODAY);
    expect(g.stateRecordStatus).toBe('state_record_read');
    expect(g.stateRecords.map((r) => r.id)).toEqual(['lis-puducherry-ut']);
    expect(g.central).toHaveLength(2);
  });
  it('says no state record was read for other States and does not borrow figures', () => {
    const g = stateGuide('Kerala', TODAY);
    expect(g.stateRecordStatus).toBe('no_state_record_read');
    expect(g.stateRecords).toHaveLength(0);
    expect(g.advice).toMatch(/No State notification was read/);
  });
  it('shows the stale Tamil Nadu sheet as not current', () => {
    const g = stateGuide('Tamil Nadu', TODAY);
    expect(g.stateRecords[0].showAsCurrent).toBe(false);
  });
  it('rejects unknown places', () => {
    expect(() => stateGuide('Atlantis', TODAY)).toThrow(/36 States/);
  });
});

describe('indicative flow', () => {
  it('accepts only a need from a fixed list', () => {
    const out = indicativeMatches(LIVESTOCK_INSURANCE_RECORDS, { need: 'tagging' });
    expect(out.filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id)).toEqual(['lis-central-premium-subsidy', 'lis-central-2024-simplification']);
    expect(JSON.stringify(out)).not.toMatch(/eligible"/);
  });
  it('rejects extra fields, free text and identifiers', () => {
    expect(() => indicativeMatches([], { need: 'tagging', aadhaar: '123412341234' })).toThrow(/not accepted: aadhaar/);
    expect(() => indicativeMatches([], { need: '9876543210' })).toThrow(/need must be one of/);
    expect(() => indicativeMatches([], undefined)).toThrow();
  });
});

describe('printable guide', () => {
  it('carries source, locator and dates, labels the window and lists what was not read', () => {
    const lines = printableGuide(LIVESTOCK_INSURANCE_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    expect(lines.some((l) => l.includes('application window: not_announced'))).toBe(true);
    expect(lines.some((l) => l.includes('dahd.gov.in/static/uploads') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
    const tn = lines.find((l) => l.startsWith('- Livestock Insurance in Tamil Nadu'));
    expect(tn).toMatch(/no official source read confirms it continues/);
    expect(lines.filter((l) => l.startsWith('Not read:'))).toHaveLength(NOT_READ.length);
  });
});
