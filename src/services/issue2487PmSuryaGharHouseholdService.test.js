import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  applicationJourney,
  diffRecords,
  estimateCfa,
  evaluateRecord,
  listRecords,
  printableGuide,
  vendorChecklist,
} from './issue2487PmSuryaGharHouseholdService.js';
import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { SURYA_GHAR_RECORDS, SAFETY_WARNINGS, BENEFIT_TYPES, CFA_RATES, CROSS_REFERENCES } from '../data/issue2487PmSuryaGharHouseholdData.js';
import { ASSET_BENEFIT_RECORDS } from '../data/issue2439AssetBenefitData.js';
import { ASSET_SCHEME_RECORDS } from '../data/issue2465AssetEligibilityData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => SURYA_GHAR_RECORDS.find((r) => r.id === id);
const HOSTS = ['icssr.org', 'sansad.in'];

describe('researched records', () => {
  it('has 4 records with 29 sourced facts', () => {
    expect(SURYA_GHAR_RECORDS).toHaveLength(4);
    expect(new Set(SURYA_GHAR_RECORDS.map((r) => r.id)).size).toBe(4);
    expect(SURYA_GHAR_RECORDS.flatMap((r) => Object.values(r.facts))).toHaveLength(29);
  });
  it('every fact has an official source, locator, quote of at most 25 words, verified date and a date or basis', () => {
    for (const r of SURYA_GHAR_RECORDS) {
      for (const [k, f] of Object.entries(r.facts)) {
        expect(evaluateSupportFact(f, TODAY, { extraHosts: HOSTS }).shown, `${r.id}.${k}`).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
  });
  it('all records are pending review and use a defined benefit type', () => {
    for (const r of SURYA_GHAR_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('no record shows an open application window and none gives a registration link', () => {
    for (const r of SURYA_GHAR_RECORDS) {
      expect(r.application.windowStatus).toBe('not_announced');
      expect(evaluateRecord(r, TODAY).application.windowStatus).toBe('not_announced');
      expect(JSON.stringify(r.application)).not.toMatch(/https?:\/\//);
    }
  });
  it('states the printed amounts and limits as printed', () => {
    const benefit = byId('psg-household-cfa').facts.benefit.value;
    expect(benefit).toMatch(/Rs 30,000 per kWp/);
    expect(benefit).toMatch(/Rs 18,000/);
    expect(benefit).toMatch(/Nothing is paid beyond 3 kWp/);
    expect(byId('psg-application-journey').facts.activeLimit.value).toMatch(/1 crore active applications/);
    expect(byId('psg-grievance-and-status').facts.callCentre.value).toMatch(/15555/);
  });
  it('says the subsidy is not a free system, labels the loan as repayable and states no State amount', () => {
    expect(byId('psg-household-cfa').benefitType).toBe('subsidy');
    expect(byId('psg-household-cfa').facts.benefit.value).toMatch(/not a free system/);
    expect(byId('psg-household-cfa').facts.financing.value).toMatch(/repayable/);
    expect(byId('psg-household-cfa').facts.stateTopUp.value).toMatch(/no State amount is stated/);
  });
  it('points to the existing #2439 and #2465 records instead of repeating them', () => {
    expect(ASSET_BENEFIT_RECORDS.map((r) => r.id)).toContain(CROSS_REFERENCES.assetBenefitDirectory.recordId);
    expect(ASSET_SCHEME_RECORDS.map((r) => r.id)).toContain(CROSS_REFERENCES.eligibilityQuestionnaire.recordId);
    expect(SURYA_GHAR_RECORDS.map((r) => r.id)).not.toContain('pm-surya-ghar-rooftop-solar');
  });
  it('has anti-fraud warnings and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    const keys = new Set(SURYA_GHAR_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
});

describe('programme status and freshness', () => {
  it('is inside the approved period on 2026-12-07 and shown as current', () => {
    for (const r of SURYA_GHAR_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
      expect(v.showAsCurrent).toBe(true);
      expect(v.withheld).toHaveLength(0);
      expect(v.reviewed).toBe(false);
    }
  });
  it('is still shown on day 90 and withheld as stale on day 91', () => {
    expect(evaluateRecord(byId('psg-household-cfa'), at('2027-03-07')).showAsCurrent).toBe(true);
    const v = evaluateRecord(byId('psg-household-cfa'), at('2027-03-08'));
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('after the stated period ends with no continuation source, it is not current', () => {
    const v = evaluateRecord(byId('psg-household-cfa'), at('2027-04-02'), { maxVerificationAgeDays: 400 });
    expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(v.showAsCurrent).toBe(false);
    expect(v.programmeText).toMatch(/no official source read confirms/);
  });
  it('without the Parliament host the Lok Sabha facts are withheld, never shown on a non-official source', () => {
    const v = evaluateRecord(byId('psg-grievance-and-status'), TODAY, { extraHosts: ['icssr.org'] });
    expect(v.withheld.map((w) => w.field).sort()).toEqual(['callCentre', 'progress']);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
  });
  it('groups records and filters by topic', () => {
    const g = listRecords(SURYA_GHAR_RECORDS, TODAY);
    expect(g.current).toHaveLength(4);
    expect(listRecords(SURYA_GHAR_RECORDS, TODAY, { topic: 'vendor' }).current.map((v) => v.id)).toEqual(['psg-vendor-registration']);
    expect(listRecords(SURYA_GHAR_RECORDS, at('2027-03-08')).needsAttention).toHaveLength(4);
  });
});

describe('application journey and vendor checklist', () => {
  it('has seven numbered steps, all sourced while fresh, none saying the window is open', () => {
    const j = applicationJourney(SURYA_GHAR_RECORDS, TODAY);
    expect(j.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(j.every((s) => s.sourced && s.sourceUrl.startsWith('https://mnre.gov.in/'))).toBe(true);
    expect(JSON.stringify(j)).not.toMatch(/now open|accepting applications/i);
  });
  it('marks steps unsourced when the source is stale', () => {
    const j = applicationJourney(SURYA_GHAR_RECORDS, at('2027-03-08'));
    expect(j.every((s) => !s.sourced && s.withheld === 'stale')).toBe(true);
  });
  it('vendor questions appear only while their fact is shown', () => {
    expect(vendorChecklist(SURYA_GHAR_RECORDS, TODAY)).toHaveLength(4);
    expect(vendorChecklist(SURYA_GHAR_RECORDS, at('2027-03-08'))).toHaveLength(0);
  });
});

describe('illustrative estimate', () => {
  it('reproduces the guideline worked examples', () => {
    expect(estimateCfa({ capacityKWp: 1.5, region: 'other' }).amountRupees).toBe(45000);
    expect(estimateCfa({ capacityKWp: 2.5, region: 'other' }).amountRupees).toBe(69000);
    expect(estimateCfa({ capacityKWp: 6, region: 'other' }).amountRupees).toBe(78000);
  });
  it('caps at 3 kWp, notes it and uses the special-category rates', () => {
    const r = estimateCfa({ capacityKWp: 6, region: 'special_category' });
    expect(r.amountRupees).toBe(33000 * 2 + 19800);
    expect(r.capacityCountedKWp).toBe(3);
    expect(r.capNote).toMatch(/beyond 3 kWp/);
    expect(estimateCfa({ capacityKWp: 3, region: 'other' }).capNote).toBeNull();
  });
  it('gives both amounts when the region is unsure and always a disclaimer', () => {
    const r = estimateCfa({ capacityKWp: 3, region: 'unsure' });
    expect(r.amountRupees).toBeNull();
    expect(r.rangeRupees).toEqual({ standard: 78000, specialCategory: 85800 });
    expect(r.disclaimer).toMatch(/not an eligibility decision|Not an eligibility decision/i);
    expect(CFA_RATES.specialCategoryStates).toContain('Sikkim');
  });
  it('rejects bad capacity, unknown region, extra fields and identifiers', () => {
    expect(() => estimateCfa({ capacityKWp: '3', region: 'other' })).toThrow(/capacityKWp/);
    expect(() => estimateCfa({ capacityKWp: 0.1, region: 'other' })).toThrow(/capacityKWp/);
    expect(() => estimateCfa({ capacityKWp: NaN, region: 'other' })).toThrow(/capacityKWp/);
    expect(() => estimateCfa({ capacityKWp: 2, region: 'Gujarat' })).toThrow(/region must be one of/);
    expect(() => estimateCfa({ capacityKWp: 2, region: 'other', consumerNumber: '123456' })).toThrow(/not accepted: consumerNumber/);
    expect(() => estimateCfa(undefined)).toThrow();
  });
});

describe('change detection and printable guide', () => {
  it('reuses the #2346 diff and flags a changed value for human review', () => {
    const a = byId('psg-household-cfa');
    const b = { ...a, version: 2, facts: { ...a.facts, benefit: { ...a.facts.benefit, value: 'Changed.' } } };
    const d = diffRecords(a, b);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes[0]).toMatchObject({ field: 'facts.benefit', to: 'Changed.' });
    expect(() => diffRecords(a, a)).toThrow(/higher version/);
  });
  it('printable lines carry source, locator and dates, and say window not announced', () => {
    const lines = printableGuide(SURYA_GHAR_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    expect(lines.some((l) => l.includes('mnre.gov.in/static/uploads/2025/07/') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
    expect(lines.filter((l) => l.includes('window status: not announced'))).toHaveLength(4);
    expect(lines.join('\n')).toMatch(/Awaiting maintainer review/);
  });
});
