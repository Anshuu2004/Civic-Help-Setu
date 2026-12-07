import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  evaluateProgrammeStatus,
  evaluateRecord,
  evaluateSupportFact,
  indicativeMatches,
  ivfIncentiveAtRate,
  listByAudience,
  printableGuide,
  sexSortedSemenAssistance,
} from './issue2506RashtriyaGokulMissionService.js';
import { BENEFIT_TYPES, NOT_READ, PROGRAMME_NOTES, RGM_RECORDS, SAFETY_WARNINGS } from '../data/issue2506RashtriyaGokulMissionData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => RGM_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 6 records: 4 farmer-facing and 2 institution-only', () => {
    expect(RGM_RECORDS).toHaveLength(6);
    expect(RGM_RECORDS.filter((r) => r.audience === 'farmer')).toHaveLength(4);
    expect(RGM_RECORDS.filter((r) => r.audience === 'institution').map((r) => r.id).sort()).toEqual(['rgm-heifer-rearing-centres', 'rgm-semen-stations-implementation']);
    expect(new Set(RGM_RECORDS.map((r) => r.id)).size).toBe(6);
  });
  it('every fact has an official source, locator, short quote, 2026-12-07 verification and a date or basis', () => {
    let n = 0;
    const all = [...RGM_RECORDS.flatMap((r) => Object.values(r.facts)), ...PROGRAMME_NOTES];
    for (const f of all) {
      n += 1;
      expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
      expect(f.lastVerifiedOn).toBe('2026-12-07');
      expect(f.quote.split(/\s+/).length).toBeLessThanOrEqual(25);
      expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
    }
    expect(n).toBe(36);
  });
  it('all records are pending review, use allowed benefit types and show no open window', () => {
    for (const r of RGM_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.status).toBe('not_announced');
      expect(r.application.selfRegistration).toBe('not_found');
    }
  });
  it('notes the assured-pregnancy wording of the sex-sorted semen assistance', () => {
    expect(byId('rgm-sex-sorted-semen').facts.assuredPregnancyBasis.value).toMatch(/may depend on a confirmed pregnancy/);
    expect(byId('rgm-sex-sorted-semen').facts.assuredPregnancyBasis.publishedOn).toBe('2025-08-19');
  });
  it('labels the loan as repayable and the services/infrastructure by the right type', () => {
    expect(byId('rgm-interest-subvention-ivf-heifers').benefitType).toBe('loan');
    expect(byId('rgm-interest-subvention-ivf-heifers').facts.benefit.value).toMatch(/repayable/);
    expect(byId('rgm-naip-doorstep-ai').benefitType).toBe('service');
    expect(byId('rgm-heifer-rearing-centres').application.route).toBe('agency_mediated');
  });
  it('states the printed amounts only as printed', () => {
    expect(byId('rgm-sex-sorted-semen').facts.assistance.value).toMatch(/up to 50%/);
    expect(byId('rgm-sex-sorted-semen').facts.assistance.value).toMatch(/does not state the price per dose/);
    expect(byId('rgm-interest-subvention-ivf-heifers').facts.eligibility.value).toMatch(/up to 6 heifers/);
    expect(byId('rgm-ivf-pregnancy-incentive').facts.incentive.value).toMatch(/Rs 5000 per assured pregnancy/);
    expect(byId('rgm-interest-subvention-ivf-heifers').facts.recall.value).toMatch(/inconsistent/);
  });
  it('has anti-fraud warnings, a not-read list that names the veterinary contacts gap, and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/not a person's Aadhaar/);
    expect(NOT_READ.join(' ')).toMatch(/veterinary contact/);
    const keys = new Set(RGM_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
});

