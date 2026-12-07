import { describe, it, expect } from 'vitest';
import {
  ANSWER_OPTIONS, CLOSING_SOON_DAYS, INCOME_LIMIT_RUPEES, addDays, compareVersions, currentGuide, evaluateCycle, evaluateRenewal, evaluateRecordFacts,
  expiryWarnings, incomeBand, indicativeEligibility, printableGuide, reviewGate, statusMessage, allRecords, TIMELINE_STATE as T,
} from './issue2320IshanUdayService.js';
import { checkSourceUrl } from './issue2346ResearchFellowshipService.js';
import {
  ANTI_FRAUD, CYCLES, DOCUMENT_CHECKLIST, GUIDELINE_VERSIONS, MISMATCH_STEPS, NOT_VERIFIED, PROCESS_STAGES, REJECTION_REASONS, SCHEME, SOURCE_RECORDS,
} from '../data/issue2320IshanUdayData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);

// TEST DATA ONLY: placeholder host and invented dates; not a real notice.
const cycle = (over = {}) => ({
  id: 'test-cycle', version: 1, academicYear: '2099-00', sourceUrl: 'https://example.gov.in/list', noticeUrl: 'https://example.gov.in/n', noticeDate: '2099-05-01',
  lastVerifiedOn: '2099-05-10', reviewStatus: 'approved', applicantTypes: 'not_stated_in_listing',
  stages: { schemeOpenFrom: '2099-06-01', studentApplicationClosesOn: '2099-07-31', defectiveVerificationClosesOn: '2099-08-15', instituteVerificationClosesOn: '2099-08-15', officerVerificationClosesOn: '2099-08-31' },
  ...over,
});
const GOOD = {
  nerDomicile: 'yes', class12InNer: 'yes', admissionStage: 'first_year_ug', studyMode: 'regular_full_time', admissionRoute: 'regular_merit',
  priorDegree: 'none', parentIncomeBand: 'below_limit', institutionType: 'listed_type', otherScholarship: 'none',
};

describe('real records: provenance', () => {
  it('every fact in every record has an official https source, locator, quote and a verification day', () => {
    for (const r of allRecords()) {
      expect(checkSourceUrl(r.sourceUrl).ok).toBe(true);
      expect(Object.keys(r.facts).length).toBeGreaterThan(0);
      for (const [name, f] of Object.entries(r.facts)) {
        expect(checkSourceUrl(f.sourceUrl).ok, `${r.id}.${name}`).toBe(true);
        expect(f.locator && f.quote, `${r.id}.${name}`).toBeTruthy();
        expect(f.lastVerifiedOn).toBe('2026-12-07');
        expect(f.publishedOn).toBeNull();
      }
    }
  });
  it('keeps three ordered guideline versions with supersession and history', () => {
    expect(GUIDELINE_VERSIONS.map((g) => g.version)).toEqual([1, 2, 3]);
    expect(GUIDELINE_VERSIONS.map((g) => g.supersedesVersion)).toEqual([null, 1, 2]);
    expect(GUIDELINE_VERSIONS.map((g) => g.status)).toEqual(['historical', 'historical', 'current_reference']);
    for (const g of GUIDELINE_VERSIONS) expect(g.history.some((h) => h.version === g.version)).toBe(true);
  });
  it('is pending review and states the scheme is not recorded as discontinued', () => {
    for (const r of allRecords()) expect(r.reviewStatus).toBe('pending_review');
    expect(SCHEME.statusStatement).toMatch(/No official source read says/);
  });
  it('has the unverified list and non-empty guidance lists', () => {
    expect(NOT_VERIFIED.length).toBeGreaterThan(3);
    for (const list of [DOCUMENT_CHECKLIST, MISMATCH_STEPS, REJECTION_REASONS, ANTI_FRAUD, PROCESS_STAGES]) expect(list.length).toBeGreaterThan(3);
    expect(DOCUMENT_CHECKLIST.every((d) => /unverified|match/i.test(`${d.validity} ${d.format}`))).toBe(true);
  });
});

