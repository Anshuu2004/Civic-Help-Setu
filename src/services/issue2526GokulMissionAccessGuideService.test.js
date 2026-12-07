import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  costView,
  evaluateProgrammeStatus,
  evaluateRecord,
  evaluateSupportFact,
  indicativeMatches,
  journeyFor,
  printableGuide,
  stateAccessGuide,
} from './issue2526GokulMissionAccessGuideService.js';
import { ACCESS_RECORDS, BENEFIT_TYPES, NOT_READ, PROGRAMME_NOTES, SAFETY_WARNINGS, SERVICES, STATES_AND_UTS } from '../data/issue2526GokulMissionAccessGuideData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => ACCESS_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 8 records: 4 central and 4 state-level', () => {
    expect(ACCESS_RECORDS).toHaveLength(8);
    expect(ACCESS_RECORDS.filter((r) => r.scope === 'central')).toHaveLength(4);
    expect(ACCESS_RECORDS.filter((r) => r.scope === 'state')).toHaveLength(4);
    expect(new Set(ACCESS_RECORDS.map((r) => r.id)).size).toBe(8);
  });
  it('every fact has an official source, locator, short quote, 2026-12-07 verification and a date or basis', () => {
    let n = 0;
    const all = [...ACCESS_RECORDS.flatMap((r) => Object.values(r.facts)), ...PROGRAMME_NOTES];
    for (const f of all) {
      n += 1;
      expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
      expect(f.lastVerifiedOn).toBe('2026-12-07');
      expect(f.quote.split(/\s+/).length).toBeLessThanOrEqual(25);
      expect(f.publishedOn !== null || f.dateBasis.length > 10).toBe(true);
    }
    expect(n).toBe(32);
  });
  it('all records are pending review, use allowed benefit types and show no open window', () => {
    for (const r of ACCESS_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(Object.keys(BENEFIT_TYPES)).toContain(r.benefitType);
      expect(r.application.status).toBe('not_announced');
      expect(r.application.selfRegistration).toBe('not_found');
    }
  });
  it('contains no telephone number, email or invented contact anywhere', () => {
    const text = JSON.stringify([ACCESS_RECORDS, NOT_READ, SAFETY_WARNINGS]);
    expect(text).not.toMatch(/\b\d{10}\b/);
    expect(text).not.toMatch(/\b1800[\s-]?\d/);
    expect(text).not.toMatch(/@[a-z0-9-]+\.[a-z]/i);
    expect(NOT_READ.join(' ')).toMatch(/no telephone number or address is given/);
  });
  it('flags the free-AI versus may-collect-cost ambiguity instead of resolving it', () => {
    expect(byId('rgm26-what-farmers-pay').facts.maitriMayCharge.value).toMatch(/sits uneasily with "free AI"/);
    expect(byId('rgm26-what-farmers-pay').facts.doorstepFree.value).toMatch(/free of cost/);
  });
  it('states printed amounts only as printed', () => {
    expect(byId('rgm26-maitri-training').facts.support.value).toMatch(/Rs 31,000.*Rs 50,000/);
    expect(byId('rgm26-what-farmers-pay').facts.ivfIncentive.value).toMatch(/Rs 5,000 is provided for every assured pregnancy|Rs 5,000 is provided/);
    expect(byId('rgm26-what-farmers-pay').facts.sexSortedSemen.value).toMatch(/up to 50%.*assured-pregnancy basis/);
    expect(byId('rgm26-what-farmers-pay').facts.loan.value).toMatch(/repayable/);
  });
  it('has anti-fraud warnings and no personal-data fields', () => {
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/OTP/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/does not collect Aadhaar/);
    const keys = new Set(ACCESS_RECORDS.flatMap((r) => [...Object.keys(r), ...Object.keys(r.application)]));
    for (const k of keys) expect(k).not.toMatch(/aadhaar|aadhar|otp|password|account|phone|email|mobile/i);
  });
});

describe('programme status on 2026-12-07', () => {
  it('the approved period ended 2026-03-31; the 4 Aug 2026 Lok Sabha answer is the only continuation source', () => {
    for (const r of ACCESS_RECORDS) {
      const s = evaluateProgrammeStatus(r, TODAY);
      expect(s.status).toBe(PROGRAMME_STATUS.CONTINUED);
      expect(s.continuation.publishedOn).toBe('2026-08-04');
    }
  });
  it('without the continuation source a record is not current', () => {
    const r = byId('rgm26-ai-access-points');
    const v = evaluateRecord({ ...r, programme: { ...r.programme, continuation: null } }, TODAY);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(v.showAsCurrent).toBe(false);
  });
  it('shows stale and withholds facts after the 90-day limit', () => {
    const v = evaluateRecord(byId('rgm26-ai-access-points'), at('2027-03-08'));
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
    expect(v.facts).toHaveLength(0);
    expect(evaluateRecord(byId('rgm26-ai-access-points'), at('2027-03-07')).showAsCurrent).toBe(true);
  });
});

