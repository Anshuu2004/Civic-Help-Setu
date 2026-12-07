import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  cfaTable,
  classifyPlantSize,
  diffRecords,
  evaluateRecord,
  listRecords,
  piaForState,
  printableGuide,
  routeFinder,
} from './issue2517NationalBioenergyBiogasService.js';
import { evaluateSupportFact } from './issue2535HandloomHandicraftSupportService.js';
import { BIOENERGY_RECORDS, STATE_PIAS, SAFETY_WARNINGS, BENEFIT_TYPES, CFA_TABLE_I } from '../data/issue2517NationalBioenergyBiogasData.js';
import { STATES } from '../data/issue2465AssetEligibilityData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => BIOENERGY_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 6 records, 42 sourced facts and 32 State agency rows', () => {
    expect(BIOENERGY_RECORDS).toHaveLength(6);
    expect(BIOENERGY_RECORDS.flatMap((r) => Object.values(r.facts))).toHaveLength(42);
    expect(STATE_PIAS).toHaveLength(32);
    expect(new Set(BIOENERGY_RECORDS.map((r) => r.id)).size).toBe(6);
  });
  it('every fact has an official source, locator, quote of at most 25 words, verified date and a date or basis', () => {
    for (const r of BIOENERGY_RECORDS) {
      for (const [k, f] of Object.entries(r.facts)) {
        expect(evaluateSupportFact(f, TODAY).shown, `${r.id}.${k}`).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
      }
    }
    for (const row of STATE_PIAS) expect(evaluateSupportFact({ ...row, value: row.agency }, TODAY).shown, row.state).toBe(true);
  });
  it('all records are pending review and use a defined benefit type', () => {
    for (const r of BIOENERGY_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
    }
  });
  it('no record shows an open window and none carries a registration link', () => {
    for (const r of BIOENERGY_RECORDS) {
      expect(['not_announced', 'closed']).toContain(r.application.windowStatus);
      expect(JSON.stringify(r.application)).not.toMatch(/https?:\/\//);
    }
    expect(byId('nbp-waste-to-energy-commercial').application.windowStatus).toBe('closed');
    expect(byId('nbp-waste-to-energy-commercial').facts.window.value).toMatch(/31 December 2025/);
  });
  it('states the printed amounts and rules as printed', () => {
    const h = byId('nbp-household-biogas').facts;
    expect(h.cfa.value).toMatch(/Rs 17,000.*70,400/);
    expect(h.cfa.value).toMatch(/Rs 9,800.*52,800/);
    expect(h.cfa.value).toMatch(/not a free plant/);
    expect(h.contribution.value).toMatch(/remaining balance/);
    expect(h.payment.value).toMatch(/A loan is repayable/);
    expect(h.applyRoute.value).toMatch(/does not guarantee a plant/);
    expect(h.priority.value).toMatch(/not a separate eligibility condition/);
    expect(h.turnKeyFee.value).toMatch(/not to prefabricated plants/);
    expect(byId('nbp-medium-community-biogas').facts.payment.value).toMatch(/reimbursement/);
    expect(byId('nbp-medium-community-biogas').facts.submission.value).toMatch(/not by the household/);
  });
  it('distinguishes household from commercial and from the new GOBARdhan scheme', () => {
    expect(byId('nbp-waste-to-energy-commercial').facts.boundary.value).toMatch(/A household or farm plant therefore does not apply here/);
    expect(byId('nbp-waste-to-energy-commercial').facts.cfa.value).toMatch(/not to a household/);
    expect(byId('nbp-gobardhan-cbg-scheme').name).toMatch(/not a household plant subsidy/);
    expect(byId('nbp-gobardhan-cbg-scheme').facts.capitalAssistance.value).toMatch(/not for a household plant/);
    expect(byId('nbp-gobardhan-cbg-scheme').facts.creditGuarantee.value).toMatch(/still repayable/);
  });
  it('the Table-I numbers in the facts match the table the engine exposes', () => {
    const v = byId('nbp-household-biogas').facts.cfa.value;
    for (const n of [...CFA_TABLE_I.rows.hilly_ne_island_sc_st, ...CFA_TABLE_I.rows.other]) {
      expect(v).toContain(n.toLocaleString('en-IN'));
    }
  });
  it('has anti-fraud warnings and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    const keys = new Set(BIOENERGY_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email/i);
    for (const row of STATE_PIAS) expect(Object.keys(row).join(' ')).not.toMatch(/phone|email|mobile/i);
  });
});

