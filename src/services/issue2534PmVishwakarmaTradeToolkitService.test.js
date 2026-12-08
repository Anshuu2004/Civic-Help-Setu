import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  evaluateRecord,
  evaluateSupportFact,
  getTrade,
  groupByStatus,
  listTrades,
  printableGuide,
  tradeGroups,
} from './issue2534PmVishwakarmaTradeToolkitService.js';
import { PM_VISHWAKARMA_TRADE_RECORDS as RECORDS, SAFETY_WARNINGS, TOOLKIT_SUPPORT_RECORD } from '../data/issue2534PmVishwakarmaTradeToolkitData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');

describe('researched records', () => {
  it('has 17 trade records plus one cross-trade record, all pending_review', () => {
    expect(RECORDS).toHaveLength(18);
    expect(RECORDS.filter((r) => r.kind === 'trade')).toHaveLength(17);
    expect(new Set(RECORDS.map((r) => r.id)).size).toBe(18);
    for (const r of RECORDS) expect(r.reviewStatus).toBe('pending_review');
  });
  it('does not duplicate the tailor trade (covered by #2492)', () => {
    expect(RECORDS.some((r) => /tailor|darzi/i.test(r.name))).toBe(false);
  });
  it('every fact shows with official source, locator, quote of 25 words or fewer and last-verified date', () => {
    let n = 0;
    for (const r of RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(/^https:\/\/(pmvishwakarma\.gov\.in|www\.pib\.gov\.in)\//.test(f.sourceUrl)).toBe(true);
      }
    }
    expect(n).toBe(47);
  });
  it('marks per-trade toolkit contents, value and centres as not_announced everywhere', () => {
    for (const r of RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.toolkitDetail).toEqual({ contentsForThisTrade: 'not_announced', valueForThisTrade: 'not_announced', designatedCentres: 'not_announced' });
    }
  });
  it('does not invent per-trade amounts in any fact', () => {
    for (const r of RECORDS.filter((x) => x.kind === 'trade')) {
      expect(JSON.stringify(r.facts)).not.toMatch(/Rs\.? ?\d/);
    }
  });
  it('keeps the PIB trade-name differences visible', () => {
    expect(RECORDS.find((r) => r.id === 'pmv-trade-blacksmith').facts.pibListing.value).toMatch(/Metalsmith/);
  });
});

describe('status rules', () => {
  it('shows trade records as in the approved period but never as an open application window', () => {
    for (const r of RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.IN_APPROVED_PERIOD);
      expect(v.applicationOpen).toBe(false);
      expect(v.reviewed).toBe(false);
    }
  });
  it('stops showing as current once the facts are stale', () => {
    const v = evaluateRecord(RECORDS[0], at('2028-01-01'));
    expect(v.programme.status).toBe(PROGRAMME_STATUS.STALE);
    expect(v.showAsCurrent).toBe(false);
  });
  it('shows the period as ended after 2028-03-31 with no continuation source', () => {
    const rec = { ...RECORDS[0], facts: { ...RECORDS[0].facts }, programme: { ...RECORDS[0].programme, periodEndsOn: '2026-03-31' } };
    expect(evaluateRecord(rec, TODAY).programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
    expect(evaluateRecord(rec, TODAY).showAsCurrent).toBe(false);
  });
  it('withholds a fact with no locator', () => {
    const rec = { ...RECORDS[0], facts: { programmePeriod: RECORDS[0].facts.programmePeriod, bad: { ...RECORDS[0].facts.officialDescription, locator: '' } } };
    const v = evaluateRecord(rec, TODAY);
    expect(v.facts).toHaveLength(1);
    expect(v.withheld[0].notes).toContain('missing_locator');
  });
});

describe('lookup', () => {
  it('lists trades by group in table order', () => {
    expect(tradeGroups(RECORDS)).toEqual(['Wood based', 'Iron, metal or stone based', 'Gold or silver based', 'Clay based', 'Leather based', 'Architecture or construction based', 'Other']);
    expect(listTrades(RECORDS, TODAY, { group: 'Wood based' })).toHaveLength(2);
    expect(listTrades(RECORDS, TODAY)).toHaveLength(17);
  });
  it('gets one trade by fixed id and rejects unknown or free-text ids', () => {
    expect(getTrade(RECORDS, 'potter', TODAY).trade).toBe('Potter');
    expect(() => getTrade(RECORDS, 'tailor', TODAY)).toThrow();
    expect(() => getTrade(RECORDS, '123456789012', TODAY)).toThrow();
  });
  it('splits current records from those needing attention', () => {
    expect(groupByStatus(RECORDS, TODAY).current).toHaveLength(18);
    expect(groupByStatus(RECORDS, at('2028-01-01')).needsAttention).toHaveLength(18);
  });
});

describe('safety and printable guide', () => {
  it('warns against agents, fees, OTPs, and unofficial trade kit lists', () => {
    const t = SAFETY_WARNINGS.join(' ');
    expect(t).toMatch(/agents/);
    expect(t).toMatch(/OTP/);
    expect(t).toMatch(/Aadhaar/);
    expect(t).toMatch(/trade/);
  });
  it('treats the India Post Login link as unexplained, not a route', () => {
    expect(TOOLKIT_SUPPORT_RECORD.facts.toolkitLoginLink.value).toMatch(/not treated as a beneficiary route/);
  });
  it('prints the not_announced toolkit detail and sources', () => {
    const lines = printableGuide(RECORDS, TODAY).join('\n');
    expect(lines).toMatch(/Toolkit contents: not_announced/);
    expect(lines).toMatch(/verified 2026-12-07/);
    expect(lines).toMatch(/Awaiting maintainer review/);
  });
});