describe('real records: historical vs current', () => {
  it('marks old amounts historical and never as current', () => {
    const guide = currentGuide(at('2026-12-07'));
    const hist = guide.historical.flatMap((v) => v.shown);
    expect(hist.length).toBeGreaterThan(0);
    expect(hist.every((f) => f.historical && !f.currentBasis)).toBe(true);
    const cur = guide.current.flatMap((v) => v.shown);
    expect(cur.every((f) => !f.historical && f.currentBasis)).toBe(true);
    expect(cur.find((f) => f.field === 'amount' && /8,000/.test(f.value))).toBeTruthy();
    expect(cur.some((f) => /5,400/.test(f.value) && !/2016 and 2017/.test(f.value))).toBe(false);
    expect(guide.latestGuidelineVersion).toBe(3);
  });
  it('withholds every fact as stale after 90 days', () => {
    const v = evaluateRecordFacts(GUIDELINE_VERSIONS[2], at('2027-03-08'));
    expect(v.shown).toHaveLength(0);
    expect(v.withheld.every((w) => w.state === 'stale')).toBe(true);
    expect(evaluateRecordFacts(GUIDELINE_VERSIONS[2], at('2027-03-07')).shown.length).toBeGreaterThan(0);
  });
  it('withholds facts with a bad source or missing verification date', () => {
    const r = { ...GUIDELINE_VERSIONS[2], facts: { a: { ...GUIDELINE_VERSIONS[2].facts.amount, sourceUrl: 'http://x.gov.in/a' }, b: { ...GUIDELINE_VERSIONS[2].facts.amount, lastVerifiedOn: null }, c: null } };
    const v = evaluateRecordFacts(r, at('2026-12-07'));
    expect(v.shown).toHaveLength(0);
    expect(v.withheld.map((w) => w.state)).toEqual(['unverified', 'unverified', 'missing']);
  });
  it('detects changed rules between versions for review', () => {
    const d = compareVersions(GUIDELINE_VERSIONS[0], GUIDELINE_VERSIONS[1]);
    expect(d.requiresHumanReview).toBe(true);
    expect(d.changes.find((c) => c.field === 'academicYear')).toBeTruthy();
    expect(d.changes.find((c) => c.field === 'facts.amount')).toBeTruthy();
    expect(() => compareVersions(GUIDELINE_VERSIONS[1], GUIDELINE_VERSIONS[0])).toThrow(/higher version/);
  });
});

describe('real 2026-27 NSP listing', () => {
  const c = CYCLES[0];
  it('is shown as unverified, never as open, while pending review and undated', () => {
    const v = evaluateCycle(c, at('2026-12-07'));
    expect(v.status).toBe(T.UNVERIFIED);
    expect(v.listedPhase).toBe(T.OPEN);
    expect(v.showDeadlines).toBe(false);
    expect(v.reasons).toEqual(expect.arrayContaining(['not_reviewed', 'undated_portal_listing']));
    expect(v.daysToClose).toBe(24);
  });
  it('listed phase moves through the windows', () => {
    expect(evaluateCycle(c, at('2026-09-15')).reasons).toContain('verified_in_future');
    expect(evaluateCycle(c, at('2026-12-24')).listedPhase).toBe(T.CLOSING_SOON);
    expect(evaluateCycle(c, at('2026-12-31', '23:59:59')).listedPhase).toBe(T.CLOSING_SOON);
    expect(evaluateCycle(c, at('2027-01-01')).listedPhase).toBe(T.UNDER_VERIFICATION);
    expect(evaluateCycle(c, at('2027-01-16')).openVerificationStages).toEqual(['officer_verification']);
    expect(evaluateCycle(c, at('2027-01-31', '23:59:59')).status).toBe(T.UNVERIFIED);
    expect(evaluateCycle(c, at('2027-02-01')).status).toBe(T.CLOSED);
  });
  it('the 2024-25 pointer has no dates and is not announced', () => {
    expect(evaluateCycle(CYCLES[1], at('2026-12-07')).status).toBe(T.NOT_ANNOUNCED);
  });
});

