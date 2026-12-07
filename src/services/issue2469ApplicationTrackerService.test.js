import { describe, it, expect } from 'vitest';
import {
  MAX_APPLICATIONS,
  OFFICIAL_LABEL,
  RECHECK_AFTER_DAYS,
  STATUSES,
  TRANSITIONS,
  UNOFFICIAL_LABEL,
  addApplication,
  addGrievance,
  closeGrievance,
  createTracker,
  escalateGrievance,
  escalationGuidance,
  evaluateStatusRoute,
  exportLocal,
  importLocal,
  listGrievanceLevels,
  recordStatus,
  removeApplication,
  statusCheckGuidance,
  summarize,
  validateLocalRef,
  validateTransition,
  verifyAudit,
} from './issue2469ApplicationTrackerService.js';
import {
  GRIEVANCE_CATEGORIES, GRIEVANCE_LEVELS, JURISDICTIONS, SAFETY_NOTES, SCHEME_KINDS, STATUS_CHECK_STEPS, STATUS_ORDER,
} from '../data/issue2469TrackerData.js';

const at = (day, time = '12:00:00') => new Date(`${day}T${time}+05:30`);
const NOW = at('2026-12-07');

const withApp = (over = {}, now = at('2026-11-01')) => addApplication(createTracker(), { localRef: 'My laptop', kind: 'laptop_tablet', jurisdiction: 'central', submittedOn: '2026-10-01', ...over }, now);
const advance = (store, steps, now = at('2026-11-01')) => steps.reduce((s, [to, on]) => recordStatus(s, 'My laptop', { to, on }, now), store);

describe('status lifecycle', () => {
  it('defines exactly the seven states of the issue', () => {
    expect(STATUS_ORDER).toEqual(['submitted', 'under_review', 'query_raised', 'approved', 'rejected', 'disbursed', 'closed']);
    expect(Object.keys(STATUSES).sort()).toEqual([...STATUS_ORDER].sort());
  });

  it('allows each listed transition and refuses every other pair', () => {
    for (const from of STATUS_ORDER) {
      for (const to of STATUS_ORDER) {
        const ok = validateTransition(from, to).ok;
        expect(ok, `${from} -> ${to}`).toBe(TRANSITIONS[from].includes(to));
      }
    }
  });

  it('treats closed as final and names the reason', () => {
    expect(validateTransition('closed', 'under_review')).toMatchObject({ ok: false, reason: 'closed_is_final', allowed: [] });
  });

  it('rejects unknown states and does not trust prototype keys', () => {
    expect(validateTransition('nonsense', 'closed').reason).toBe('unknown_from_status');
    expect(validateTransition('submitted', 'toString').reason).toBe('unknown_to_status');
    expect(validateTransition('constructor', 'closed').ok).toBe(false);
  });

  it('records a full path including reconsideration after a rejection', () => {
    const s = advance(withApp(), [['under_review', '2026-10-05'], ['rejected', '2026-10-10'], ['under_review', '2026-10-20'], ['approved', '2026-10-25'], ['disbursed', '2026-11-01'], ['closed', '2026-11-01']]);
    expect(s.applications['my laptop'].status).toBe('closed');
    expect(s.applications['my laptop'].history).toHaveLength(7);
  });

  it('refuses an illegal move and leaves the store unchanged', () => {
    const s = withApp();
    expect(() => recordStatus(s, 'My laptop', { to: 'disbursed', on: '2026-10-02' }, NOW)).toThrow(/Cannot move from submitted to disbursed/);
    expect(() => recordStatus(s, 'My laptop', { to: 'approved', on: '2026-10-02' }, NOW)).toThrow();
    expect(s.applications['my laptop'].status).toBe('submitted');
    expect(s.auditLog).toHaveLength(1);
  });

  it('refuses a move out of closed', () => {
    const s = advance(withApp(), [['closed', '2026-10-02']]);
    expect(() => recordStatus(s, 'My laptop', { to: 'under_review', on: '2026-10-03' }, NOW)).toThrow(/closed_is_final/);
  });

  it('does not mutate the input store', () => {
    const s = withApp();
    const frozen = JSON.stringify(s);
    recordStatus(s, 'My laptop', { to: 'under_review', on: '2026-10-05' }, NOW);
    expect(JSON.stringify(s)).toBe(frozen);
  });
});