describe('programme status on 2026-12-07', () => {
  it('the approved period ended 2026-03-31; the 4 Aug 2026 Lok Sabha answer is the only continuation source', () => {
    for (const r of RGM_RECORDS) {
      const s = evaluateProgrammeStatus(r, TODAY);
      expect(s.status).toBe(PROGRAMME_STATUS.CONTINUED);
      expect(s.continuation.publishedOn).toBe('2026-08-04');
    }
    expect(evaluateRecord(byId('rgm-sex-sorted-semen'), TODAY).programmeText).toMatch(/Revised guidelines were not read/);
  });
  it('without the continuation source the record is not current', () => {
    const r = { ...byId('rgm-sex-sorted-semen'), programme: { ...byId('rgm-sex-sorted-semen').programme, continuation: null } };
    const v = evaluateRecord(r, TODAY);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(v.showAsCurrent).toBe(false);
  });
  it('shows stale and withholds facts after the 90-day limit', () => {
    const v = evaluateRecord(byId('rgm-naip-doorstep-ai'), at('2027-03-08'));
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(evaluateRecord(byId('rgm-naip-doorstep-ai'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
});

describe('farmer-facing versus infrastructure', () => {
  it('keeps the two groups apart', () => {
    const g = listByAudience(RGM_RECORDS, TODAY);
    expect(g.farmerFacing.map((v) => v.id)).toEqual([
      'rgm-naip-doorstep-ai', 'rgm-sex-sorted-semen', 'rgm-ivf-pregnancy-incentive', 'rgm-interest-subvention-ivf-heifers',
    ]);
    expect(g.infrastructure.map((v) => v.id)).toEqual(['rgm-heifer-rearing-centres', 'rgm-semen-stations-implementation']);
    expect(g.farmerFacing.every((v) => v.audience === 'farmer')).toBe(true);
  });
});

describe('sex-sorted semen illustration', () => {
  it('works out the most the 50% assistance could be', () => {
    expect(sexSortedSemenAssistance({ costPerDoseRupees: 400, doses: 3 })).toMatchObject({ totalCost: 1200, assistanceAtMost: 600, farmerPaysAtLeast: 600, assistancePercentCeiling: 50 });
  });
  it('keeps whole paise and adds up', () => {
    const r = sexSortedSemenAssistance({ costPerDoseRupees: 333.33, doses: 1 });
    expect(Math.round((r.assistanceAtMost + r.farmerPaysAtLeast) * 100)).toBe(33333);
  });
  it('says it is an illustration', () => {
    expect(sexSortedSemenAssistance({ costPerDoseRupees: 1, doses: 1 }).disclaimer).toMatch(/does not state the price per dose/);
  });
  it('rejects bad input', () => {
    expect(() => sexSortedSemenAssistance({ costPerDoseRupees: 0, doses: 1 })).toThrow();
    expect(() => sexSortedSemenAssistance({ costPerDoseRupees: 'x', doses: 1 })).toThrow();
    expect(() => sexSortedSemenAssistance({ costPerDoseRupees: 100, doses: 0 })).toThrow();
    expect(() => sexSortedSemenAssistance({ costPerDoseRupees: 100, doses: 1.5 })).toThrow();
  });
});

describe('IVF incentive at the stated rate', () => {
  it('multiplies the stated Rs 5000 by the count and says it is not an entitlement', () => {
    const r = ivfIncentiveAtRate({ assuredPregnancies: 3 });
    expect(r).toMatchObject({ statedRatePerPregnancy: 5000, amountAtStatedRate: 15000 });
    expect(r.disclaimer).toMatch(/not an entitlement/);
    expect(ivfIncentiveAtRate({ assuredPregnancies: 0 }).amountAtStatedRate).toBe(0);
  });
  it('rejects bad counts', () => {
    expect(() => ivfIncentiveAtRate({ assuredPregnancies: -1 })).toThrow();
    expect(() => ivfIncentiveAtRate({ assuredPregnancies: 1.5 })).toThrow();
    expect(() => ivfIncentiveAtRate({ assuredPregnancies: 20000 })).toThrow();
  });
});

describe('indicative flow', () => {
  it('accepts only a need from a fixed list', () => {
    const out = indicativeMatches(RGM_RECORDS, { need: 'infrastructure' });
    expect(out.filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id)).toEqual(['rgm-heifer-rearing-centres', 'rgm-semen-stations-implementation']);
    expect(JSON.stringify(out)).not.toMatch(/eligible"/);
    expect(indicativeMatches(RGM_RECORDS, { need: 'loan' }).filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id)).toEqual(['rgm-interest-subvention-ivf-heifers']);
  });
  it('rejects extra fields, free text and identifiers', () => {
    expect(() => indicativeMatches([], { need: 'ivf', aadhaar: '123412341234' })).toThrow(/not accepted: aadhaar/);
    expect(() => indicativeMatches([], { need: '9876543210' })).toThrow(/need must be one of/);
    expect(() => indicativeMatches([], undefined)).toThrow();
  });
});

describe('printable guide', () => {
  it('tags the audience, carries source and dates and lists what was not read', () => {
    const lines = printableGuide(RGM_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    expect(lines.some((l) => l.startsWith('- [institution] RGM: heifer rearing centres'))).toBe(true);
    expect(lines.some((l) => l.includes('dahd.gov.in/static/uploads') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
    expect(lines.filter((l) => l.startsWith('Not read:'))).toHaveLength(NOT_READ.length);
    expect(lines.filter((l) => l.startsWith('Programme note:'))).toHaveLength(PROGRAMME_NOTES.length);
  });
});
