import { describe, it, expect } from 'vitest';
import {
  PROGRAMME_STATUS,
  evaluateRecord,
  evaluateSupportFact,
  listRecords,
  printableGuide,
  toolKitAnswer,
} from './issue2543PmDakshSkillToolSupportService.js';
import { PM_DAKSH_RECORDS, SAFETY_WARNINGS, BENEFIT_TYPES } from '../data/issue2543PmDakshSkillToolSupportData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const TODAY = at('2026-12-07');

describe('researched records', () => {
  it('has 4 distinct records, all pending_review', () => {
    expect(PM_DAKSH_RECORDS).toHaveLength(4);
    expect(new Set(PM_DAKSH_RECORDS.map((r) => r.id)).size).toBe(4);
    for (const r of PM_DAKSH_RECORDS) expect(r.reviewStatus).toBe('pending_review');
  });
  it('every fact shows with an official source, locator, quote of 25 words or fewer and last-verified date', () => {
    let n = 0;
    for (const r of PM_DAKSH_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(evaluateSupportFact(f, TODAY).shown).toBe(true);
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.publishedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(/^https:\/\/(www\.)?(pib\.gov\.in|static\.pib\.gov\.in)\//.test(f.sourceUrl)).toBe(true);
      }
    }
    expect(n).toBe(21);
  });
  it('flags historical stipend and wage amounts rather than showing them as current', () => {
    const f = PM_DAKSH_RECORDS.find((r) => r.id === 'pmdaksh-training-stipend-and-placement').facts;
    expect(f.stipend2023.value).toMatch(/Historical/);
    expect(f.wageCompensation2023.value).toMatch(/Historical/);
    expect(SAFETY_WARNINGS.join(' ')).toMatch(/may have changed/);
  });
  it('keeps benefit types meaningful', () => {
    for (const r of PM_DAKSH_RECORDS) expect(BENEFIT_TYPES[r.benefitType]).toBeTruthy();
  });
});

describe('status and tool-kit answer', () => {
  it('shows every record as period ended and continuation unconfirmed, never current or open', () => {
    for (const r of PM_DAKSH_RECORDS) {
      const v = evaluateRecord(r, TODAY);
      expect(v.programme.status).toBe(PROGRAMME_STATUS.ENDED_UNCONFIRMED);
      expect(v.showAsCurrent).toBe(false);
      expect(v.applicationOpen).toBe(false);
    }
    expect(listRecords(PM_DAKSH_RECORDS, TODAY).endedUnconfirmed).toHaveLength(4);
  });
  it('records the merger with PMKVY from the 17 Dec 2025 reply', () => {
    const f = PM_DAKSH_RECORDS[0].facts.mergerWithPmkvy;
    expect(f.publishedOn).toBe('2025-12-17');
    expect(f.value).toMatch(/merge PM-DAKSH with the Pradhan Mantri Kaushal Vikas Yojana/);
  });
  it('answers the tool-kit question as not found, not as confirmed absent', () => {
    const a = toolKitAnswer(PM_DAKSH_RECORDS);
    expect(a.status).toBe('not_found_in_sources_read');
    expect(a.text).toMatch(/not confirmed absent/);
    expect(a.confirmedInKindToolkitElsewhere).toMatch(/PM Vishwakarma/);
  });
  it('changes the answer if any record carries another entitlement state', () => {
    const changed = [...PM_DAKSH_RECORDS, { ...PM_DAKSH_RECORDS[0], toolKitEntitlement: 'confirmed' }];
    expect(toolKitAnswer(changed).status).toBe('review_needed');
  });
  it('turns stale when facts are older than the freshness limit', () => {
    expect(evaluateRecord(PM_DAKSH_RECORDS[0], at('2028-01-01')).programme.status).toBe(PROGRAMME_STATUS.STALE);
  });
  it('withholds a fact with no quote', () => {
    const rec = { ...PM_DAKSH_RECORDS[0], facts: { period: PM_DAKSH_RECORDS[0].facts.period, bad: { ...PM_DAKSH_RECORDS[0].facts.mergerWithPmkvy, quote: '' } } };
    const v = evaluateRecord(rec, TODAY);
    expect(v.withheld[0].notes).toContain('missing_quote');
  });
});

describe('listing, safety and print', () => {
  it('filters by focus and rejects unknown focus', () => {
    expect(listRecords(PM_DAKSH_RECORDS, TODAY, { focus: 'benefits' }).endedUnconfirmed).toHaveLength(1);
    expect(() => listRecords(PM_DAKSH_RECORDS, TODAY, { focus: 'x' })).toThrow();
  });
  it('warns against paying for tool kits and sharing OTPs or Aadhaar', () => {
    const t = SAFETY_WARNINGS.join(' ');
    expect(t).toMatch(/tool kit/);
    expect(t).toMatch(/OTP/);
    expect(t).toMatch(/Aadhaar/);
  });
  it('lists the unread portal honestly in the official links', async () => {
    const { OFFICIAL_LINKS } = await import('../data/issue2543PmDakshSkillToolSupportData.js');
    expect(OFFICIAL_LINKS.filter((l) => !l.readOn20261207)).toHaveLength(2);
  });
  it('prints tool/kit entitlement and review status', () => {
    const lines = printableGuide(PM_DAKSH_RECORDS, TODAY).join('\n');
    expect(lines).toMatch(/tool\/kit entitlement: not_found_in_sources_read/);
    expect(lines).toMatch(/Awaiting maintainer review/);
  });
});