describe('dates in India Standard Time', () => {
  it('accepts today and refuses tomorrow, with the boundary at IST midnight', () => {
    const lastSecond = new Date('2026-12-06T18:29:59Z'); // 2026-12-06 23:59:59 IST
    const midnight = new Date('2026-12-06T18:30:00Z'); // 2026-12-07 00:00:00 IST
    expect(() => addApplication(createTracker(), { localRef: 'Boundary a', kind: 'vehicle', submittedOn: '2026-12-07' }, lastSecond)).toThrow(/future/);
    expect(addApplication(createTracker(), { localRef: 'Boundary a', kind: 'vehicle', submittedOn: '2026-12-07' }, midnight).applications['boundary a'].submittedOn).toBe('2026-12-07');
    expect(addApplication(createTracker(), { localRef: 'Boundary b', kind: 'vehicle', submittedOn: '2026-12-06' }, lastSecond).applications['boundary b']).toBeDefined();
  });

  it('refuses a status date before the previous update, and a future one', () => {
    const s = advance(withApp(), [['under_review', '2026-10-10']]);
    expect(() => recordStatus(s, 'My laptop', { to: 'approved', on: '2026-10-09' }, NOW)).toThrow(/before the previous update/);
    expect(() => recordStatus(s, 'My laptop', { to: 'approved', on: '2026-12-08' }, NOW)).toThrow(/future/);
    expect(recordStatus(s, 'My laptop', { to: 'approved', on: '2026-10-10' }, NOW).applications['my laptop'].status).toBe('approved');
  });

  it('refuses impossible and badly formatted dates', () => {
    for (const bad of ['2026-02-30', '2026-13-01', '07-12-2026', '2026-1-1', '', null, undefined, 20261207]) {
      expect(() => addApplication(createTracker(), { localRef: 'Bad date', kind: 'vehicle', submittedOn: bad }, NOW), String(bad)).toThrow();
    }
  });

  it('accepts a leap day only in a leap year', () => {
    expect(addApplication(createTracker(), { localRef: 'Leap', kind: 'vehicle', submittedOn: '2024-02-29' }, NOW)).toBeDefined();
    expect(() => addApplication(createTracker(), { localRef: 'Leap', kind: 'vehicle', submittedOn: '2026-02-29' }, NOW)).toThrow();
  });
});

