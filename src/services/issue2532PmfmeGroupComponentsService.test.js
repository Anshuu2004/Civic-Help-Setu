import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  evaluateProgrammeStatus,
  evaluateRecord,
  evaluateSupportFact,
  indicativeMatches,
  listRecords,
  printableGuide,
} from './issue2532PmfmeGroupComponentsService.js';
import { PMFME_GROUP_RECORDS, SAFETY_WARNINGS, BENEFIT_TYPES } from '../data/issue2532PmfmeGroupComponentsData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => PMFME_GROUP_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 4 distinct component records, all pending_review', () => {
    expect(PMFME_GROUP_RECORDS).toHaveLength(4);
    expect(new Set(PMFME_GROUP_RECORDS.map((r) => r.id)).size).toBe(4);
    for (const r of PMFME_GROUP_RECORDS) expect(r.reviewStatus).toBe('pending_review');
  });
  it('every fact has an official source, locator, quote of 25 words or fewer and last-verified date', () => {
    let n = 0;
    for (const r of PMFME_GROUP_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(/^https:\/\/(pmfme\.mofpi\.gov\.in|www\.mofpi\.gov\.in|www\.pib\.gov\.in)\//.test(f.sourceUrl)).toBe(true);
      }
    }
    expect(n).toBe(35);
  });
  it('keeps the benefit type of each component honest', () => {
    expect(byId('pmfme-common-infrastructure').benefitType).toBe('credit-linked-grant');
    expect(byId('pmfme-common-incubation-centres').benefitType).toBe('shared-facility');
    expect(byId('pmfme-branding-marketing').benefitType).toBe('grant');
    for (const r of PMFME_GROUP_RECORDS) expect(BENEFIT_TYPES[r.benefitType]).toBeTruthy();
  });
  it('states the ceilings and caps read from the official text', () => {
    const infra = byId('pmfme-common-infrastructure').facts;
    expect(infra.benefitAndCeiling.value).toMatch(/35%.*Rs 3 crore/);
    expect(infra.proposalRoute.value).toMatch(/Rs 10 lakh/);
    expect(byId('pmfme-branding-marketing').facts.amount.value).toMatch(/50%/);
    expect(byId('pmfme-branding-marketing').facts.turnoverRule.value).toMatch(/Rs 5 crore/);
  });
});

describe('programme status', () => {
  it('shows every record as period ended, continuation unconfirmed, on 2026-12-07', () => {
    for (const r of PMFME_GROUP_RECORDS) {
      expect(evaluateProgrammeStatus(r, TODAY).status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    }
  });
  it('never shows any record as current or as an open application window', () => {
    for (const r of PMFME_GROUP_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.showAsCurrent).toBe(false);
      expect(v.applicationOpen).toBe(false);
      expect(v.reviewed).toBe(false);
    }
    const g = listRecords(PMFME_GROUP_RECORDS, TODAY);
    expect(g.current).toHaveLength(0);
    expect(g.endedUnconfirmed).toHaveLength(4);
  });
  it('is in the approved period when the period end is still ahead', () => {
    const later = { ...PMFME_GROUP_RECORDS[0], programme: { ...PMFME_GROUP_RECORDS[0].programme, periodEndsOn: '2027-03-31' } };
    expect(evaluateProgrammeStatus(later, TODAY).status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
  });
  it('turns stale when facts are older than the freshness limit', () => {
    const v = evaluateRecord(PMFME_GROUP_RECORDS[0], at('2028-01-01'));
    expect(v.showAsCurrent).toBe(false);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
  });
  it('withholds a fact with no quote', () => {
    const rec = { ...PMFME_GROUP_RECORDS[0], facts: { bad: { ...PMFME_GROUP_RECORDS[0].facts.whoCanApply, quote: '' } } };
    const v = evaluateRecord(rec, TODAY);
    expect(v.facts).toHaveLength(0);
    expect(v.withheld[0].notes).toContain('missing_quote');
  });
});

describe('listing and indicative flow', () => {
  it('filters by component and audience', () => {
    expect(listRecords(PMFME_GROUP_RECORDS, TODAY, { component: 'branding_marketing' }).endedUnconfirmed).toHaveLength(1);
    expect(listRecords(PMFME_GROUP_RECORDS, TODAY, { audience: 'spv' }).endedUnconfirmed).toHaveLength(1);
  });
  it('returns may_be_relevant, never eligible', () => {
    const out = indicativeMatches(PMFME_GROUP_RECORDS, { applicant: 'fpo', component: 'common_infrastructure' });
    expect(out.find((o) => o.id === 'pmfme-common-infrastructure').relevance).toBe('may_be_relevant');
    expect(JSON.stringify(out)).not.toMatch(/eligible"/);
  });
  it('rejects free text and unknown keys so identifiers cannot be entered', () => {
    expect(() => indicativeMatches(PMFME_GROUP_RECORDS, { applicant: 'fpo', component: 'capacity_building', aadhaar: '1' })).toThrow(/not accepted/);
    expect(() => indicativeMatches(PMFME_GROUP_RECORDS, { applicant: '123456789012', component: 'capacity_building' })).toThrow();
  });
});

describe('safety and printable guide', () => {
  it('warns about fees, OTPs and sensitive data', () => {
    const t = SAFETY_WARNINGS.join(' ');
    expect(t).toMatch(/OTP/);
    expect(t).toMatch(/Aadhaar/);
    expect(t).toMatch(/money/);
  });
  it('prints sources and says awaiting review', () => {
    const lines = printableGuide(PMFME_GROUP_RECORDS, TODAY).join('\n');
    expect(lines).toMatch(/Awaiting maintainer review/);
    expect(lines).toMatch(/verified 2026-12-07/);
    expect(lines).toMatch(/period of the guidelines read has ended/);
  });
});
