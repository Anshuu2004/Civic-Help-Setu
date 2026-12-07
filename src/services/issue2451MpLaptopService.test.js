import { describe, it, expect } from 'vitest';
import {
  evaluateFact, schemeStatus, eligibilityConditions, markRuleCheck, paymentTimeline, moneyPath, grievanceRoute, claimsToConfirm,
  buildGuide, printableGuide, SAFETY_WARNINGS, UNVERIFIED_CLAIMS,
} from './issue2451MpLaptopService.js';
import { MP_LAPTOP_RECORDS, LAST_VERIFIED } from '../data/issue2451MpLaptopData.js';

const NOW = new Date('2026-12-07T10:00:00+05:30');
const STALE_NOW = new Date('2027-06-01T10:00:00+05:30');
const main = () => MP_LAPTOP_RECORDS.find((r) => r.id === 'mp-pvpy-cmhelpline-scheme-detail');

describe('records', () => {
  it('are pending_review, https official-domain, verified on the stated date and never carry a window', () => {
    for (const r of MP_LAPTOP_RECORDS) {
      expect(r.reviewStatus).toBe('pending_review');
      expect(r.lastVerifiedOn).toBe(LAST_VERIFIED);
      expect(r.sourceUrl.startsWith('https://')).toBe(true);
      expect(r.application.opensOn).toBeNull();
      expect(r.application.closesOn).toBeNull();
      expect(r.application.applyUrl).toBeNull();
    }
  });

  it('every fact has a locator, a quote of at most 25 words, a machine-checked basis and a date or a date basis', () => {
    let n = 0;
    for (const r of MP_LAPTOP_RECORDS) {
      for (const f of Object.values(r.facts)) {
        n += 1;
        expect(f.locator).toBeTruthy();
        expect(f.quote.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
        expect(f.quoteBasis).toBe('machine_checked_text');
        expect(f.publishedOn !== null || Boolean(f.dateBasis)).toBe(true);
        expect(f.lastVerifiedOn).toBe(LAST_VERIFIED);
      }
    }
    expect(n).toBe(21);
  });

  it('keeps the unverified-claims record without facts', () => {
    expect(Object.keys(MP_LAPTOP_RECORDS.find((r) => r.id === 'mp-laptop-claims-unverified').facts)).toHaveLength(0);
  });

  it('states 75 per cent and 25,000 in the facts, not 80 per cent', () => {
    expect(main().facts.threshold.value).toMatch(/75 per cent/);
    expect(main().facts.threshold.value).not.toMatch(/80/);
    expect(main().facts.amountAndMode.value).toMatch(/25,000/);
    expect(main().rule.minPercent).toBe(75);
  });
});

describe('evaluateFact', () => {
  const fact = main().facts.threshold;
  it('shows a verified fact', () => expect(evaluateFact(fact, NOW).shown).toBe(true));
  it('withholds a stale fact', () => expect(evaluateFact(fact, STALE_NOW).state).toBe('stale'));
  it('withholds a fact verified in the future', () => expect(evaluateFact(fact, new Date('2026-12-06T10:00:00+05:30')).shown).toBe(false));
  it('withholds a missing quote, a long quote, an unchecked basis and an unofficial source', () => {
    expect(evaluateFact({ ...fact, quote: '' }, NOW).shown).toBe(false);
    expect(evaluateFact({ ...fact, quote: Array(26).fill('w').join(' ') }, NOW).notes).toContain('quote_over_25_words');
    expect(evaluateFact({ ...fact, quoteBasis: 'unchecked' }, NOW).notes).toContain('quote_basis_missing');
    expect(evaluateFact({ ...fact, sourceUrl: 'https://example.com/a' }, NOW).shown).toBe(false);
  });
});

describe('schemeStatus', () => {
  it('is a list-based transfer and never open', () => {
    const s = schemeStatus(MP_LAPTOP_RECORDS, NOW);
    expect(s.status).toBe('list_based_transfer');
    expect(s.showAsOpen).toBe(false);
    expect(s.applicationWindow).toBe('none_described');
  });
  it('is stale when the page was last verified too long ago', () => {
    const s = schemeStatus(MP_LAPTOP_RECORDS, STALE_NOW);
    expect(s.status).toBe('stale');
    expect(s.showAsOpen).toBe(false);
  });
  it('is unverified when the record is missing or a key fact lacks a source', () => {
    expect(schemeStatus([], NOW).status).toBe('unverified');
    const bad = JSON.parse(JSON.stringify(MP_LAPTOP_RECORDS));
    bad[0].facts.threshold.quote = '';
    expect(schemeStatus(bad, NOW).status).toBe('unverified');
  });
});

describe('eligibilityConditions', () => {
  it('lists the mandatory rule and the selection list, and says what is not stated', () => {
    const e = eligibilityConditions(MP_LAPTOP_RECORDS, NOW);
    expect(e.mandatory.map((c) => c.id)).toEqual(['board-class-12', 'seventy-five-percent']);
    expect(e.selection.map((c) => c.id)).toEqual(['on-board-list']);
    expect(e.incomeLimit).toBe('not_stated_in_sources_read');
    expect(e.schoolTypeRule).toBe('not_stated_in_sources_read');
    expect(e.conflictingThresholds.claim).toMatch(/80 per cent/);
    expect(e.notADecision).toMatch(/not an eligibility decision/);
  });
  it('drops conditions whose facts went stale', () => {
    const e = eligibilityConditions(MP_LAPTOP_RECORDS, STALE_NOW);
    expect(e.mandatory).toHaveLength(0);
    expect(e.withheld).toHaveLength(3);
  });
});

describe('markRuleCheck', () => {
  it('meets the published rule at 75 and above in the first attempt', () => {
    expect(markRuleCheck(75, 'yes', MP_LAPTOP_RECORDS, NOW).result).toBe('marks_meet_published_rule');
    expect(markRuleCheck(92.4, 'yes', MP_LAPTOP_RECORDS, NOW).result).toBe('marks_meet_published_rule');
  });
  it('is below the rule under 75', () => {
    const r = markRuleCheck(74.99, 'yes', MP_LAPTOP_RECORDS, NOW);
    expect(r.result).toBe('below_published_mark_rule');
    expect(r.minPercent).toBe(75);
  });
  it('does not accept 80 as the rule: 78 per cent is not below the published rule', () => {
    expect(markRuleCheck(78, 'yes', MP_LAPTOP_RECORDS, NOW).result).toBe('marks_meet_published_rule');
  });
  it('flags a repeat attempt and an unsure attempt', () => {
    expect(markRuleCheck(90, 'no', MP_LAPTOP_RECORDS, NOW).result).toBe('not_first_attempt');
    expect(markRuleCheck(90, 'unsure', MP_LAPTOP_RECORDS, NOW).result).toBe('marks_meet_rule_first_attempt_unconfirmed');
  });
  it('rejects invalid input', () => {
    for (const [p, a] of [[-1, 'yes'], [101, 'yes'], ['80', 'yes'], [NaN, 'yes'], [80, 'maybe'], [80, undefined]]) {
      expect(markRuleCheck(p, a, MP_LAPTOP_RECORDS, NOW).result).toBe('invalid_input');
    }
  });
  it('gives no answer when the rule fact is stale', () => {
    expect(markRuleCheck(90, 'yes', MP_LAPTOP_RECORDS, STALE_NOW).result).toBe('rule_not_available');
  });
  it('never returns an eligibility decision', () => {
    expect(JSON.stringify(markRuleCheck(90, 'yes', MP_LAPTOP_RECORDS, NOW))).toMatch(/not an eligibility decision/);
  });
});

describe('paymentTimeline', () => {
  it('orders events oldest first and treats each as announced, not confirmed', () => {
    const t = paymentTimeline(MP_LAPTOP_RECORDS, NOW);
    expect(t.events.map((e) => e.eventDate)).toEqual(['2025-02-21', '2025-07-04', '2026-09-01']);
    expect(t.events.every((e) => e.announcedNotConfirmed)).toBe(true);
    expect(t.latestEvent.eventDate).toBe('2026-09-01');
    expect(t.latestIsOlderThanYear).toBe(false);
    expect(t.events[0].examYearStated).toBe('2023-24');
  });
  it('flags a latest event older than a year', () => {
    expect(paymentTimeline(MP_LAPTOP_RECORDS, new Date('2027-10-01T10:00:00+05:30'), { maxVerificationAgeDays: 4000 }).latestIsOlderThanYear).toBe(true);
  });
  it('reports a future event as negative days', () => {
    const recs = JSON.parse(JSON.stringify(MP_LAPTOP_RECORDS));
    recs.find((r) => r.id === 'mp-pvpy-newsonair-2026-08').eventDate = '2026-12-10';
    expect(paymentTimeline(recs, NOW).latestEvent.daysSinceEvent).toBe(-3);
  });
  it('withholds events whose facts are stale', () => {
    const t = paymentTimeline(MP_LAPTOP_RECORDS, STALE_NOW);
    expect(t.events).toHaveLength(0);
    expect(t.withheld).toHaveLength(3);
  });
});

describe('moneyPath and grievanceRoute', () => {
  it('describes a list-based transfer with no student application and no fee', () => {
    const p = moneyPath(MP_LAPTOP_RECORDS, NOW);
    expect(p.publicApplicationUrl).toBeNull();
    expect(p.steps.map((s) => s.field)).toEqual(['howToApply', 'threshold', 'timeline', 'selectionList', 'amountAndMode', 'fee']);
    expect(p.onlineLinkPrintedButNotOffered).toMatch(/could not be opened/);
    expect(p.notDescribed.join(' ')).toMatch(/Bank details/);
  });
  it('drops steps when facts are stale', () => {
    expect(moneyPath(MP_LAPTOP_RECORDS, STALE_NOW).steps).toHaveLength(0);
  });
  it('names the designated officer and the CM Helpline 181, and no appeal route', () => {
    const g = grievanceRoute(MP_LAPTOP_RECORDS, NOW);
    expect(g.route.map((r) => r.level)).toEqual([1, 2]);
    expect(g.route[1].who).toMatch(/181/);
    expect(g.appealRoute).toMatch(/no appeal route/);
  });
  it('has no route when facts are stale', () => {
    expect(grievanceRoute(MP_LAPTOP_RECORDS, STALE_NOW).route).toHaveLength(0);
  });
});

describe('claims and guide', () => {
  it('lists every claim as unverified', () => {
    const c = claimsToConfirm();
    expect(c).toHaveLength(UNVERIFIED_CLAIMS.length);
    expect(c.every((x) => x.status === 'unverified' && x.verified === false)).toBe(true);
    expect(c.map((x) => x.id)).toContain('claim-80-percent');
    expect(c.map((x) => x.id)).toContain('claim-laptop-instead-of-cash');
  });
  it('builds a guide that is never open and carries the warnings', () => {
    const g = buildGuide(MP_LAPTOP_RECORDS, NOW);
    expect(g.status.showAsOpen).toBe(false);
    expect(g.records).toHaveLength(MP_LAPTOP_RECORDS.length);
    expect(g.safetyWarnings).toBe(SAFETY_WARNINGS);
    expect(g.safetyWarnings.join(' ')).toMatch(/Aadhaar/);
    expect(g.safetyWarnings.join(' ')).toMatch(/OTP/);
    expect(g.gaps.join(' ')).toMatch(/educationportal/);
  });
  it('prints the status first and never says a window is open', () => {
    const lines = printableGuide(MP_LAPTOP_RECORDS, NOW);
    expect(lines[0]).toMatch(/list-based cash transfer/);
    expect(lines.join('\n')).not.toMatch(/window is open/);
  });
  it('a stale guide shows no facts as current', () => {
    const g = buildGuide(MP_LAPTOP_RECORDS, STALE_NOW);
    expect(g.status.status).toBe('stale');
    expect(g.records.every((r) => Object.keys(r.facts).length === 0)).toBe(true);
  });
});