describe('privacy refusal', () => {
  it('accepts a plain nickname with up to four digits', () => {
    expect(validateLocalRef('My laptop 2026')).toBe('My laptop 2026');
    expect(validateLocalRef('Raj-tablet')).toBe('Raj-tablet');
  });

  it.each([
    ['aadhaar-like', 'a 1234 5678 9012'],
    ['aadhaar words', 'my aadhaar'],
    ['phone', 'call 9876543210'],
    ['email', 'a@b.in'],
    ['otp', 'otp 123456'],
    ['bank', 'bank acct one'],
    ['official-looking number', 'TN2026LAP00012345'],
    ['five digits', 'abc12345'],
    ['starts with a digit', '1laptop'],
    ['too short', 'ab'],
    ['too long', 'a'.repeat(25)],
    ['symbols', 'name@home'],
    ['non-string', 12345],
    ['empty', ''],
  ])('refuses a reference that is %s', (_label, ref) => {
    expect(() => validateLocalRef(ref)).toThrow();
  });

  it('refuses sensitive text in notes and scheme labels, and over-long notes', () => {
    const s = withApp();
    for (const note of ['my number is 9876543210', 'acct 123456789012', 'SBIN0001234 branch', 'password: abc', 'x@y.in', '1234 5678 9012']) {
      expect(() => recordStatus(s, 'My laptop', { to: 'under_review', on: '2026-10-02', note }, NOW), note).toThrow(/identifiers|credentials|long numbers/);
    }
    expect(() => recordStatus(s, 'My laptop', { to: 'under_review', on: '2026-10-02', note: 'x'.repeat(81) }, NOW)).toThrow(/at most 80/);
    expect(() => addApplication(createTracker(), { localRef: 'Label test', kind: 'vehicle', schemeLabel: 'scheme 9876543210', submittedOn: '2026-10-01' }, NOW)).toThrow();
  });

  it('refuses a duplicate nickname in any letter case, and too many applications', () => {
    const s = withApp();
    expect(() => addApplication(s, { localRef: 'MY LAPTOP', kind: 'vehicle', submittedOn: '2026-10-01' }, NOW)).toThrow(/already used/);
    let big = createTracker();
    for (let i = 0; i < MAX_APPLICATIONS; i += 1) {
      big = addApplication(big, { localRef: `App ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`, kind: 'vehicle', submittedOn: '2026-10-01' }, NOW);
    }
    expect(() => addApplication(big, { localRef: 'One more', kind: 'vehicle', submittedOn: '2026-10-01' }, NOW)).toThrow(/At most/);
  });

  it('rejects unknown kinds and jurisdictions', () => {
    expect(() => addApplication(createTracker(), { localRef: 'Kind test', kind: 'car', submittedOn: '2026-10-01' }, NOW)).toThrow(/kind must be/);
    expect(() => addApplication(createTracker(), { localRef: 'Jur test', kind: 'vehicle', jurisdiction: 'mars', submittedOn: '2026-10-01' }, NOW)).toThrow(/jurisdiction/);
  });

  it('stores only the nickname, kind, dates and statuses, with no digits beyond dates', () => {
    const s = advance(withApp({ schemeLabel: 'ADIP laptop' }), [['under_review', '2026-10-05']]);
    const text = exportLocal(s);
    const noDates = text.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, '').replace(/\d{4}-\d{2}-\d{2}/g, '');
    expect(noDates).not.toMatch(/\d{5,}/);
    expect(noDates).not.toMatch(/@/);
  });

  it('removes an application and its grievances, leaving only a removal entry in the audit log', () => {
    let s = advance(withApp(), [['under_review', '2026-10-05']]);
    s = addGrievance(s, 'My laptop', { category: 'no_status_update', level: 1, filedOn: '2026-10-20' }, NOW);
    s = removeApplication(s, 'My laptop', NOW);
    expect(Object.keys(s.applications)).toEqual([]);
    expect(s.grievances).toEqual([]);
    expect(s.auditLog.at(-1).action).toBe('application_removed');
    expect(verifyAudit(s).ok).toBe(true);
  });
});