describe('programme status on 2026-12-07', () => {
  it('Phase-I records are period-ended and not shown as current', () => {
    for (const id of ['nbp-programme-status', 'nbp-household-biogas', 'nbp-medium-community-biogas', 'nbp-waste-to-energy-commercial']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.programme.status, id).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
      expect(v.showAsCurrent, id).toBe(false);
      expect(v.programmeText).toMatch(/no official source read confirms/);
      expect(v.withheld).toHaveLength(0);
    }
  });
  it('GOBARdhan is inside its stated period and the contact record has no period claim', () => {
    expect(evaluateRecord(byId('nbp-gobardhan-cbg-scheme'), TODAY).programme.status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
    expect(evaluateRecord(byId('nbp-state-pias-and-help'), TODAY).programme.status).toBe(PROGRAMME_STATUS.NO_PERIOD);
  });
  it('groups records so that only the new scheme and the contact record are current', () => {
    const g = listRecords(BIOENERGY_RECORDS, TODAY);
    expect(g.current.map((v) => v.id).sort()).toEqual(['nbp-gobardhan-cbg-scheme', 'nbp-state-pias-and-help']);
    expect(g.endedUnconfirmed).toHaveLength(4);
    expect(listRecords(BIOENERGY_RECORDS, TODAY, { scale: 'household_small_plant' }).endedUnconfirmed.map((v) => v.id)).toEqual(['nbp-household-biogas']);
  });
  it('a period-ended record stays not current even if a continuation source were stale or absent, and stale facts are withheld on day 91', () => {
    const v = evaluateRecord(byId('nbp-gobardhan-cbg-scheme'), at('2027-03-07'));
    expect(v.showAsCurrent).toBe(true);
    const s = evaluateRecord(byId('nbp-gobardhan-cbg-scheme'), at('2027-03-08'));
    expect(s.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(s.showAsCurrent).toBe(false);
    expect(s.facts).toHaveLength(0);
  });
});

describe('plant size and routes', () => {
  it('splits at 25 and 2500 cubic metres a day', () => {
    expect(classifyPlantSize(2)).toMatchObject({ route: 'household_small_plant', individualApplies: true });
    expect(classifyPlantSize(25).route).toBe('household_small_plant');
    expect(classifyPlantSize(25.5)).toMatchObject({ route: 'community_or_farm_medium_plant', individualApplies: false });
    expect(classifyPlantSize(2500).route).toBe('community_or_farm_medium_plant');
    expect(classifyPlantSize(2501).route).toBe('commercial_waste_to_energy');
    expect(classifyPlantSize(2).note).toMatch(/not an eligibility decision/);
  });
  it('rejects non-numbers, zero, negatives and huge values', () => {
    for (const bad of ['5', 0, -1, NaN, Infinity, 1000001, null, undefined]) expect(() => classifyPlantSize(bad)).toThrow(/m3PerDay/);
  });
  it('routeFinder shows the record, its not-current status and never says eligible', () => {
    const r = routeFinder(BIOENERGY_RECORDS, TODAY, 'household_small_plant');
    expect(r).toMatchObject({ recordId: 'nbp-household-biogas', showAsCurrent: false, programmeStatus: 'period_ended_continuation_unconfirmed', windowStatus: 'not_announced' });
    expect(JSON.stringify(r)).not.toMatch(/"eligible"/);
    expect(routeFinder(BIOENERGY_RECORDS, TODAY, 'commercial_waste_to_energy').windowStatus).toBe('closed');
    expect(routeFinder(BIOENERGY_RECORDS, TODAY, 'cbg_producer').showAsCurrent).toBe(true);
    expect(() => routeFinder(BIOENERGY_RECORDS, TODAY, 'someone@example.com')).toThrow(/scale must be one of/);
  });
});

describe('subsidy table and State agency', () => {
  it('shows the printed table with the band caveat and the ended-period note', () => {
    const t = cfaTable(BIOENERGY_RECORDS, TODAY);
    expect(t.shown).toBe(true);
    expect(t.rowsRupeesPerPlant.other[0]).toBe(9800);
    expect(t.rowsRupeesPerPlant.hilly_ne_island_sc_st[5]).toBe(70400);
    expect(t.bandCaveat).toMatch(/relabelled the size bands/);
    expect(t.programmeNote).toMatch(/ended on 31 March 2026/);
  });
  it('hides the table when the fact is stale', () => {
    expect(cfaTable(BIOENERGY_RECORDS, at('2027-03-08'))).toEqual({ shown: false, state: 'stale' });
  });
  it('gives the printed agency for a listed State and says so when none is printed', () => {
    expect(piaForState('Odisha').agencyAsPrinted).toMatch(/OREDA/);
    expect(piaForState('Jammu and Kashmir').listed).toBe(true);
    expect(piaForState('Delhi')).toMatchObject({ listed: false });
    expect(piaForState('Delhi').note).toMatch(/Biogas Division/);
    expect(STATES.filter((s) => piaForState(s).listed)).toHaveLength(32);
  });
  it('accepts only a listed State name', () => {
    expect(() => piaForState('Atlantis')).toThrow(/state must be one of/);
    expect(() => piaForState('9876543210')).toThrow();
  });
});

describe('change detection and printable guide', () => {
  it('reuses the diff and flags a changed value for review', () => {
    const a = byId('nbp-household-biogas');
    const b = { ...a, version: 2, facts: { ...a.facts, cfa: { ...a.facts.cfa, value: 'Changed.' } } };
    const d = diffRecords(a, b);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes[0]).toMatchObject({ field: 'facts.cfa', to: 'Changed.' });
    expect(() => diffRecords(a, a)).toThrow(/higher version/);
  });
  it('printable lines carry source, locator and dates and never call ended records current', () => {
    const lines = printableGuide(BIOENERGY_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    const household = lines.find((l) => l.startsWith('- Biogas Programme: subsidy for a small household'));
    expect(household).toMatch(/no official source read confirms it continues/);
    expect(household).toMatch(/Awaiting maintainer review/);
    expect(lines.some((l) => l.includes('biogas.mnre.gov.in/about-the-programmes') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
    expect(lines.some((l) => l.includes('window status: closed'))).toBe(true);
  });
});
