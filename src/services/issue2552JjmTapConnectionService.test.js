import { describe, it, expect } from 'vitest';
import {
  ESCALATION_LADDER,
  PROGRAMME_STATUS,
  contributionRule,
  escalationLadder,
  evaluateRecord,
  evaluateSupportFact,
  listRecords,
  printableGuide,
  recordsForIssue,
} from './issue2552JjmTapConnectionService.js';
import { JJM_RECORDS } from '../data/issue2552JjmTapConnectionData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');
const byId = (id) => JJM_RECORDS.find((r) => r.id === id);

describe('researched records', () => {
  it('has 6 unique pending_review records, every fact shown with provenance', () => {
    expect(JJM_RECORDS).toHaveLength(6);
    expect(new Set(JJM_RECORDS.map((r) => r.id)).size).toBe(6);
    let n = 0;
    for (const r of JJM_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.publishedOn !== null || Boolean(f.dateBasis)).toBe(true);
      }
    }
    expect(n).toBe(26);
  });
  it('official sources are on government hosts', () => {
    for (const r of JJM_RECORDS) for (const f of Object.values(r.facts)) expect(new URL(f.sourceUrl).hostname).toMatch(/(^|\.)(jaljeevanmission\.gov\.in|pib\.gov\.in)$/);
  });
  it('2026-confirmed records are current; 2019-only records are never current', () => {
    for (const id of ['jjm-programme-status', 'jjm-household-tap-service', 'jjm-gram-panchayat-vwsc-role']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
      expect(v.showAsCurrent).toBe(true);
    }
    for (const id of ['jjm-community-contribution', 'jjm-water-quality-testing', 'jjm-complaint-escalation']) {
      const v = evaluateRecord(byId(id), TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
      expect(v.showAsCurrent).toBe(false);
    }
  });
  it('is a service and never an open application window', () => {
    for (const r of JJM_RECORDS) {
      expect(r.benefitType).toBe('service');
      expect(['open', 'accepting']).not.toContain(r.application.windowStatus);
    }
    expect(byId('jjm-household-tap-service').facts.definition.value).toContain('not money or an asset');
  });
  it('gives no phone number, email or toll-free number', () => {
    const all = JSON.stringify(JJM_RECORDS);
    expect(all).not.toMatch(/\b1800[- ]?\d/);
    expect(all).not.toMatch(/\b011-\d/);
    expect(all).not.toMatch(/@gov/);
  });
  it('withholds stale facts after 90 days and the programme becomes stale', () => {
    const v = evaluateRecord(byId('jjm-programme-status'), at('2027-04-01'));
    expect(v.facts).toHaveLength(0);
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(listRecords(JJM_RECORDS, at('2027-04-01')).current).toHaveLength(0);
  });
  it('groups current and ended records', () => {
    const g = listRecords(JJM_RECORDS, TODAY);
    expect(g.current).toHaveLength(3);
    expect(g.endedUnconfirmed).toHaveLength(3);
  });
});

describe('recordsForIssue and escalationLadder', () => {
  it('finds records for each issue and rejects free text', () => {
    expect(recordsForIssue(JJM_RECORDS, 'water_quality_concern', TODAY).map((v) => v.id)).toContain('jjm-water-quality-testing');
    expect(recordsForIssue(JJM_RECORDS, 'contribution_demand', TODAY).map((v) => v.id)).toContain('jjm-community-contribution');
    expect(() => recordsForIssue(JJM_RECORDS, 'my aadhaar is 1234', TODAY)).toThrow();
  });
  it('builds a four-level ladder with sources, flagged as 2019-based where needed', () => {
    const l = escalationLadder(JJM_RECORDS, 'tap_not_working', TODAY);
    expect(l.levels.map((x) => x.level)).toEqual([1, 2, 3, 4]);
    expect(l.levels[0].showAsCurrent).toBe(true);
    expect(l.levels[1].showAsCurrent).toBe(false);
    expect(l.levels.every((x) => x.sourceUrl && x.quote)).toBe(true);
    expect(l.disclaimer).toMatch(/not an official complaint procedure/);
    expect(ESCALATION_LADDER.every((x) => byId(x.recordId).facts[x.field])).toBe(true);
  });
  it('adds a register tip for contribution demands only', () => {
    expect(escalationLadder(JJM_RECORDS, 'contribution_demand', TODAY).tips.join(' ')).toMatch(/register/);
    expect(escalationLadder(JJM_RECORDS, 'tap_not_working', TODAY).tips.join(' ')).not.toMatch(/register/);
  });
  it('withholds ladder levels when facts are stale', () => {
    const l = escalationLadder(JJM_RECORDS, 'tap_not_working', at('2027-04-01'));
    expect(l.levels).toHaveLength(0);
    expect(l.withheld).toHaveLength(4);
  });
});

describe('contributionRule', () => {
  it('returns 5 or 10 percent with the not-current caveat', () => {
    const a = contributionRule(JJM_RECORDS, 'hilly_forest_ne_himalayan_or_majority_sc_st', TODAY);
    const b = contributionRule(JJM_RECORDS, 'other', TODAY);
    expect(a.percentOfCapitalCost).toBe(5);
    expect(b.percentOfCapitalCost).toBe(10);
    for (const x of [a, b]) {
      expect(x.showAsCurrent).toBe(false);
      expect(x.caveat).toMatch(/could not be read/);
      expect(x.source.quote).toMatch(/5% of the capital cost/);
    }
  });
  it('returns no percentage when the fact is stale and rejects other villages kinds', () => {
    expect(contributionRule(JJM_RECORDS, 'other', at('2027-04-01')).percentOfCapitalCost).toBeNull();
    expect(() => contributionRule(JJM_RECORDS, 'rich', TODAY)).toThrow();
  });
});

describe('printable guide', () => {
  it('lists sources and withheld markers', () => {
    expect(printableGuide(JJM_RECORDS, TODAY).some((l) => l.includes('jaljeevanmission.gov.in'))).toBe(true);
    expect(printableGuide(JJM_RECORDS, at('2027-04-01')).some((l) => l.includes('withheld'))).toBe(true);
  });
});