describe('timeline states with approved test fixtures', () => {
  it('not announced when dates missing or partial', () => {
    expect(evaluateCycle(cycle({ stages: {} }), at('2099-06-10')).status).toBe(T.NOT_ANNOUNCED);
    expect(evaluateCycle(cycle({ stages: { schemeOpenFrom: '2099-06-01' } }), at('2099-06-10')).reasons).toContain('incomplete_dates');
  });
  it('upcoming then open then closing soon then under verification then closed at exact boundaries', () => {
    // long freshness window so only the date boundaries are under test here
    const ev = (n) => evaluateCycle(cycle(), n, { maxVerificationAgeDays: 400 });
    expect(ev(at('2099-05-31', '23:59:59')).status).toBe(T.UPCOMING);
    expect(ev(at('2099-06-01', '00:00:00')).status).toBe(T.OPEN);
    const lastOpenDay = addDays('2099-07-31', -CLOSING_SOON_DAYS);
    expect(ev(at(addDays(lastOpenDay, -1))).status).toBe(T.OPEN);
    expect(ev(at(lastOpenDay)).status).toBe(T.CLOSING_SOON);
    expect(ev(at('2099-07-31', '23:59:59')).status).toBe(T.CLOSING_SOON);
    const ver = ev(at('2099-08-01', '00:00:00'));
    expect(ver.status).toBe(T.UNDER_VERIFICATION);
    expect(ver.showDeadlines).toBe(true);
    expect(ver.openVerificationStages).toHaveLength(3);
    expect(ev(at('2099-08-16')).openVerificationStages).toEqual(['officer_verification']);
    expect(ev(at('2099-08-31', '23:59:59')).status).toBe(T.UNDER_VERIFICATION);
    expect(ev(at('2099-09-01', '00:00:00')).status).toBe(T.CLOSED);
  });
  it('shows renewal state when the window is renewal-only, and open when the listing says nothing', () => {
    expect(evaluateCycle(cycle({ applicantTypes: 'renewal' }), at('2099-06-10')).status).toBe(T.RENEWAL);
    expect(evaluateCycle(cycle(), at('2099-06-10')).status).toBe(T.OPEN);
  });
  it('an expired notice is closed even when unreviewed or stale, never active', () => {
    expect(evaluateCycle(cycle({ reviewStatus: 'pending_review', lastVerifiedOn: '2090-01-01' }), at('2099-12-01')).status).toBe(T.CLOSED);
  });
  it('academic year transition: a closed year never becomes open for the next', () => {
    const y1 = cycle({ academicYear: '2098-99', stages: { schemeOpenFrom: '2098-06-01', studentApplicationClosesOn: '2098-07-31', defectiveVerificationClosesOn: '2098-08-15', instituteVerificationClosesOn: '2098-08-15', officerVerificationClosesOn: '2098-08-31' }, noticeDate: '2098-05-01', lastVerifiedOn: '2098-05-10' });
    expect(evaluateCycle(y1, at('2099-06-10')).status).toBe(T.CLOSED);
    expect(evaluateCycle(cycle(), at('2099-06-10')).status).toBe(T.OPEN);
  });
  it('stale source: not shown as active after 90 days', () => {
    expect(evaluateCycle(cycle({ lastVerifiedOn: '2099-03-10' }), at('2099-06-10')).status).toBe(T.STALE);
    expect(evaluateCycle(cycle({ lastVerifiedOn: '2099-03-12' }), at('2099-06-10')).status).toBe(T.OPEN);
  });
  it('unverified when not reviewed or undated', () => {
    expect(evaluateCycle(cycle({ reviewStatus: 'pending_review' }), at('2099-06-10')).status).toBe(T.UNVERIFIED);
    expect(evaluateCycle(cycle({ noticeDate: null }), at('2099-06-10')).status).toBe(T.UNVERIFIED);
  });
  it('invalid for bad inputs', () => {
    expect(evaluateCycle(cycle({ academicYear: '2099-05' }), at('2099-06-10')).reasons).toContain('invalid_academic_year');
    expect(evaluateCycle(cycle({ sourceUrl: 'https://fakegov.in/x' }), at('2099-06-10')).status).toBe(T.INVALID);
    expect(evaluateCycle(cycle({ lastVerifiedOn: '2100-01-01' }), at('2099-06-10')).reasons).toContain('verified_in_future');
    expect(evaluateCycle(cycle({ stages: { ...cycle().stages, studentApplicationClosesOn: '2099-02-30' } }), at('2099-06-10')).status).toBe(T.INVALID);
    expect(evaluateCycle(cycle({ stages: { ...cycle().stages, studentApplicationClosesOn: '2099-05-01' } }), at('2099-06-10')).reasons).toContain('stage_dates_out_of_order');
    expect(evaluateCycle(cycle({ noticeDate: '31-12-2099' }), at('2099-06-10')).reasons).toContain('invalid_notice_date');
  });
  it('uses the India calendar day', () => {
    const long = { maxVerificationAgeDays: 400 };
    expect(evaluateCycle(cycle(), new Date('2099-07-31T18:00:00Z'), long).status).toBe(T.CLOSING_SOON);
    expect(evaluateCycle(cycle(), new Date('2099-07-31T19:00:00Z'), long).status).toBe(T.UNDER_VERIFICATION);
  });
});

