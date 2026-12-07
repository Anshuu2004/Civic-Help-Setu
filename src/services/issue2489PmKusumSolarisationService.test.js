import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  componentSummary,
  diffRecords,
  evaluateRecord,
  listRecords,
  printableGuide,
  splitCost,
} from './issue2489PmKusumSolarisationService.js';
import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { KUSUM_RECORDS, SAFETY_WARNINGS, BENEFIT_TYPES, SPLIT_RULES, CROSS_REFERENCES } from '../data/issue2489PmKusumSolarisationData.js';
import { ASSET_SCHEME_RECORDS } from '../data/issue2465AssetEligibilityData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const HOSTS = ['icssr.org', 'sansad.in'];
const byId = (id) => KUSUM_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 5 records with 40 sourced facts', () => {
    expect(KUSUM_RECORDS).toHaveLength(5);
    expect(KUSUM_RECORDS.flatMap((r) => Object.values(r.facts))).toHaveLength(40);
    expect(new Set(KUSUM_RECORDS.map((r) => r.id)).size).toBe(5);
  });
  it('every fact has an official source, locator, quote of at most 25 words, verified date and a date or basis', () => {
    for (const r of KUSUM_RECORDS) {
      for (const [k, f] of Object.entries(r.facts)) {
        expect(evaluateSupportFact(f, TODAY, { extraHosts: HOSTS }).shown, `${r.id}.${k}`).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
  });
  it('all records are pending review, use a defined benefit type and never show an open window', () => {
    for (const r of KUSUM_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.windowStatus).toBe('not_announced');
      expect(evaluateRecord(r, TODAY).application.windowStatus).toBe('not_announced');
      expect(JSON.stringify(r.application)).not.toMatch(/https?:\/\//);
    }
  });
  it('labels each component with the right benefit type and never as a guaranteed free item', () => {
    expect(byId('kusum-a-decentralised-plants').benefitType).toBe('income');
    expect(byId('kusum-b-standalone-pumps').benefitType).toBe('subsidy');
    expect(byId('kusum-c-individual-pump-solarisation').benefitType).toBe('subsidy');
    expect(byId('kusum-c-feeder-level-solarisation').benefitType).toBe('service');
    for (const r of KUSUM_RECORDS) expect(evaluateRecord(r, TODAY).guaranteedFree).toBe(false);
    expect(SAFETY_WARNINGS[0]).toMatch(/not a guaranteed free pump/);
  });
  it('states the printed percentages and amounts as printed', () => {
    const b = byId('kusum-b-standalone-pumps').facts;
    expect(b.centralShare.value).toMatch(/30% of the benchmark cost.*50%/);
    expect(b.farmerShare.value).toMatch(/40%.*20%/);
    expect(b.farmerShare.value).toMatch(/loan is repayable/);
    expect(b.noStateShare.value).toMatch(/70%/);
    expect(byId('kusum-c-feeder-level-solarisation').facts.centralShare.value).toMatch(/Rs 1\.05 crore per MW/);
    expect(byId('kusum-a-decentralised-plants').facts.incentiveGoesToDiscom.value).toMatch(/not a grant to the farmer/);
  });
  it('records that targets differ by source instead of picking one', () => {
    const f = byId('kusum-scheme-status-and-targets').facts;
    expect(f.targetsOriginal.value).toMatch(/17\.50 lakh/);
    expect(f.targetsFaq2022.value).toMatch(/20 lakh/);
    expect(f.targetsAnnex2024.value).toMatch(/14\.00 lakh/);
    expect(f.targetsAnnex2024.value).toMatch(/not a promise of a pump/);
  });
  it('points to the #2465 entry instead of repeating it, and has no personal-data fields', () => {
    expect(ASSET_SCHEME_RECORDS.map((r) => r.id)).toContain(CROSS_REFERENCES.questionnaire.recordId);
    expect(KUSUM_RECORDS.map((r) => r.id)).not.toContain('pm-kusum-component-b-solar-pump');
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    const keys = new Set(KUSUM_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
  });
});

describe('programme status and freshness', () => {
  it('is inside the stated period on 2026-12-07 and shown as current', () => {
    for (const r of KUSUM_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
      expect(v.showAsCurrent).toBe(true);
      expect(v.withheld).toHaveLength(0);
    }
  });
  it('is withheld as stale on day 91 and not current', () => {
    expect(evaluateRecord(byId('kusum-b-standalone-pumps'), at('2027-03-07')).showAsCurrent).toBe(true);
    const v = evaluateRecord(byId('kusum-b-standalone-pumps'), at('2027-03-08'));
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
  });
  it('after 31 March 2027 with no continuation source it is not current', () => {
    const v = evaluateRecord(byId('kusum-b-standalone-pumps'), at('2027-04-02'), { maxVerificationAgeDays: 400 });
    expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(v.showAsCurrent).toBe(false);
  });
  it('without the Parliament host the Lok Sabha facts (including the period fact) are withheld, never shown on a non-official source', () => {
    const v = evaluateRecord(byId('kusum-b-standalone-pumps'), TODAY, { extraHosts: ['icssr.org'] });
    expect(v.withheld.map((w) => w.field).sort()).toEqual(['period', 'stateShareMatters']);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
  });
  it('groups and filters by component', () => {
    expect(listRecords(KUSUM_RECORDS, TODAY).current).toHaveLength(5);
    expect(listRecords(KUSUM_RECORDS, TODAY, { component: 'A' }).current.map((v) => v.id)).toEqual(['kusum-a-decentralised-plants']);
    expect(listRecords(KUSUM_RECORDS, at('2027-03-08')).needsAttention).toHaveLength(5);
  });
});

describe('component summary', () => {
  it('has one row per component and no claim of a free pump', () => {
    const rows = componentSummary(KUSUM_RECORDS, TODAY);
    expect(rows.map((r) => r.component)).toEqual(['A', 'B', 'C-IPS', 'C-FLS']);
    expect(rows.every((r) => r.guaranteedFree === false)).toBe(true);
    expect(rows[1].farmerShare).toMatch(/40%/);
    expect(rows[0].earnings).toMatch(/25-year/);
  });
  it('shows nothing from withheld facts', () => {
    const rows = componentSummary(KUSUM_RECORDS, at('2027-03-08'));
    expect(rows.every((r) => r.centralShare === null && r.farmerShare === null && !r.showAsCurrent)).toBe(true);
  });
});

describe('cost split', () => {
  it('applies 30/30/40 with a typed cost', () => {
    const r = splitCost({ component: 'B', regionGroup: 'other', stateShare: 'state_30', costRupees: 100000 });
    expect(r.percent).toEqual({ central: 30, state: 30, farmer: 40 });
    expect(r.amountsRupees).toEqual({ central: 30000, state: 30000, farmer: 40000 });
    expect(r.bankFinanceNote).toMatch(/10% up front/);
    expect(r.disclaimer).toMatch(/Not a quote/);
  });
  it('applies 50/30/20 in listed areas and 30/0/70 with no State share', () => {
    expect(splitCost({ component: 'C-IPS', regionGroup: 'listed_special', stateShare: 'state_30' }).percent).toEqual({ central: 50, state: 30, farmer: 20 });
    const n = splitCost({ component: 'B', regionGroup: 'other', stateShare: 'no_state_share', costRupees: 200000 });
    expect(n.percent).toEqual({ central: 30, state: 0, farmer: 70 });
    expect(n.amountsRupees.farmer).toBe(140000);
    expect(n.bankFinanceNote).toMatch(/No bank-finance split is stated/);
  });
  it('does not guess a split the sources do not state', () => {
    const r = splitCost({ component: 'B', regionGroup: 'listed_special', stateShare: 'no_state_share' });
    expect(r.determined).toBe(false);
    expect(r.reason).toMatch(/do not state/);
    expect(SPLIT_RULES.listed_special.no_state_share).toBeNull();
  });
  it('asks for more when unsure', () => {
    expect(splitCost({ component: 'B', regionGroup: 'unsure', stateShare: 'state_30' }).determined).toBe(false);
    expect(splitCost({ component: 'B', regionGroup: 'other', stateShare: 'unsure' }).determined).toBe(false);
  });
  it('rejects components without a farmer split, bad inputs, extra fields and identifiers', () => {
    expect(() => splitCost({ component: 'A', regionGroup: 'other', stateShare: 'state_30' })).toThrow(/No farmer cost split applies to component A/);
    expect(() => splitCost({ component: 'C-FLS', regionGroup: 'other', stateShare: 'state_30' })).toThrow(/No farmer cost split/);
    expect(() => splitCost({ component: 'Z', regionGroup: 'other', stateShare: 'state_30' })).toThrow(/component must be one of/);
    expect(() => splitCost({ component: 'B', regionGroup: 'Bihar', stateShare: 'state_30' })).toThrow(/regionGroup must be one of/);
    expect(() => splitCost({ component: 'B', regionGroup: 'other', stateShare: 'maybe' })).toThrow(/stateShare must be one of/);
    expect(() => splitCost({ component: 'B', regionGroup: 'other', stateShare: 'state_30', costRupees: -1 })).toThrow(/costRupees/);
    expect(() => splitCost({ component: 'B', regionGroup: 'other', stateShare: 'state_30', costRupees: '5' })).toThrow(/costRupees/);
    expect(() => splitCost({ component: 'B', regionGroup: 'other', stateShare: 'state_30', aadhaar: '1234' })).toThrow(/not accepted: aadhaar/);
    expect(() => splitCost(undefined)).toThrow();
  });
});

describe('change detection and printable guide', () => {
  it('reuses the diff and flags a changed value for review', () => {
    const a = byId('kusum-b-standalone-pumps');
    const b = { ...a, version: 2, facts: { ...a.facts, centralShare: { ...a.facts.centralShare, value: 'Changed.' } } };
    const d = diffRecords(a, b);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes[0]).toMatchObject({ field: 'facts.centralShare', to: 'Changed.' });
    expect(() => diffRecords(a, a)).toThrow(/higher version/);
  });
  it('printable lines carry source, locator and dates, and say window not announced', () => {
    const lines = printableGuide(KUSUM_RECORDS, TODAY);
    expect(lines[0]).toMatch(/not a guaranteed free pump/);
    expect(lines.some((l) => l.includes('pmkusum.mnre.gov.in/assets/pdf/KUSUMguidelines.pdf') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
    expect(lines.filter((l) => l.includes('window status: not announced'))).toHaveLength(5);
  });
});