describe('cost view', () => {
  it('returns the sourced cost facts and a caution for each service', () => {
    for (const s of SERVICES) {
      const v = costView(s, TODAY);
      expect(v.facts.length).toBeGreaterThan(0);
      expect(v.caution.length).toBeGreaterThan(20);
      expect(v.facts.every((f) => f.sourceUrl.startsWith('https://') && f.lastVerifiedOn === '2026-12-07')).toBe(true);
    }
    expect(costView('doorstep-ai', TODAY).facts.map((f) => f.field)).toEqual(['doorstepFree', 'technicianIncentive', 'maitriMayCharge']);
    expect(costView('heifer-loan', TODAY).benefitType).toBe('subsidy');
  });
  it('withholds facts when stale', () => {
    expect(costView('doorstep-ai', at('2027-03-08')).facts).toHaveLength(0);
  });
  it('rejects unknown services', () => {
    expect(() => costView('free-cow', TODAY)).toThrow(/service must be one of/);
  });
});

describe('journeys', () => {
  it('are numbered, tied to records or marked not read, and never promise a result', () => {
    for (const s of SERVICES) {
      const steps = journeyFor(s);
      expect(steps.map((x) => x.step)).toEqual(steps.map((_, i) => i + 1));
      expect(steps.filter((x) => x.basis !== 'not_read').every((x) => ACCESS_RECORDS.some((r) => r.id === x.basis))).toBe(true);
      expect(steps.map((x) => x.text).join(' ')).not.toMatch(/guarantee|will be paid|you will receive/);
    }
  });
  it('the AI journey warns to ask before paying, and the grievance step admits no number was read', () => {
    const t = journeyFor('doorstep-ai').map((x) => x.text).join(' ');
    expect(t).toMatch(/Ask before paying/);
    expect(t).toMatch(/No grievance phone number was read/);
  });
  it('returns copies and rejects unknown services', () => {
    journeyFor('doorstep-ai')[0].text = 'changed';
    expect(journeyFor('doorstep-ai')[0].text).not.toBe('changed');
    expect(() => journeyFor('x')).toThrow();
  });
});

describe('state access guide', () => {
  it('lists 36 States/UTs', () => {
    expect(STATES_AND_UTS).toHaveLength(36);
  });
  it('returns infrastructure on record for Tamil Nadu (own record and the sex-sorted stations)', () => {
    const g = stateAccessGuide('Tamil Nadu', TODAY);
    expect(g.stateRecordStatus).toBe('state_record_read');
    expect(g.stateRecords.map((r) => r.id).sort()).toEqual(['rgm26-sex-sorted-semen-stations', 'rgm26-state-tamil-nadu']);
    expect(g.contacts).toBe('not_read');
    expect(g.central).toHaveLength(4);
  });
  it('returns Bihar and Maharashtra records and one for Uttarakhand', () => {
    expect(stateAccessGuide('Bihar', TODAY).stateRecords.map((r) => r.id)).toEqual(['rgm26-state-bihar']);
    expect(stateAccessGuide('Maharashtra', TODAY).stateRecords.map((r) => r.id)).toEqual(['rgm26-state-maharashtra']);
    expect(stateAccessGuide('Uttarakhand', TODAY).stateRecords.map((r) => r.id)).toEqual(['rgm26-sex-sorted-semen-stations']);
  });
  it('says no record was read for other States without implying there is none', () => {
    const g = stateAccessGuide('Kerala', TODAY);
    expect(g.stateRecordStatus).toBe('no_state_record_read');
    expect(g.stateRecords).toHaveLength(0);
    expect(g.advice).toMatch(/does not mean there is none/);
  });
  it('rejects unknown places', () => {
    expect(() => stateAccessGuide('Atlantis', TODAY)).toThrow(/36 States/);
  });
});

describe('indicative flow and printable guide', () => {
  it('accepts only a need from a fixed list', () => {
    const out = indicativeMatches(ACCESS_RECORDS, { need: 'maitri-training' });
    expect(out.filter((o) => o.relevance === 'may_be_relevant').map((o) => o.id)).toEqual(['rgm26-maitri-training']);
    expect(() => indicativeMatches([], { need: 'cost', aadhaar: '123412341234' })).toThrow(/not accepted: aadhaar/);
    expect(() => indicativeMatches([], { need: '9876543210' })).toThrow(/need must be one of/);
    expect(() => indicativeMatches([], undefined)).toThrow();
    expect(JSON.stringify(indicativeMatches(ACCESS_RECORDS, { need: 'cost' }))).not.toMatch(/eligible"/);
  });
  it('carries sources, dates, the states and what was not read', () => {
    const lines = printableGuide(ACCESS_RECORDS, TODAY);
    expect(lines[0]).toMatch(/2026-12-07/);
    expect(lines.some((l) => l.includes('[Tamil Nadu]'))).toBe(true);
    expect(lines.some((l) => l.includes('dahd.gov.in/static/uploads') && l.includes('verified 2026-12-07') && l.includes('published not printed'))).toBe(true);
    expect(lines.some((l) => l.includes('published 2025-08-19'))).toBe(true);
    expect(lines.filter((l) => l.startsWith('Not read:'))).toHaveLength(NOT_READ.length);
    expect(lines.filter((l) => l.startsWith('Programme note:'))).toHaveLength(PROGRAMME_NOTES.length);
  });
});