describe('indicative eligibility', () => {
  it('may be relevant when every stated condition appears met, and never says eligible', () => {
    const r = indicativeEligibility(GOOD);
    expect(r.relevance).toBe('may_be_relevant');
    expect(JSON.stringify(r)).not.toMatch(/"eligible"/);
    expect(r.disclaimer).toMatch(/not an eligibility decision/);
    expect(r.merit).toMatch(/does not guarantee/);
  });
  it.each([
    ['nerDomicile', 'no', 'domicile'], ['class12InNer', 'no', 'class12'], ['admissionStage', 'later_year_ug', 'not_first_year'], ['admissionStage', 'not_yet_admitted', 'not_admitted'],
    ['admissionStage', 'not_ug_degree', 'not_ug_degree'], ['studyMode', 'open_distance_part_time', 'mode'], ['admissionRoute', 'management_quota', 'quota'],
    ['priorDegree', 'already_has_degree', 'prior_degree'], ['parentIncomeBand', 'at_or_above_limit', 'income'], ['institutionType', 'not_listed_type', 'institution'],
  ])('%s=%s blocks (%s)', (k, v, code) => {
    const r = indicativeEligibility({ ...GOOD, [k]: v });
    expect(r.relevance).toBe('likely_not_matching');
    expect(r.blockers.map((b) => b.code)).toContain(code);
    expect(r.blockers[0].source).toMatch(/page/);
  });
  it('is unclear for unsure answers and for a declared other scholarship', () => {
    expect(indicativeEligibility({ ...GOOD, parentIncomeBand: 'unsure' }).relevance).toBe('unclear');
    const r = indicativeEligibility({ ...GOOD, otherScholarship: 'receiving_other' });
    expect(r.relevance).toBe('unclear');
    expect(r.unclear[0].code).toBe('other_scholarship');
    expect(indicativeEligibility({ ...GOOD, otherScholarship: 'unsure' }).relevance).toBe('unclear');
  });
  it('a blocker wins over unsure answers', () => {
    expect(indicativeEligibility({ ...GOOD, studyMode: 'unsure', nerDomicile: 'no' }).relevance).toBe('likely_not_matching');
  });
  it('income threshold: exactly Rs 4.50 lakh is not below the limit', () => {
    expect(INCOME_LIMIT_RUPEES).toBe(450000);
    expect(incomeBand(449999)).toBe('below_limit');
    expect(incomeBand(450000)).toBe('at_or_above_limit');
    expect(incomeBand(0)).toBe('below_limit');
    expect(() => incomeBand(-1)).toThrow(TypeError);
    expect(() => incomeBand('4,00,000')).toThrow(TypeError);
    expect(() => incomeBand(NaN)).toThrow(TypeError);
  });
  it('rejects sensitive or unknown inputs and free text', () => {
    for (const key of ['aadhaar', 'bankAccount', 'otp', 'caste', 'religion', 'disabilityDiagnosis', 'name', 'phone']) {
      expect(() => indicativeEligibility({ ...GOOD, [key]: 'x' })).toThrow(/not accepted/);
    }
    expect(() => indicativeEligibility({ ...GOOD, nerDomicile: '123456789012' })).toThrow(/must be one of/);
    expect(() => indicativeEligibility({ ...GOOD, nerDomicile: undefined })).toThrow(/must be one of/);
    expect(() => indicativeEligibility(null)).toThrow(TypeError);
    expect(() => indicativeEligibility([])).toThrow(TypeError);
  });
  it('every option is a fixed word', () => {
    for (const opts of Object.values(ANSWER_OPTIONS)) for (const o of opts) expect(o).toMatch(/^[a-z_]+$/);
  });
});

