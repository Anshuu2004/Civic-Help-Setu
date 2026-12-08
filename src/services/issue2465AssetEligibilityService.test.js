import { describe, it, expect } from 'vitest';
import {
  OUTCOME,
  STATEMENTS,
  evaluateProvenance,
  evaluateScheme,
  printableSummary,
  questionsForScheme,
  runQuestionnaire,
  validateAnswers,
  verificationAgeDays,
} from './issue2465AssetEligibilityService.js';
import { ASSET_SCHEME_RECORDS, QUESTIONS, STATES } from '../data/issue2465AssetEligibilityData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2026-12-07');
const byId = (id) => ASSET_SCHEME_RECORDS.find((s) => s.id === id);

// TEST DATA ONLY: placeholder host, years and values; not a real scheme, date or amount.
const testScheme = (over = {}) => ({
  id: 'test-scheme',
  name: 'TEST DATA scheme',
  assetType: 'test asset',
  implementingBody: 'TEST DATA body',
  financialYear: '2099-00',
  validThrough: null,
  periodNote: 'TEST DATA',
  sourceUrl: 'https://example.gov.in/test',
  reviewStatus: 'approved',
  version: 1,
  rules: [
    { id: 't1', questionId: 'age18OrMore', meets: ['yes'], fails: ['no'], plain: 'TEST DATA rule.', sourceUrl: 'https://example.gov.in/test', publishedOn: '2099-01-01', publishedBasis: null, locator: 'TEST section 1', quote: 'TEST DATA quote.', lastVerifiedOn: '2099-03-01' },
  ],
  facts: [],
  application: { route: 'TEST', routeKnown: false },
  ...over,
});
const T_NOW = at('2099-03-10');

describe('records', () => {
  it('every real rule and fact has an official https source, locator, quote, basis and a verification date', () => {
    for (const s of ASSET_SCHEME_RECORDS) {
      expect(s.reviewStatus).toBe('pending_review');
      for (const p of [...s.rules, ...s.facts]) {
        const ev = evaluateProvenance(p, NOW);
        expect(ev, `${s.id}/${p.id ?? p.field}`).toMatchObject({ usable: true, state: 'verified' });
        expect(p.locator.length).toBeGreaterThan(5);
        expect(p.quote.length).toBeGreaterThan(10);
        expect(p.lastVerifiedOn).toBe('2026-12-07');
        if (p.publishedOn == null) expect(p.publishedBasis).toMatch(/no|not/i);
      }
    }
  });
  it('covers five schemes and asks only questions that some rule uses', () => {
    expect(ASSET_SCHEME_RECORDS).toHaveLength(5);
    const used = new Set(ASSET_SCHEME_RECORDS.flatMap((s) => questionsForScheme(s).map((q) => q.id)));
    expect([...used].sort()).toEqual(Object.keys(QUESTIONS).sort());
  });
  it('does not ask for identity, student status or category, which no recorded rule uses', () => {
    const keys = Object.keys(QUESTIONS).join(' ').toLowerCase();
    for (const bad of ['aadhaar', 'name', 'phone', 'bank', 'otp', 'student', 'category', 'caste']) expect(keys).not.toContain(bad);
  });
  it('lists the ADIP scheme period as ended on the stated date', () => {
    expect(byId('adip-aids-appliances').validThrough).toBe('2026-03-31');
  });
});

describe('validateAnswers', () => {
  it('accepts listed answers', () => {
    expect(validateAnswers({ state: 'Bihar', age18OrMore: 'yes' })).toEqual({ state: 'Bihar', age18OrMore: 'yes' });
    expect(validateAnswers({})).toEqual({});
  });
  it('rejects unknown keys, bad options and non-objects', () => {
    expect(() => validateAnswers({ aadhaar: '1234' })).toThrow(/not accepted/);
    expect(() => validateAnswers({ name: 'A' })).toThrow(/not accepted/);
    expect(() => validateAnswers({ age18OrMore: 'maybe' })).toThrow(/must be one of/);
    expect(() => validateAnswers({ incomeBand: 25000 })).toThrow(/listed options/);
    expect(() => validateAnswers(null)).toThrow();
    expect(() => validateAnswers([])).toThrow();
  });
  it('rejects identifier-shaped values before anything else', () => {
    expect(() => validateAnswers({ state: '1234 5678 9012' })).toThrow(/identifiers/);
    expect(() => validateAnswers({ state: '9876543210' })).toThrow(/identifiers/);
    expect(() => validateAnswers({ state: 'a@b.co' })).toThrow(/identifiers/);
    expect(() => validateAnswers({ state: 'my otp is 1' })).toThrow(/identifiers/);
  });
  it('accepts every listed state and no other', () => {
    for (const s of STATES) expect(validateAnswers({ state: s })).toEqual({ state: s });
    expect(() => validateAnswers({ state: 'Atlantis' })).toThrow();
  });
});