describe('grievances', () => {
  it('lists the categories the issue names', () => {
    expect(Object.keys(GRIEVANCE_CATEGORIES)).toEqual(expect.arrayContaining(['nomination_not_forwarded', 'district_verification_delay', 'merit_list_query', 'missing_distribution']));
  });

  it('allows a missing-distribution complaint only after approved or disbursed', () => {
    const s = withApp();
    expect(() => addGrievance(s, 'My laptop', { category: 'missing_distribution', level: 1, filedOn: '2026-10-20' }, NOW)).toThrow(/needs the status to be approved or disbursed/);
    const approved = advance(s, [['under_review', '2026-10-05'], ['approved', '2026-10-10']]);
    expect(addGrievance(approved, 'My laptop', { category: 'missing_distribution', level: 1, filedOn: '2026-10-20' }, NOW).grievances).toHaveLength(1);
    const closed = advance(approved, [['closed', '2026-10-30']]);
    expect(() => addGrievance(closed, 'My laptop', { category: 'missing_distribution', level: 1, filedOn: '2026-11-01' }, NOW)).toThrow();
  });

  it('allows a rejection dispute only if a rejection was recorded', () => {
    const s = withApp();
    expect(() => addGrievance(s, 'My laptop', { category: 'rejection_dispute', level: 1, filedOn: '2026-10-20' }, NOW)).toThrow(/recorded rejected status/);
    const rejected = advance(s, [['rejected', '2026-10-10'], ['under_review', '2026-10-15']]);
    expect(addGrievance(rejected, 'My laptop', { category: 'rejection_dispute', level: 1, filedOn: '2026-10-20' }, NOW).grievances).toHaveLength(1);
  });

  it('validates category, level and the filing day', () => {
    const s = withApp();
    expect(() => addGrievance(s, 'My laptop', { category: 'nope', level: 1, filedOn: '2026-10-20' }, NOW)).toThrow(/category must be/);
    for (const level of [0, 5, 1.5, '1', null]) expect(() => addGrievance(s, 'My laptop', { category: 'no_status_update', level, filedOn: '2026-10-20' }, NOW)).toThrow(/level must be/);
    expect(() => addGrievance(s, 'My laptop', { category: 'no_status_update', level: 1, filedOn: '2026-09-30' }, NOW)).toThrow(/before the submission day/);
    expect(() => addGrievance(s, 'My laptop', { category: 'no_status_update', level: 1, filedOn: '2026-12-08' }, NOW)).toThrow(/future/);
    expect(() => addGrievance(s, 'Unknown', { category: 'no_status_update', level: 1, filedOn: '2026-10-20' }, NOW)).toThrow(/No such application/);
  });

  it('escalates only upward, never after closing, and with ordered dates', () => {
    let s = addGrievance(withApp(), 'My laptop', { category: 'no_status_update', level: 1, filedOn: '2026-10-20' }, NOW);
    expect(() => escalateGrievance(s, 'G1', { toLevel: 1, on: '2026-10-25' }, NOW)).toThrow(/higher level/);
    expect(() => escalateGrievance(s, 'G1', { toLevel: 5, on: '2026-10-25' }, NOW)).toThrow(/higher level/);
    expect(() => escalateGrievance(s, 'G1', { toLevel: 2, on: '2026-10-19' }, NOW)).toThrow(/before the previous step/);
    s = escalateGrievance(s, 'G1', { toLevel: 3, on: '2026-10-25' }, NOW);
    expect(s.grievances[0].level).toBe(3);
    expect(() => escalateGrievance(s, 'G1', { toLevel: 2, on: '2026-10-26' }, NOW)).toThrow(/higher level/);
    s = closeGrievance(s, 'G1', { on: '2026-11-05' }, NOW);
    expect(() => escalateGrievance(s, 'G1', { toLevel: 4, on: '2026-11-06' }, NOW)).toThrow(/closed grievance/);
    expect(() => closeGrievance(s, 'G1', { on: '2026-11-06' }, NOW)).toThrow(/already closed/);
    expect(() => escalateGrievance(s, 'G9', { toLevel: 4, on: '2026-11-06' }, NOW)).toThrow(/No such grievance/);
  });
});