describe('renewal transitions', () => {
  const ok = { promoted: 'yes', changedCourse: 'no', changedInstitution: 'no', appliedForRenewalOnNsp: 'yes', conductAndAttendanceOk: 'yes' };
  it('continues when all conditions appear met', () => {
    expect(evaluateRenewal(ok).outcome).toBe('renewal_may_continue');
  });
  it.each([['promoted', 'no'], ['changedCourse', 'yes'], ['changedInstitution', 'yes'], ['conductAndAttendanceOk', 'no']])('%s=%s may forfeit', (k, v) => {
    const r = evaluateRenewal({ ...ok, [k]: v });
    expect(r.outcome).toBe('may_be_forfeited');
    expect(r.forfeits.length).toBe(1);
  });
  it('needs action when renewal not applied or unsure', () => {
    expect(evaluateRenewal({ ...ok, appliedForRenewalOnNsp: 'no' }).outcome).toBe('action_needed_or_unclear');
    expect(evaluateRenewal({ ...ok, appliedForRenewalOnNsp: 'not_yet_open' }).checks[0]).toMatch(/windows normally open together/);
    expect(evaluateRenewal({ ...ok, promoted: 'unsure' }).outcome).toBe('action_needed_or_unclear');
  });
  it('applies the current no-repeat rule, not the 2016 one', () => {
    expect(GUIDELINE_VERSIONS[0].facts.repeatYear.value).toMatch(/Historical rule/);
    expect(evaluateRenewal({ ...ok, promoted: 'no' }).forfeits[0]).toMatch(/forfeited/);
  });
  it('rejects unknown or missing input', () => {
    expect(() => evaluateRenewal({ ...ok, aadhaar: '1' })).toThrow(/not accepted/);
    expect(() => evaluateRenewal({ ...ok, promoted: 'maybe' })).toThrow(/must be one of/);
    expect(() => evaluateRenewal(null)).toThrow(TypeError);
  });
});