describe('evaluateScheme: PM Vishwakarma (real record)', () => {
  const pmv = byId('pm-vishwakarma-toolkit');
  const all = { inListedTradeSelfEmployed: 'yes', age18OrMore: 'yes', noSimilarLoanPast5Years: 'yes', noGovernmentServiceInFamily: 'yes' };
  it('says only "may be eligible: verify" when every stated rule is met', () => {
    const r = evaluateScheme(pmv, all, NOW);
    expect(r.outcome).toBe(OUTCOME.MAY_BE_ELIGIBLE);
    expect(r.statement).toMatch(/^May be eligible: verify at the official source/);
    expect(r.statement).not.toMatch(/you are eligible|you are entitled|approved/i);
    expect(r.checks).toHaveLength(4);
    expect(r.checks.every((c) => c.sourceUrl.startsWith('https://pmvishwakarma.gov.in') && c.locator && c.quote)).toBe(true);
    expect(r.reviewed).toBe(false);
    expect(r.warning).toMatch(/OTP/);
  });
  it('flags a failed rule over missing answers', () => {
    const r = evaluateScheme(pmv, { noGovernmentServiceInFamily: 'no' }, NOW);
    expect(r.outcome).toBe(OUTCOME.DOES_NOT_APPEAR_TO_MATCH);
    expect(r.checks.find((c) => c.ruleId === 'pmv-no-govt-service').result).toBe('does_not_meet_stated_rule');
  });
  it('asks for more answers when some are unsure or missing', () => {
    const r = evaluateScheme(pmv, { ...all, age18OrMore: 'unsure', noSimilarLoanPast5Years: undefined }, NOW);
    expect(r.outcome).toBe(OUTCOME.NEEDS_MORE_ANSWERS);
    expect(r.missing).toEqual(['age18OrMore', 'noSimilarLoanPast5Years']);
  });
  it('shows the publication basis when the page prints no date', () => {
    const r = evaluateScheme(pmv, all, NOW);
    expect(r.checks[0].publishedOn).toBeNull();
    expect(r.checks[0].publishedBasis).toMatch(/prints no publication/);
  });
});

describe('evaluateScheme: ADIP (real record, period ended)', () => {
  const adip = byId('adip-aids-appliances');
  it('is never shown as current after the stated period, even with perfect answers', () => {
    const r = evaluateScheme(adip, { disability40Documented: 'yes', incomeBand: 'upto_22500', sameAidInLast3Years: 'no' }, NOW);
    expect(r.outcome).toBe(OUTCOME.PERIOD_ENDED);
    expect(r.statement).toBe(STATEMENTS[OUTCOME.PERIOD_ENDED]);
    expect(r.checks).toEqual([]);
    expect(r.rules.every((x) => x.current === false)).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/may be eligible/i);
  });
  it('is withheld as unverified on a date before its own verification date, even inside the period', () => {
    const inside = at('2025-12-07');
    const before = evaluateScheme(adip, { disability40Documented: 'yes' }, inside, { maxVerificationAgeDays: 100000 });
    expect(before.outcome).toBe(OUTCOME.UNVERIFIED); // verified on 2026-12-07, which is in the future for this date
    const early = at('2026-03-30');
    const r = evaluateScheme(adip, { disability40Documented: 'yes', incomeBand: 'from_22501_to_30000', sameAidInLast3Years: 'no' }, early);
    expect(r.outcome).toBe(OUTCOME.UNVERIFIED);
  });
  it('evaluates income bands and repeat aid while the period runs, and treats the closing day as valid', () => {
    const copy = { ...adip, validThrough: '2027-03-31' };
    const r = evaluateScheme(copy, { disability40Documented: 'yes', incomeBand: 'from_22501_to_30000', sameAidInLast3Years: 'no' }, NOW);
    expect(r.outcome).toBe(OUTCOME.MAY_BE_ELIGIBLE);
    expect(r.notes[0].text).toMatch(/50%/);
    const hi = evaluateScheme(copy, { incomeBand: 'above_30000' }, NOW);
    expect(hi.outcome).toBe(OUTCOME.DOES_NOT_APPEAR_TO_MATCH);
    const edge = evaluateScheme({ ...adip, validThrough: '2026-12-07' }, { incomeBand: 'upto_22500' }, NOW);
    expect(edge.outcome).toBe(OUTCOME.NEEDS_MORE_ANSWERS); // the closing day is still valid
    expect(evaluateScheme({ ...adip, validThrough: '2026-12-06' }, {}, NOW).outcome).toBe(OUTCOME.PERIOD_ENDED);
  });
});