describe('official grievance levels', () => {
  it('labels CPGRAMS levels as an official source with the #2460 source and verified timelines', () => {
    const levels = listGrievanceLevels(NOW);
    const [l1, l2, l3, l4] = levels;
    expect(l1.label).toBe(UNOFFICIAL_LABEL);
    expect(l2.label).toBe(UNOFFICIAL_LABEL);
    expect(l3.label).toBe(OFFICIAL_LABEL);
    expect(l3.sourceUrl).toBe('https://pgportal.gov.in/');
    expect(l3.timelines.redressalDays).toMatchObject({ shown: true, days: 21 });
    expect(l4.label).toBe(OFFICIAL_LABEL);
    expect(l4.timelines.appealFilingDays).toMatchObject({ shown: true, days: 30 });
    expect(l4.timelines.appealDisposalDays).toMatchObject({ shown: true, days: 30 });
    expect(l3.facts.every((f) => f.quote && f.locator && /^https:\/\/[^/]+\.gov\.in\//.test(f.sourceUrl))).toBe(true);
  });

  it('gives the generic levels no URL, no timeline and an explicit not-verified note', () => {
    const [l1, l2] = listGrievanceLevels(NOW);
    for (const l of [l1, l2]) {
      expect(l.official).toBe(false);
      expect(l.sourceUrl).toBeNull();
      expect(l.timelines).toEqual({});
      expect(l.note).toMatch(/No (State|office)/);
    }
  });

  it('never presents stale official facts as current', () => {
    const [, , l3, l4] = listGrievanceLevels(at('2027-06-01'));
    for (const l of [l3, l4]) {
      expect(l.official).toBe(false);
      expect(l.label).toBe(UNOFFICIAL_LABEL);
      expect(l.sourceUrl).toBeNull();
      expect(l.timelines).toEqual({});
      expect(l.facts).toEqual([]);
      expect(l.note).toMatch(/stale or unverified/);
    }
  });

  it('keeps every researched record pending review and every level without a URL of its own', () => {
    for (const l of GRIEVANCE_LEVELS) expect(l.reviewStatus).toBe('pending_review');
    expect(listGrievanceLevels(NOW).every((l) => l.reviewed === false)).toBe(true);
    expect(JSON.stringify([GRIEVANCE_LEVELS, GRIEVANCE_CATEGORIES, STATUS_CHECK_STEPS])).not.toMatch(/https?:|www\./);
  });

  it('labels the order as Civic Help Setu guidance, not official', () => {
    const s = addGrievance(withApp(), 'My laptop', { category: 'no_status_update', level: 1, filedOn: '2026-11-20' }, NOW);
    const g = escalationGuidance(s, 'G1', NOW);
    expect(g.orderBasis).toBe('civic_help_setu_guidance_not_official');
    expect(g.orderNote).toMatch(/not an official escalation order/);
    expect(g.decision).toBe('none');
    expect(g.disclaimer).toMatch(/cannot promise any outcome/);
  });
});

describe('escalation guidance and official time limits', () => {
  const filed = (jurisdiction = 'central', level = 3, on = '2026-11-16') => addGrievance(withApp({ jurisdiction }), 'My laptop', { category: 'no_status_update', level, filedOn: on }, NOW);

  it('keeps the 21-day CPGRAMS limit alive through 23:59:59 IST on day 21 and passes it at midnight', () => {
    const s = filed();
    const last = escalationGuidance(s, 'G1', new Date('2026-12-07T18:29:59Z')); // 2026-12-07 23:59:59 IST, 21 days after 2026-11-16
    expect(last.daysAtThisLevel).toBe(21);
    expect(last.notes.join(' ')).toMatch(/0 day\(s\) remain/);
    const after = escalationGuidance(s, 'G1', new Date('2026-12-07T18:30:00Z')); // 2026-12-08 IST
    expect(after.daysAtThisLevel).toBe(22);
    expect(after.notes.join(' ')).toMatch(/more than the official limit of 21 days/);
    expect(after.officialLimit).toMatchObject({ days: 21, label: OFFICIAL_LABEL });
    expect(after.officialLimit.sourceUrl).toMatch(/pgportal\.gov\.in/);
  });

  it('counts the limit from the day the person moved it to CPGRAMS, not from the first filing', () => {
    let s = addGrievance(withApp(), 'My laptop', { category: 'no_status_update', level: 1, filedOn: '2026-10-05' }, NOW);
    s = escalateGrievance(s, 'G1', { toLevel: 3, on: '2026-12-01' }, NOW);
    const g = escalationGuidance(s, 'G1', NOW);
    expect(g.elapsedDays).toBe(63);
    expect(g.daysAtThisLevel).toBe(6);
    expect(g.notes.join(' ')).toMatch(/15 day\(s\) remain/);
  });

  it('shows no deadline for the 21-day limit once its facts are stale', () => {
    const g = escalationGuidance(filed(), 'G1', at('2027-06-01'));
    expect(g.officialLimit).toBeNull();
    expect(g.notes.join(' ')).toMatch(/not currently verified, so no deadline is shown/);
  });

  it('states the appeal window without inventing the day it starts from', () => {
    const g = escalationGuidance(filed('central', 4, '2026-11-20'), 'G1', NOW);
    expect(g.officialLimit.days).toBe(30);
    expect(g.notes.join(' ')).toMatch(/does not say from which event the days count, so no deadline date is calculated/);
    expect(JSON.stringify(g)).not.toMatch(/due by|deadline is 20\d\d-/);
  });

  it('shows no time limit for generic levels', () => {
    const g = escalationGuidance(filed('central', 1), 'G1', NOW);
    expect(g.officialLimit).toBeNull();
    expect(g.notes.join(' ')).toMatch(/No official time limit was read/);
    expect(g.next.level).toBe(2);
    expect(g.next.official).toBe(false);
  });

  it('warns that CPGRAMS covers Government of India schemes when the scheme is a State or unknown one', () => {
    expect(escalationGuidance(filed('state'), 'G1', NOW).jurisdictionCaveat).toMatch(/has not verified that State's own grievance portal/);
    expect(escalationGuidance(filed('unknown'), 'G1', NOW).jurisdictionCaveat).toMatch(/Check on the official scheme page/);
    expect(escalationGuidance(filed('central'), 'G1', NOW).jurisdictionCaveat).toBeNull();
    expect(escalationGuidance(filed('state', 1), 'G1', NOW).jurisdictionCaveat).toBeNull();
  });

  it('reports a closed grievance as closed and offers no next step', () => {
    const s = closeGrievance(filed(), 'G1', { on: '2026-11-30' }, NOW);
    const g = escalationGuidance(s, 'G1', NOW);
    expect(g.notes[0]).toMatch(/recorded this grievance as closed/);
    expect(g.next).toBeNull();
  });

  it('has no next level after the last one', () => {
    expect(escalationGuidance(filed('central', 4), 'G1', NOW).next).toBeNull();
  });
});

describe('status-check guidance never claims a live status', () => {
  it('always says the live status is unknown and only repeats what the person recorded', () => {
    const s = advance(withApp(), [['under_review', '2026-10-05']]);
    const g = statusCheckGuidance(s, 'My laptop', NOW);
    expect(g.liveStatusKnown).toBe(false);
    expect(g.statement).toMatch(/only what you recorded/);
    expect(g.statement).toMatch(/does not know the live status/);
    expect(g.lastRecorded).toMatchObject({ status: 'under_review', on: '2026-10-05' });
    expect(g.nextStatesYouMayRecord).toEqual(TRANSITIONS.under_review);
    expect(JSON.stringify(g)).not.toMatch(/your application is (currently|now)|has been approved|will be approved/i);
  });

  it('has steps for every status, and safety notes about no Aadhaar, OTP or agents', () => {
    for (const status of STATUS_ORDER) expect(STATUS_CHECK_STEPS[status].length).toBeGreaterThan(0);
    expect(SAFETY_NOTES.join(' ')).toMatch(/never asks for or stores Aadhaar, bank details, OTPs/);
    expect(SAFETY_NOTES.join(' ')).toMatch(/does not know the live status/);
    expect(SAFETY_NOTES.join(' ')).toMatch(/Do not pay any agent/);
  });

  it('suggests a re-check after 30 days as an app setting, with the boundary at IST midnight', () => {
    const s = withApp();
    expect(RECHECK_AFTER_DAYS).toBe(30);
    const day30 = statusCheckGuidance(s, 'My laptop', new Date('2026-10-31T18:29:59Z')); // 2026-10-31 23:59:59 IST, 30 days after 2026-10-01
    expect(day30.daysSinceRecorded).toBe(30);
    expect(day30.recheckSuggested).toBe(true);
    const before = statusCheckGuidance(s, 'My laptop', new Date('2026-10-30T18:29:59Z')); // 2026-10-30 23:59:59 IST
    expect(before.daysSinceRecorded).toBe(29);
    expect(before.recheckSuggested).toBe(false);
    expect(before.recheckBasis).toBe('app_setting_not_official');
  });

  it('does not suggest a re-check for a closed application', () => {
    const s = advance(withApp(), [['closed', '2026-10-02']]);
    expect(statusCheckGuidance(s, 'My laptop', NOW).recheckSuggested).toBe(false);
  });

  it('says plainly that no verified official status page is known unless one is supplied and verified', () => {
    const s = withApp();
    expect(statusCheckGuidance(s, 'My laptop', NOW).officialRouteNote).toMatch(/No verified official status page/);
  });

  const route = (over = {}) => ({
    id: 'r1',
    label: 'Application status',
    url: 'https://example.gov.in/status',
    fact: { value: 'Official status page.', sourceUrl: 'https://example.gov.in/scheme', locator: 'TEST DATA page 1', quote: 'status', publishedOn: null, publishedBasis: 'TEST DATA', lastVerifiedOn: '2026-12-01' },
    ...over,
  });

  it('shows a supplied route as official only with an official https address and a fresh verified fact', () => {
    expect(evaluateStatusRoute(route(), NOW)).toMatchObject({ official: true, sourceLabel: OFFICIAL_LABEL });
    expect(evaluateStatusRoute(route({ url: 'http://example.gov.in/status' }), NOW).official).toBe(false);
    expect(evaluateStatusRoute(route({ url: 'https://status-example.com/x' }), NOW).reasons).toContain('non_official_domain');
    expect(evaluateStatusRoute(route({ url: 'https://bit.ly/abc' }), NOW).reasons).toContain('shortened_or_ip_link');
    expect(evaluateStatusRoute(route({ url: null }), NOW).reasons).toContain('missing_url');
    expect(evaluateStatusRoute(route(), at('2027-06-01')).reasons).toContain('fact_stale');
    const noQuote = route();
    noQuote.fact.quote = '';
    expect(evaluateStatusRoute(noQuote, NOW).official).toBe(false);
  });

  it('puts only verified routes in the official list and the rest in the withheld list', () => {
    const g = statusCheckGuidance(withApp(), 'My laptop', NOW, { statusRoutes: [route(), route({ id: 'r2', url: 'https://example.com/x' })] });
    expect(g.officialRoutes.map((r) => r.id)).toEqual(['r1']);
    expect(g.withheldRoutes.map((r) => r.id)).toEqual(['r2']);
    expect(g.officialRouteNote).toBeNull();
  });

  it('lists open grievances for the application', () => {
    const s = addGrievance(withApp(), 'My laptop', { category: 'no_status_update', level: 1, filedOn: '2026-10-20' }, NOW);
    expect(statusCheckGuidance(s, 'My laptop', NOW).openGrievances).toEqual(['G1']);
    expect(statusCheckGuidance(closeGrievance(s, 'G1', { on: '2026-10-21' }, NOW), 'My laptop', NOW).openGrievances).toEqual([]);
  });

  it('summarizes counts and applications not updated for a while', () => {
    let s = withApp();
    s = addApplication(s, { localRef: 'Second', kind: 'vehicle', submittedOn: '2026-12-01' }, NOW);
    const sum = summarize(s, NOW);
    expect(sum.total).toBe(2);
    expect(sum.counts.submitted).toBe(2);
    expect(sum.notUpdatedForAWhile).toEqual(['My laptop']);
    expect(sum.liveStatusKnown).toBe(false);
  });
});

describe('audit log', () => {
  const built = () => {
    let s = advance(withApp(), [['under_review', '2026-10-05'], ['query_raised', '2026-10-08'], ['under_review', '2026-10-12']]);
    s = addGrievance(s, 'My laptop', { category: 'district_verification_delay', level: 1, filedOn: '2026-11-01' }, NOW);
    return escalateGrievance(s, 'G1', { toLevel: 2, on: '2026-11-10' }, NOW);
  };

  it('verifies an untouched chain, links each entry to the previous hash and keeps no notes', () => {
    const s = built();
    expect(verifyAudit(s)).toEqual({ ok: true, brokenAt: null, sealed: false });
    s.auditLog.forEach((e, i) => {
      expect(e.seq).toBe(i + 1);
      expect(e.prevHash).toBe(i === 0 ? null : s.auditLog[i - 1].hash);
      expect(Object.keys(e).sort()).toEqual(['action', 'at', 'detail', 'hash', 'prevHash', 'ref', 'seq']);
    });
  });

  it('detects a changed entry, a deleted entry, a reordered pair and a changed hash', () => {
    const s = built();
    const changed = { ...s, auditLog: s.auditLog.map((e, i) => (i === 2 ? { ...e, detail: 'approved' } : e)) };
    expect(verifyAudit(changed)).toMatchObject({ ok: false, brokenAt: 3 });
    const deleted = { ...s, auditLog: s.auditLog.filter((_, i) => i !== 1) };
    expect(verifyAudit(deleted).ok).toBe(false);
    const swapped = { ...s, auditLog: [s.auditLog[0], s.auditLog[2], s.auditLog[1], ...s.auditLog.slice(3)] };
    expect(verifyAudit(swapped).ok).toBe(false);
    const rehash = { ...s, auditLog: s.auditLog.map((e, i) => (i === 0 ? { ...e, hash: '00000000' } : e)) };
    expect(verifyAudit(rehash)).toMatchObject({ ok: false, brokenAt: 1 });
  });

  it('says the chain is not a cryptographic seal', () => {
    expect(verifyAudit(built()).sealed).toBe(false);
  });
});

describe('local export and import', () => {
  const built = () => {
    let s = advance(withApp({ schemeLabel: 'ADIP laptop' }), [['under_review', '2026-10-05'], ['approved', '2026-10-20']]);
    s = addGrievance(s, 'My laptop', { category: 'missing_distribution', level: 1, filedOn: '2026-11-15', note: 'asked office' }, NOW);
    return s;
  };

  it('round-trips a store and keeps the audit chain valid', () => {
    const s = built();
    const back = importLocal(exportLocal(s));
    expect(back).toEqual(s);
    expect(verifyAudit(back).ok).toBe(true);
  });

  it('refuses text that is not a tracker file', () => {
    for (const bad of ['', 'nope', '{}', '[]', '{"schemaVersion":2}']) expect(() => importLocal(bad), bad).toThrow(/Not a valid tracker file/);
  });

  const tamper = (fn) => {
    const data = JSON.parse(exportLocal(built()));
    fn(data);
    return JSON.stringify(data);
  };

  it('refuses a file whose audit log was edited', () => {
    expect(() => importLocal(tamper((d) => { d.auditLog[1].detail = 'approved'; }))).toThrow(/audit log does not verify/);
    expect(() => importLocal(tamper((d) => { d.auditLog.pop(); d.auditLog[0].prevHash = 'x'; }))).toThrow(/audit log does not verify/);
  });

  it('refuses a file with an identifier in a note, a nickname or a scheme label', () => {
    expect(() => importLocal(tamper((d) => { d.applications['my laptop'].history[1].note = 'call 9876543210'; }))).toThrow(/identifiers|credentials/);
    expect(() => importLocal(tamper((d) => { d.applications['my laptop'].schemeLabel = 'a@b.in'; }))).toThrow();
    expect(() => importLocal(tamper((d) => { const r = d.applications['my laptop']; r.localRef = 'TN2026LAP00012345'; }))).toThrow();
  });

  it('refuses an illegal history, a status that disagrees with it, and a grievance without an application', () => {
    expect(() => importLocal(tamper((d) => { d.applications['my laptop'].history[1].status = 'disbursed'; }))).toThrow(/illegal step|does not match/);
    expect(() => importLocal(tamper((d) => { d.applications['my laptop'].status = 'closed'; }))).toThrow(/does not match history/);
    expect(() => importLocal(tamper((d) => { d.grievances[0].localRef = 'Ghost'; }))).toThrow(/unknown application/);
    expect(() => importLocal(tamper((d) => { d.applications['my laptop'].history[2].on = '2026-02-30'; }))).toThrow(/invalid/);
  });

  it('refuses a forged audit entry even when its hash chain is recomputed', () => {
    const fnv = (str) => {
      let h = 0x811c9dc5;
      for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
      return h.toString(16).padStart(8, '0');
    };
    const forged = tamper((d) => {
      d.auditLog[1].detail = 'phone 9876543210';
      let prev = null;
      d.auditLog = d.auditLog.map((e) => {
        const next = { seq: e.seq, at: e.at, action: e.action, ref: e.ref, detail: e.detail, prevHash: prev };
        prev = fnv(JSON.stringify(next));
        return { ...next, hash: prev };
      });
    });
    expect(() => importLocal(forged)).toThrow(/Audit entry is invalid/);
  });

  it('refuses too many applications', () => {
    const data = JSON.parse(exportLocal(withApp()));
    const template = data.applications['my laptop'];
    for (let i = 0; i <= MAX_APPLICATIONS; i += 1) {
      const ref = `App ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`;
      data.applications[ref.toLowerCase()] = { ...template, localRef: ref };
    }
    expect(() => importLocal(JSON.stringify(data))).toThrow(/Too many/);
  });
});

describe('configuration', () => {
  it('offers the scheme kinds and jurisdictions as labelled options', () => {
    expect(Object.keys(SCHEME_KINDS)).toEqual(expect.arrayContaining(['laptop_tablet', 'assistive_device', 'vehicle']));
    expect(Object.keys(JURISDICTIONS)).toEqual(['central', 'state', 'unknown']);
  });
});