describe('expiry warnings and reviewer gate', () => {
  it('flags expired, expiring soon and ok in urgency order', () => {
    const recs = allRecords();
    const ok = expiryWarnings(recs, at('2026-12-08'));
    expect(ok.every((w) => w.level === 'ok')).toBe(true);
    expect(ok[0].expiresOn).toBe('2027-03-07');
    const soon = expiryWarnings(recs, at('2027-02-21'));
    expect(soon.every((w) => w.level === 'expiring_soon')).toBe(true);
    expect(soon[0].daysLeft).toBe(14);
    expect(expiryWarnings(recs, at('2027-02-20')).every((w) => w.level === 'ok')).toBe(true);
    const gone = expiryWarnings(recs, at('2027-03-08'));
    expect(gone.every((w) => w.level === 'expired')).toBe(true);
    expect(gone[0].daysLeft).toBe(-1);
  });
  it('invalid when a verification date is unreadable and sorts first', () => {
    const bad = { id: 'x', version: 1, lastVerifiedOn: 'soon', facts: { a: { lastVerifiedOn: '2026-12-07' } } };
    const w = expiryWarnings([...allRecords(), bad], at('2026-12-08'));
    expect(w[0]).toMatchObject({ id: 'x', level: 'invalid' });
  });
  it('addDays crosses month and year ends', () => {
    expect(addDays('2026-12-07', 90)).toBe('2027-03-07');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  const next = () => ({ ...GUIDELINE_VERSIONS[2], version: 4, history: [...GUIDELINE_VERSIONS[2].history, { version: 4, at: '2026-12-08', summary: 'test' }], facts: { ...GUIDELINE_VERSIONS[2].facts, amount: { ...GUIDELINE_VERSIONS[2].facts.amount, value: 'Changed value.' } } });
  it('lets a human review a clean new version and lists the change', () => {
    const g = reviewGate(GUIDELINE_VERSIONS[2], next(), { author: 'a', reviewer: 'b' }, at('2026-12-08'));
    expect(g.canPublish).toBe(true);
    expect(g.changes.map((c) => c.field)).toContain('facts.amount');
  });
  it('blocks same author and reviewer, missing people, no history, no version bump, bad source, missing quote', () => {
    expect(reviewGate(GUIDELINE_VERSIONS[2], next(), { author: 'a', reviewer: 'a' }, at('2026-12-08')).blockers).toContain('reviewer_must_differ_from_author');
    expect(reviewGate(GUIDELINE_VERSIONS[2], next(), {}, at('2026-12-08')).blockers).toContain('author_and_reviewer_required');
    expect(reviewGate(GUIDELINE_VERSIONS[2], { ...next(), history: [] }, { author: 'a', reviewer: 'b' }, at('2026-12-08')).blockers).toContain('missing_history_entry_for_version');
    expect(reviewGate(GUIDELINE_VERSIONS[2], { ...next(), version: 3 }, { author: 'a', reviewer: 'b' }, at('2026-12-08')).blockers.join()).toMatch(/higher version/);
    const n = next();
    n.facts = { ...n.facts, amount: { ...n.facts.amount, sourceUrl: 'https://evil.example.com/a', quote: '' } };
    const b = reviewGate(GUIDELINE_VERSIONS[2], n, { author: 'a', reviewer: 'b' }, at('2026-12-08')).blockers;
    expect(b).toEqual(expect.arrayContaining(['amount:source_not_official_https', 'amount:missing_locator_or_quote']));
    const f = reviewGate(null, { ...next(), supersessionNote: '' }, { author: 'a', reviewer: 'b' }, at('2026-12-08'));
    expect(f.blockers).toContain('missing_supersession_note');
    const fut = next();
    fut.facts = { ...fut.facts, amount: { ...fut.facts.amount, lastVerifiedOn: '2030-01-01' } };
    expect(reviewGate(null, fut, { author: 'a', reviewer: 'b' }, at('2026-12-08')).blockers).toContain('amount:bad_verified_date');
  });
});

describe('language-ready text and printable guide', () => {
  it('falls back to English and says so', () => {
    expect(statusMessage('closed')).toEqual({ text: 'Closed.', lang: 'en', fallback: false });
    expect(statusMessage('closed', 'hi')).toMatchObject({ lang: 'en', fallback: true });
    expect(() => statusMessage('nope')).toThrow(/Unknown state/);
    for (const s of Object.values(T)) expect(statusMessage(s).text.length).toBeGreaterThan(3);
  });
  it('prints deadlines only when the cycle may show them, with provenance and historical labels', () => {
    const text = printableGuide(at('2026-12-07')).join('\n');
    expect(text).toMatch(/Cycle 2026-27: unverified; deadlines not shown/);
    expect(text).not.toMatch(/student application closes/);
    expect(text).toMatch(/HISTORICAL, not current/);
    expect(text).toMatch(/date not printed/);
    expect(text).toMatch(/Never pay anyone/);
  });
  it('lists every source record with a source URL', () => {
    expect(SOURCE_RECORDS.every((s) => s.sourceUrl.startsWith('https://'))).toBe(true);
  });
});