describe('evaluateScheme: other real records', () => {
  it('PMUY needs all three stated rules', () => {
    const s = byId('pmuy-lpg-connection');
    expect(evaluateScheme(s, { adultWoman: 'yes', noOtherLpgInHousehold: 'yes', poorHouseholdDeclaration: 'yes' }, NOW).outcome).toBe(OUTCOME.MAY_BE_ELIGIBLE);
    expect(evaluateScheme(s, { adultWoman: 'yes', noOtherLpgInHousehold: 'no' }, NOW).outcome).toBe(OUTCOME.DOES_NOT_APPEAR_TO_MATCH);
    expect(evaluateScheme(s, { adultWoman: 'yes' }, NOW).outcome).toBe(OUTCOME.NEEDS_MORE_ANSWERS);
  });
  it('PM Surya Ghar uses the single DISCOM consumer rule and no income', () => {
    const s = byId('pm-surya-ghar-rooftop-solar');
    expect(questionsForScheme(s).map((q) => q.id)).toEqual(['residentialElectricityConnection']);
    expect(evaluateScheme(s, { residentialElectricityConnection: 'yes' }, NOW).outcome).toBe(OUTCOME.MAY_BE_ELIGIBLE);
    expect(evaluateScheme(s, { residentialElectricityConnection: 'no' }, NOW).outcome).toBe(OUTCOME.DOES_NOT_APPEAR_TO_MATCH);
  });
  it('PM-KUSUM adds the 50% note only for a State the annexure lists', () => {
    const s = byId('pm-kusum-component-b-solar-pump');
    const ans = { solarPumpForIrrigation: 'yes', landHasNoGridConnectedPump: 'yes' };
    expect(evaluateScheme(s, { ...ans, state: 'Assam' }, NOW).notes.map((n) => n.text).join()).toMatch(/50%/);
    expect(evaluateScheme(s, { ...ans, state: 'Bihar' }, NOW).notes).toEqual([]);
    expect(evaluateScheme(s, ans, NOW).notes).toEqual([]);
    expect(questionsForScheme(s).find((q) => q.id === 'state').optional).toBe(true);
  });
});

