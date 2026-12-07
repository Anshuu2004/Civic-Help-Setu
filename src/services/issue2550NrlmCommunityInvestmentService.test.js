import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  amountsComparison,
  evaluateRecord,
  evaluateSupportFact,
  getTopic,
  indicativeMatches,
  isHistorical,
  listByTier,
  printableGuide,
} from './issue2550NrlmCommunityInvestmentService.js';
import { NRLM_COMMUNITY_RECORDS as RECORDS, OFFICIAL_LINKS, SAFETY_WARNINGS } from '../data/issue2550NrlmCommunityInvestmentData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');

describe('researched records', () => {
  it('has 5 distinct records, all pending_review', () => {
    expect(RECORDS).toHaveLength(5);
    expect(new Set(RECORDS.map((r) => r.id)).size).toBe(5);
    for (const r of RECORDS) expect(r.reviewStatus).toBe('pending_review');
  });
  it('every fact shows with an official source, locator, quote of 25 words or fewer and last-verified date', () => {
    let n = 0;
    for (const r of RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(/^https:\/\/(www\.pib\.gov\.in|psrlm\.punjab\.gov\.in|trlm\.tripura\.gov\.in)\//.test(f.sourceUrl)).toBe(true);
        if (f.publishedOn == null) expect(f.dateBasis).toMatch(/No date printed/);
      }
    }
    expect(n).toBe(39);
  });
  it('lists the unread central portal honestly', () => {
    expect(OFFICIAL_LINKS.filter((l) => !l.readOn20261207).map((l) => l.url)).toEqual(['https://nrlm.gov.in/']);
  });
});

describe('historical versus current amounts', () => {
  it('flags old amounts as historical and keeps them out of currentFacts', () => {
    const v = getTopic(RECORDS, 'funds_chain', TODAY);
    expect(v.historicalFacts.map((f) => f.field)).toContain('historicalCif');
    expect(v.currentFacts.map((f) => f.field)).not.toContain('historicalCif');
    expect(v.currentFacts.map((f) => f.field)).toContain('currentAmounts');
  });
  it('treats every fact that states an old amount or old criteria as historical', () => {
    const vrf = getTopic(RECORDS, 'vulnerability_fund', TODAY);
    expect(vrf.historicalFacts.map((f) => f.field)).toEqual(expect.arrayContaining(['amountHistorical', 'voAgeAndQuality']));
    const start = getTopic(RECORDS, 'start_up_fund', TODAY);
    expect(start.historicalFacts.map((f) => f.field)).toEqual(expect.arrayContaining(['voAmount', 'clfAmount']));
    expect(isHistorical({ value: 'HISTORICAL. x' })).toBe(true);
    expect(isHistorical({ value: 'x' })).toBe(false);
  });
  it('compares the dated PIB figure with the older note and says they disagree', () => {
    const c = amountsComparison(RECORDS, TODAY);
    expect(c.current.value).toMatch(/Rs 20,000 to Rs 30,000/);
    expect(c.current.publishedOn).toBe('2026-08-04');
    expect(c.historical.value).toMatch(/Rs 50,000 up to Rs 1,10,000/);
    expect(c.note).toMatch(/disagree/);
  });
  it('shows no VRF amount as current', () => {
    const vrf = getTopic(RECORDS, 'vulnerability_fund', TODAY);
    expect(vrf.currentFacts.some((f) => /1,50,000/.test(f.value))).toBe(false);
  });
});

describe('status rules', () => {
  it('shows the programme as running but never an open window or reviewed record', () => {
    for (const r of RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.NO_PERIOD);
      expect(v.showAsCurrent).toBe(true);
      expect(v.applicationOpen).toBe(false);
      expect(v.reviewed).toBe(false);
    }
  });
  it('turns stale when facts are old', () => {
    const v = evaluateRecord(RECORDS[0], at('2028-01-01'));
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
  });
  it('withholds a fact with no locator', () => {
    const rec = { ...RECORDS[0], facts: { operating: RECORDS[0].facts.operating, bad: { ...RECORDS[0].facts.cifIsLoan, locator: '' } } };
    const v = evaluateRecord(rec, TODAY);
    expect(v.withheld[0].notes).toContain('missing_locator');
  });
});

describe('lookup, indicative flow and print', () => {
  it('lists records by tier and rejects unknown tiers and topics', () => {
    expect(listByTier(RECORDS, TODAY, 'clf').length).toBeGreaterThanOrEqual(3);
    expect(listByTier(RECORDS, TODAY).length).toBe(5);
    expect(() => listByTier(RECORDS, TODAY, 'member')).toThrow();
    expect(() => getTopic(RECORDS, 'loan-for-me', TODAY)).toThrow();
  });
  it('returns may_be_relevant, never eligible, and rejects free text', () => {
    const out = indicativeMatches(RECORDS, { tier: 'vo', topic: 'vulnerability_fund' });
    expect(out.find((o) => o.id === 'nrlm-vo-vulnerability-reduction-fund').relevance).toBe('may_be_relevant');
    expect(JSON.stringify(out)).not.toMatch(/eligible"/);
    expect(() => indicativeMatches(RECORDS, { tier: 'vo', topic: 'start_up_fund', aadhaar: '1' })).toThrow(/not accepted/);
    expect(() => indicativeMatches(RECORDS, { tier: '123456789012', topic: 'start_up_fund' })).toThrow();
  });
  it('warns against agents, fees, personal-grant claims, OTPs and Aadhaar', () => {
    const t = SAFETY_WARNINGS.join(' ');
    expect(t).toMatch(/Do not pay agents/);
    expect(t).toMatch(/personal cash grant/);
    expect(t).toMatch(/OTP/);
    expect(t).toMatch(/Aadhaar/);
  });
  it('prints historical markers and sources', () => {
    const lines = printableGuide(RECORDS, TODAY).join('\n');
    expect(lines).toMatch(/\[HISTORICAL\] historicalCif/);
    expect(lines).toMatch(/verified 2026-12-07/);
    expect(lines).toMatch(/Awaiting maintainer review/);
  });
});