describe('freshness and provenance gates (TEST DATA)', () => {
  it('works on a fresh test scheme', () => {
    expect(evaluateScheme(testScheme(), { age18OrMore: 'yes' }, T_NOW).outcome).toBe(OUTCOME.MAY_BE_ELIGIBLE);
  });
  it('withholds a stale rule, never showing it as current', () => {
    const s = testScheme();
    s.rules[0].publishedOn = '2097-01-01';
    s.rules[0].lastVerifiedOn = '2098-01-01';
    const r = evaluateScheme(s, { age18OrMore: 'yes' }, T_NOW);
    expect(r.outcome).toBe(OUTCOME.STALE);
    expect(r.checks).toEqual([]);
  });
  it('is exactly fresh at the limit and stale one day later', () => {
    const s = testScheme();
    s.rules[0].lastVerifiedOn = '2099-03-10';
    expect(evaluateScheme(s, { age18OrMore: 'yes' }, at('2099-06-08')).outcome).toBe(OUTCOME.MAY_BE_ELIGIBLE); // 90 days
    expect(evaluateScheme(s, { age18OrMore: 'yes' }, at('2099-06-09')).outcome).toBe(OUTCOME.STALE); // 91 days
  });
  it('withholds on missing quote, locator, basis, bad dates, and non-official or non-https sources', () => {
    const cases = [
      (r) => { r.quote = ''; },
      (r) => { r.locator = ''; },
      (r) => { r.publishedOn = null; r.publishedBasis = ''; },
      (r) => { r.lastVerifiedOn = ''; },
      (r) => { r.lastVerifiedOn = '2100-01-01'; },
      (r) => { r.publishedOn = '2099-02-30'; },
      (r) => { r.publishedOn = '2099-03-05'; r.lastVerifiedOn = '2099-03-01'; },
      (r) => { r.sourceUrl = 'http://example.gov.in/x'; },
      (r) => { r.sourceUrl = 'https://scheme-help.example.com/x'; },
      (r) => { r.sourceUrl = 'https://bit.ly/x'; },
    ];
    for (const mutate of cases) {
      const s = testScheme();
      mutate(s.rules[0]);
      expect(evaluateScheme(s, { age18OrMore: 'yes' }, T_NOW).outcome).toBe(OUTCOME.UNVERIFIED);
    }
  });
  it('accepts a missing publication date only with an explicit basis', () => {
    const s = testScheme();
    s.rules[0].publishedOn = null;
    s.rules[0].publishedBasis = 'TEST DATA: the page prints no date.';
    expect(evaluateScheme(s, { age18OrMore: 'yes' }, T_NOW).outcome).toBe(OUTCOME.MAY_BE_ELIGIBLE);
  });
  it('withholds a scheme whose own source is not official', () => {
    expect(evaluateScheme(testScheme({ sourceUrl: 'https://gov.in.evil.com/a' }), { age18OrMore: 'yes' }, T_NOW).outcome).toBe(OUTCOME.UNVERIFIED);
  });
});

describe('runQuestionnaire and printing', () => {
  it('is deterministic and keeps answers out of the result except the accepted copy', () => {
    const a = runQuestionnaire(ASSET_SCHEME_RECORDS, { state: 'Assam', age18OrMore: 'yes' }, NOW);
    const b = runQuestionnaire(ASSET_SCHEME_RECORDS, { age18OrMore: 'yes', state: 'Assam' }, NOW);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.asOf).toBe('2026-12-07');
    expect(a.results).toHaveLength(5);
    expect(a.disclaimer).toMatch(/Non-binding/);
  });
  it('never emits an unqualified "eligible" sentence', () => {
    const report = runQuestionnaire(ASSET_SCHEME_RECORDS, { age18OrMore: 'yes', inListedTradeSelfEmployed: 'yes', noSimilarLoanPast5Years: 'yes', noGovernmentServiceInFamily: 'yes', residentialElectricityConnection: 'yes' }, NOW);
    for (const r of report.results) {
      const hits = r.statement.match(/\beligible\b/gi) || [];
      if (hits.length) expect(r.statement).toMatch(/^May be eligible: verify at the official source/);
    }
    const text = printableSummary(report).join('\n');
    expect(text).not.toMatch(/you are eligible|you will receive|guaranteed/i);
    expect(text).toMatch(/published date not printed|published 2024-04-02|published date/i);
  });
  it('rejects bad answers before computing anything', () => {
    expect(() => runQuestionnaire(ASSET_SCHEME_RECORDS, { aadhaar: 'x' }, NOW)).toThrow();
    expect(() => runQuestionnaire(ASSET_SCHEME_RECORDS, {}, 'nope')).toThrow(TypeError);
  });
  it('reports verification age for the review queue', () => {
    expect(verificationAgeDays(byId('pmuy-lpg-connection'), NOW)).toBe(0);
    expect(verificationAgeDays(byId('pmuy-lpg-connection'), at('2027-01-06'))).toBe(30);
    expect(verificationAgeDays({ rules: [], facts: [] }, NOW)).toBeNull();
  });
});
