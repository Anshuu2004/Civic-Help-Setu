import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  CATEGORIES,
  INCIDENT_TERMS,
  ROLES,
  STATES,
  STATUS_MESSAGES,
  TRANSITIONS,
  SafetyReportError,
  canonicalJson,
  cellOf,
  cleanDescription,
  createSafetyReportService,
  findForbiddenFields,
  looksLikePersonalIncident,
  missingLocaleKeys,
  neighbourCellIds,
  sha256Hex,
  verifyAuditChain,
} from './womenSafetyInfrastructureReportService';

// All fixtures are SYNTHETIC: made-up coordinates near (10.000, 20.000), no real place or person.
const NOW = Date.UTC(2026, 11, 8, 6, 0, 0);
const HOUR = 3600000;
const DAY = 86400000;
const SALT = 'synthetic-test-salt-0001';
const TRIAGE = { id: 'tri-a', role: 'triage_officer' };
const TRIAGE_B = { id: 'tri-b', role: 'triage_officer' };
const CREW = { id: 'crew-1', role: 'field_crew' };
const COUNTER = { id: 'counter-1', role: 'counter_staff' };
const SYSTEM = { id: 'rules', role: 'system' };
const HASH = 'a'.repeat(64);

function make(extra = {}) {
  let t = NOW;
  const clock = { advance: (ms) => { t += ms; } };
  const svc = createSafetyReportService({ now: () => t, salt: SALT, ...extra });
  return { svc, clock };
}

const report = (over = {}) => ({
  category: 'street_light_out',
  lat: 10.0004,
  lng: 20.0004,
  description: 'Three lamps out along the footpath near the bus stop.',
  lightsOutCount: 3,
  nearTransitOrCrossing: true,
  ...over,
});

const idOf = (svc, out) => svc.listIds().find((id) => svc.getRaw(id).ref === out.ref);

describe('crypto helpers (shared block)', () => {
  it('sha256 matches node crypto and canonicalJson is order independent', () => {
    for (const s of ['', 'abc', 'x'.repeat(64), 'x'.repeat(200)]) expect(sha256Hex(s)).toBe(createHash('sha256').update(s).digest('hex'));
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
  });
});

describe('infrastructure-only intake', () => {
  it('accepts a valid report and returns a reference and a one-time follow-up secret', () => {
    const { svc } = make();
    const out = svc.submitReport(report());
    expect(out.ref).toMatch(/^SAF-[0-9A-F]{8}$/);
    expect(out.followUpSecret.length).toBeGreaterThanOrEqual(8);
    expect(out.state).toBe(STATES.TRIAGE);
    const raw = JSON.stringify(svc.getRaw(idOf(svc, out)));
    expect(raw).not.toContain(out.followUpSecret);
  });

  it('keeps only a coarse site cell, never the exact point', () => {
    const { svc } = make();
    const out = svc.submitReport(report({ lat: 10.00049, lng: 20.00051 }));
    const raw = svc.getRaw(idOf(svc, out));
    expect(raw.site).toEqual({ id: '10000:20001', la: 10000, ln: 20001 });
    expect(JSON.stringify(raw)).not.toMatch(/10\.0004|20\.0005/);
  });

  it('rejects fields about people, vehicles, risk scores and exact locations at any depth', () => {
    const { svc } = make();
    const bad = [{ name: 'A' }, { phone: '1' }, { suspect: 'x' }, { victim: 'x' }, { vehicleNumber: 'x' }, { riskScore: 5 }, { dangerScore: 5 }, { meta: { exactLocation: 'x' } }, { deviceId: 'd' }, { ip: '1.1.1.1' }, { base64: 'x' }];
    for (const b of bad) expect(() => svc.submitReport(report(b))).toThrow(SafetyReportError);
    expect(findForbiddenFields({ a: { gps: 1 } })).toEqual(['a.gps']);
  });

  it('redirects personal-incident wording and does not store the text', () => {
    const { svc } = make();
    for (const term of INCIDENT_TERMS) {
      let err;
      try { svc.submitReport(report({ description: `A man ${term} near the lamp` })); } catch (e) { err = e; }
      expect(err.code).toBe('incident_redirect');
    }
    expect(svc.listIds()).toHaveLength(0);
    expect(looksLikePersonalIncident('Lamp is broken')).toBe(false);
    expect(looksLikePersonalIncident('He was FOLLOWING ME')).toBe(true);
  });

  it('validates category, channel, location, text and secret', () => {
    const { svc } = make();
    expect(() => svc.submitReport(report({ category: 'nope' }))).toThrow(/category/);
    expect(() => svc.submitReport(report({ channel: 'fax' }))).toThrow(/channel/);
    expect(() => svc.submitReport(report({ lat: 91 }))).toThrow(/lat/);
    expect(() => svc.submitReport(report({ lat: 'x' }))).toThrow(/lat/);
    expect(() => svc.submitReport(report({ lng: NaN }))).toThrow(/lat/);
    expect(() => svc.submitReport(report({ description: '<img src=x>' }))).toThrow(/markup/);
    expect(() => svc.submitReport(report({ description: 'call 98765 43210' }))).toThrow(/phone|identity/);
    expect(() => svc.submitReport(report({ description: 'x'.repeat(281) }))).toThrow(/longer/);
    expect(() => svc.submitReport(report({ description: 5 }))).toThrow(SafetyReportError);
    expect(() => svc.submitReport(report({ followUpSecret: 'short' }))).toThrow(/followUpSecret/);
    expect(() => svc.submitReport(null)).toThrow(SafetyReportError);
    expect(() => createSafetyReportService({ salt: 'short' }).submitReport(report())).toThrow(/salt/);
    expect(cleanDescription(undefined, 10)).toBe('');
  });

  it('cell helpers behave at boundaries', () => {
    expect(cellOf(-0.0004, 0.0004, 3).id).toBe('0:0');
    expect(cellOf(90, 180, 3).id).toBe('90000:180000');
    expect(neighbourCellIds(cellOf(10, 20, 3))).toHaveLength(9);
  });
});

describe('evidence provenance and privacy', () => {
  const ev = (over = {}) => ({ kind: 'infrastructure_photo', noPeopleVisible: true, contentHash: HASH, capturedAt: NOW - HOUR, ...over });

  it('stores only metadata with capture and receipt times', () => {
    const { svc } = make();
    const out = svc.submitReport(report({ evidence: [ev()] }));
    const raw = svc.getRaw(idOf(svc, out));
    expect(raw.evidence[0]).toEqual({ kind: 'infrastructure_photo', contentHash: HASH, capturedAt: new Date(NOW - HOUR).toISOString(), receivedAt: new Date(NOW).toISOString(), source: 'reporter_device', problems: [] });
  });

  it('refuses evidence that is not a declared people-free infrastructure photo', () => {
    const { svc } = make();
    expect(() => svc.submitReport(report({ evidence: [ev({ noPeopleVisible: false })] }))).toThrow(/free of people/);
    expect(() => svc.submitReport(report({ evidence: [ev({ kind: 'selfie' })] }))).toThrow(/infrastructure photos/);
    expect(() => svc.submitReport(report({ evidence: [ev({ contentHash: 'zz' })] }))).toThrow(/SHA-256/);
    expect(() => svc.submitReport(report({ evidence: 'x' }))).toThrow(/list/);
    expect(() => svc.submitReport(report({ evidence: [null] }))).toThrow(/object/);
    expect(() => svc.submitReport(report({ evidence: Array(5).fill(ev()) }))).toThrow(/At most/);
    expect(() => svc.submitReport(report({ evidence: [{ ...ev(), photo: 'x' }] }))).toThrow(/forbidden|Personal/i);
  });

  it('flags stale, future-dated and untimed evidence for the reviewer without rejecting the report', () => {
    const { svc } = make();
    const stale = svc.submitReport(report({ evidence: [ev({ capturedAt: NOW - 15 * DAY })] }));
    const future = svc.submitReport(report({ lat: 11, evidence: [ev({ capturedAt: NOW + HOUR })] }));
    const none = svc.submitReport(report({ lat: 12, evidence: [ev({ capturedAt: 'garbage' })] }));
    const codes = (o) => svc.getRaw(idOf(svc, o)).flags.map((f) => f.code);
    expect(codes(stale)).toContain('evidence_stale');
    expect(codes(future)).toContain('capture_time_in_future');
    expect(codes(none)).toContain('capture_time_missing');
    const edge = svc.submitReport(report({ lat: 13, evidence: [ev({ capturedAt: NOW - 14 * DAY })] }));
    expect(codes(edge)).toEqual([]);
  });
});

describe('urgency rules (advisory, ordering only)', () => {
  it('explains every point and keeps confidence in range', () => {
    const { svc } = make();
    const u = svc.assessUrgency(report({ affectsAccessibleRoute: true }), 2);
    expect(u.factors.map((f) => f.factor)).toEqual(['category_base', 'near_transit_or_crossing', 'three_or_more_lights_out', 'affects_accessible_route', 'corroborated_by_other_reports']);
    expect(u.points).toBe(u.factors.reduce((s, f) => s + f.points, 0));
    expect(u.tierName).toBe('urgent');
    expect(u.reviewRequired).toBe(true);
    expect(u.use).toBe('ordering_only');
    expect(u.confidence).toBeGreaterThan(0);
    expect(u.confidence).toBeLessThanOrEqual(1);
  });

  it('tier boundaries: base-only routine, +1 soon, 4 points urgent', () => {
    const { svc } = make();
    expect(svc.assessUrgency({ category: 'sightline_obstruction' }).tierName).toBe('routine');
    expect(svc.assessUrgency({ category: 'street_light_out' }).tierName).toBe('routine');
    expect(svc.assessUrgency({ category: 'street_light_out', nearTransitOrCrossing: true }).tierName).toBe('soon');
    expect(svc.assessUrgency({ category: 'dark_stretch', nearTransitOrCrossing: true }).tierName).toBe('soon');
    expect(svc.assessUrgency({ category: 'dark_stretch', nearTransitOrCrossing: true, lightsOutCount: 3 }).tierName).toBe('urgent');
    expect(svc.assessUrgency({ category: 'dark_stretch', lightsOutCount: 2 }).points).toBe(2);
  });

  it('no field or score ever refers to a person or an area being unsafe', () => {
    const { svc } = make();
    const out = svc.submitReport(report());
    const text = JSON.stringify(svc.getRaw(idOf(svc, out)).urgency);
    expect(text).not.toMatch(/person|woman|women|danger|unsafe area|risk/i);
  });
});

describe('duplicates, merging and routing', () => {
  it('links same-category reports in the same or neighbouring cell, not elsewhere', () => {
    const { svc } = make();
    const a = svc.submitReport(report());
    const b = svc.submitReport(report({ lat: 10.001, lng: 20.001 })); // neighbour cell
    const c = svc.submitReport(report({ lat: 10.01, lng: 20.01 })); // far
    const d = svc.submitReport(report({ category: 'dark_stretch' }));
    expect(svc.getRaw(idOf(svc, b)).duplicates).toEqual([idOf(svc, a)]);
    expect(svc.getRaw(idOf(svc, c)).duplicates).toEqual([]);
    expect(svc.getRaw(idOf(svc, d)).duplicates).toEqual([]);
    expect(svc.getRaw(idOf(svc, b)).flags[0].code).toBe('possible_duplicate');
  });

  it('does not match outside the window', () => {
    const { svc, clock } = make();
    svc.submitReport(report());
    clock.advance(46 * DAY);
    expect(svc.getRaw(idOf(svc, svc.submitReport(report()))).duplicates).toEqual([]);
  });

  it('a person merges duplicates; counts carry over; categories must match', () => {
    const { svc } = make();
    const a = idOf(svc, svc.submitReport(report()));
    const b = idOf(svc, svc.submitReport(report()));
    const other = idOf(svc, svc.submitReport(report({ category: 'blocked_path', lat: 30 })));
    expect(() => svc.mergeInto(b, a, COUNTER)).toThrow(/may not/);
    expect(() => svc.mergeInto(b, b, TRIAGE)).toThrow(/itself/);
    expect(() => svc.mergeInto(b, other, TRIAGE)).toThrow(/same category/);
    svc.mergeInto(b, a, TRIAGE);
    expect(svc.getRaw(b).state).toBe(STATES.MERGED);
    expect(svc.getRaw(a).mergedCount).toBe(1);
  });

  it('routes by category default and falls back safely when the external lookup fails', () => {
    const calls = [];
    const { svc } = make({ lookupDepartment: (cell, cat) => { calls.push([cell, cat]); throw new Error('down'); } });
    const id = idOf(svc, svc.submitReport(report()));
    svc.transition(id, STATES.VERIFIED, { actor: TRIAGE });
    const v = svc.routeReport(id, SYSTEM);
    expect(v.state).toBe(STATES.ASSIGNED);
    expect(v.routing.department).toBe('electrical');
    expect(v.routing.degraded).toBe(true);
    expect(v.flags.map((f) => f.code)).toContain('routing_lookup_failed');
    expect(calls).toHaveLength(1);
  });

  it('uses a valid lookup answer and ignores a malformed one', () => {
    const { svc } = make({ lookupDepartment: (cell, cat) => (cat === 'street_light_out' ? 'ward_electrical_7' : 'Bad Value!') });
    const a = idOf(svc, svc.submitReport(report()));
    const b = idOf(svc, svc.submitReport(report({ category: 'blocked_path', lat: 30 })));
    for (const id of [a, b]) svc.transition(id, STATES.VERIFIED, { actor: TRIAGE });
    expect(svc.routeReport(a, SYSTEM).routing.department).toBe('ward_electrical_7');
    expect(svc.routeReport(b, SYSTEM).routing.degraded).toBe(true);
  });
});

describe('workflow, human review and four eyes', () => {
  it('only a triage officer can mark a report not actionable, with a reason', () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitReport(report()));
    expect(() => svc.transition(id, STATES.NOT_ACTIONABLE, { actor: SYSTEM, reasonCode: 'x', reason: 'auto' })).toThrow(/may not/);
    expect(() => svc.transition(id, STATES.NOT_ACTIONABLE, { actor: TRIAGE })).toThrow(/reason/);
    svc.transition(id, STATES.NOT_ACTIONABLE, { actor: TRIAGE, reasonCode: 'outside_jurisdiction', reason: 'This road belongs to another authority; counter staff can help forward it.' });
    expect(svc.getRaw(id).decisions[0]).toMatchObject({ reviewRouteShown: true, nonDigitalAlternativeShown: true });
    for (const targets of Object.values(TRANSITIONS)) if (targets.not_actionable) expect(targets.not_actionable).not.toContain('system');
  });

  it('review of a not-actionable decision needs a different officer', () => {
    const { svc } = make();
    const out = svc.submitReport(report());
    const id = idOf(svc, out);
    svc.transition(id, STATES.NOT_ACTIONABLE, { actor: TRIAGE, reasonCode: 'dup', reason: 'Looks like a duplicate of another report.' });
    svc.requestReview(out.ref, out.followUpSecret, { reason: 'It is a different lamp, three posts further on.' });
    expect(svc.getRaw(id).state).toBe(STATES.REVIEW_REQUESTED);
    expect(() => svc.transition(id, STATES.VERIFIED, { actor: TRIAGE })).toThrow(/different officer/);
    expect(() => svc.transition(id, STATES.CLOSED, { actor: TRIAGE })).toThrow(/different officer/);
    svc.transition(id, STATES.VERIFIED, { actor: TRIAGE_B, reasonCode: 'review_upheld' });
    expect(svc.getRaw(id).state).toBe(STATES.VERIFIED);
  });

  it('full path to resolution needs a work order, and resolution can be reviewed', () => {
    const { svc } = make();
    const out = svc.submitReport(report());
    const id = idOf(svc, out);
    svc.transition(id, STATES.VERIFIED, { actor: TRIAGE });
    svc.routeReport(id, TRIAGE);
    svc.transition(id, STATES.IN_PROGRESS, { actor: CREW });
    expect(() => svc.transition(id, STATES.RESOLVED, { actor: CREW })).toThrow(/work order/);
    expect(() => svc.transition(id, STATES.RESOLVED, { actor: CREW, evidence: { workOrderRef: 'bad ref!' } })).toThrow(/work order/);
    svc.transition(id, STATES.RESOLVED, { actor: CREW, evidence: { workOrderRef: 'WO-1', afterEvidence: [{ kind: 'infrastructure_photo', noPeopleVisible: true, contentHash: HASH, capturedAt: NOW }] } });
    expect(svc.getRaw(id).resolution.workOrderRef).toBe('WO-1');
    expect(svc.statusView(out.ref, out.followUpSecret).canRequestReview).toBe(true);
    svc.requestReview(out.ref, out.followUpSecret, { reason: 'The lamp is still dark at night.' });
    expect(svc.getRaw(id).state).toBe(STATES.REVIEW_REQUESTED);
  });

  it('rejects illegal moves, missing actors and unknown ids', () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitReport(report()));
    expect(() => svc.transition(id, STATES.RESOLVED, { actor: CREW })).toThrow(/Cannot move/);
    expect(() => svc.transition(id, STATES.VERIFIED, {})).toThrow(/actor/);
    expect(() => svc.transition('nope', STATES.VERIFIED, { actor: TRIAGE })).toThrow(/No such/);
    expect(() => svc.transition(id, STATES.VERIFIED, { actor: CREW })).toThrow(/may not/);
  });
});

describe('reporter access and identity protection', () => {
  it('status needs reference AND secret and gives the same error for every miss', () => {
    const { svc } = make();
    const out = svc.submitReport(report({ followUpSecret: 'my-own-secret-1' }));
    expect(svc.statusView(out.ref, 'my-own-secret-1').state).toBe(STATES.TRIAGE);
    const msgs = new Set();
    for (const [r, s] of [[out.ref, 'wrong-secret-11'], ['SAF-00000000', 'my-own-secret-1'], [out.ref, undefined], [undefined, undefined]]) {
      try { svc.statusView(r, s); } catch (e) { msgs.add(e.message + e.code); }
    }
    expect(msgs.size).toBe(1);
  });

  it('stores no reporter identity and different salts give different hashes', () => {
    const a = make({ salt: 'salt-aaaaaaaaaaaaaaaa' }).svc;
    const b = make({ salt: 'salt-bbbbbbbbbbbbbbbb' }).svc;
    const oa = a.submitReport(report({ followUpSecret: 'same-secret-1' }));
    const ob = b.submitReport(report({ followUpSecret: 'same-secret-1' }));
    expect(a.getRaw(idOf(a, oa)).reporter.secretHash).not.toBe(b.getRaw(idOf(b, ob)).reporter.secretHash);
    expect(a.getRaw(idOf(a, oa)).reporter.anonymous).toBe(true);
  });

  it('role views never expose the secret hash and give reporters minimal fields', () => {
    const { svc } = make();
    const out = svc.submitReport(report());
    const id = idOf(svc, out);
    for (const role of Object.values(ROLES)) {
      if (role === 'analyst') { expect(() => svc.view(id, role)).toThrow(/no per-report access/); continue; }
      expect(JSON.stringify(svc.view(id, role))).not.toMatch(/secretHash/);
    }
    expect(Object.keys(svc.view(id, 'reporter')).sort()).toEqual(['category', 'ref', 'state']);
    expect(svc.view(id, 'field_crew').audit).toBeUndefined();
  });

  it('status view has no description, location or evidence and cites sources', () => {
    const { svc } = make();
    const out = svc.submitReport(report({ evidence: [{ kind: 'infrastructure_photo', noPeopleVisible: true, contentHash: HASH, capturedAt: NOW }] }));
    const s = svc.statusView(out.ref, out.followUpSecret);
    expect(JSON.stringify(s)).not.toMatch(/Three lamps|10000|aaaa/);
    expect(s.citations).toHaveLength(3);
    for (const c of s.citations) expect(c).toMatchObject({ lastVerified: '2026-12-08', url: null, status: 'unverified-placeholder' });
    expect(s.nonDigitalOptions.map((o) => o.channel)).toEqual(['counter', 'phone', 'paper']);
  });

  it('corrections are added without changing state', () => {
    const { svc } = make();
    const out = svc.submitReport(report());
    const r = svc.addCorrection(out.ref, out.followUpSecret, { note: 'The lamp is on the other side of the road.' });
    expect(r).toMatchObject({ state: STATES.TRIAGE, openReviews: 1 });
    expect(() => svc.addCorrection(out.ref, 'wrong-secret-xx', { note: 'x' })).toThrow(/No report/);
    expect(() => svc.requestReview(out.ref, out.followUpSecret, { reason: '' })).toThrow(/Please say/);
  });
});

describe('infrastructure-only trend map', () => {
  function seed(svc, n, over = {}) {
    for (let i = 0; i < n; i += 1) svc.submitReport(report({ lat: 10.001 + i * 0.0001, lng: 20.001, ...over }));
  }

  it('hides small cells and reports counts with a non-danger notice', () => {
    const { svc } = make();
    seed(svc, 3);
    svc.submitReport(report({ lat: 40, lng: 40 }));
    const map = svc.trendMap();
    expect(map.cells).toHaveLength(1);
    expect(map.suppressedCells).toBe(1);
    expect(map.cells[0]).toMatchObject({ category: 'street_light_out', total: 3, open: 3, resolved: 0 });
    expect(map.notice).toMatch(/Not a safety score/);
    expect(map.kind).toBe('infrastructure_issue_counts');
    expect(map.cells[0].confidence).toBeLessThanOrEqual(1);
  });

  it('threshold boundary: 2 hidden, 3 shown; merged reports counted once under the target', () => {
    const { svc } = make();
    seed(svc, 2);
    expect(svc.trendMap().cells).toHaveLength(0);
    const ids = svc.listIds();
    seed(svc, 1);
    expect(svc.trendMap().cells[0].total).toBe(3);
    svc.mergeInto(ids[1], ids[0], TRIAGE);
    expect(svc.trendMap().cells[0].total).toBe(3);
  });

  it('contains no per-report, reporter, time-of-day or ranking data and is deterministic', () => {
    const { svc } = make();
    seed(svc, 4);
    const a = JSON.stringify(svc.trendMap());
    expect(a).toBe(JSON.stringify(svc.trendMap()));
    expect(a).not.toMatch(/SAF-|sr-|secret|createdAt|rank|danger score/i);
  });

  it('respects the time range', () => {
    const { svc } = make();
    seed(svc, 3);
    expect(svc.trendMap({ sinceMs: NOW + DAY }).cells).toHaveLength(0);
  });
});

describe('audit, SLA, notifications, offline and retention', () => {
  it('audit chain verifies and detects edits', () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitReport(report()));
    svc.transition(id, STATES.VERIFIED, { actor: TRIAGE });
    const raw = svc.getRaw(id);
    expect(verifyAuditChain(raw).ok).toBe(true);
    raw.audit[0].category = 'blocked_path';
    expect(verifyAuditChain(raw)).toEqual({ ok: false, brokenAt: 0 });
  });

  it('lists overdue work by tier SLA and flags resolved-but-unconfirmed, never auto-closing', () => {
    const { svc, clock } = make();
    const id = idOf(svc, svc.submitReport(report({ nearTransitOrCrossing: true })));
    svc.transition(id, STATES.VERIFIED, { actor: TRIAGE });
    svc.routeReport(id, SYSTEM);
    expect(svc.overdue()).toEqual([]);
    clock.advance(121 * HOUR);
    const o = svc.overdue();
    expect(o).toHaveLength(1);
    expect(o[0].hoursLate).toBeGreaterThan(0);
    svc.transition(id, STATES.IN_PROGRESS, { actor: CREW });
    svc.transition(id, STATES.RESOLVED, { actor: CREW, evidence: { workOrderRef: 'WO-2' } });
    expect(svc.overdue()).toEqual([]);
    clock.advance(15 * DAY);
    expect(svc.staleResolved()).toEqual([id]);
    expect(svc.getRaw(id).state).toBe(STATES.RESOLVED);
  });

  it('a notifier outage never blocks the report; messages carry no identity or location', async () => {
    let down = true;
    const sent = [];
    const { svc } = make({ notify: async (m) => { if (down) throw new Error('503'); sent.push(m); } });
    const out = svc.submitReport(report());
    const id = idOf(svc, out);
    expect(svc.getRaw(id).state).toBe(STATES.TRIAGE);
    expect((await svc.flushNotifications(id)).failed).toBeGreaterThan(0);
    down = false;
    expect((await svc.flushNotifications(id)).failed).toBe(0);
    expect(Object.keys(sent[0]).sort()).toEqual(['language', 'ref', 'state']);
    expect(JSON.stringify(sent)).not.toMatch(/lamps|10000/);
  });

  it('gives up after 5 attempts and points to counter or phone', async () => {
    const { svc } = make();
    const id = idOf(svc, svc.submitReport(report()));
    for (let i = 0; i < 6; i += 1) await svc.flushNotifications(id);
    expect(svc.getRaw(id).outbox.every((n) => n.status === 'gave_up_use_counter_or_phone')).toBe(true);
  });

  it('offline batch is ordered, idempotent and reports rejects, including incident redirects', () => {
    const { svc } = make();
    const ops = [
      { opId: 'op-2', clientSeq: 2, kind: 'submit', capturedAt: '2026-12-07T09:00:00Z', payload: report({ lat: 11 }) },
      { opId: 'op-1', clientSeq: 1, kind: 'submit', capturedAt: '2026-12-07T08:00:00Z', payload: report() },
      { opId: 'op-3', clientSeq: 3, kind: 'submit', payload: report({ description: 'someone was following me' }) },
      { opId: 'op-4', clientSeq: 4, kind: 'other' },
      { opId: 'bad id', clientSeq: 5, kind: 'submit', payload: report() },
    ];
    const first = svc.applyOfflineBatch(ops, COUNTER);
    expect(first.map((r) => `${r.opId}:${r.status}`)).toEqual(['op-1:applied', 'op-2:applied', 'op-3:rejected', 'op-4:rejected', 'bad id:rejected']);
    expect(first.find((r) => r.opId === 'op-3').code).toBe('incident_redirect');
    expect(first[0].followUpSecret).toBeTruthy();
    expect(svc.applyOfflineBatch(ops, COUNTER).filter((r) => r.status === 'duplicate')).toHaveLength(2);
    expect(svc.listIds()).toHaveLength(2);
    expect(svc.getRaw(svc.listIds()[0]).channel).toBe('counter');
  });

  it('purges descriptions, evidence hashes and reporter data after retention', () => {
    const { svc, clock } = make({ config: { retentionDaysAfterClose: 10 } });
    const out = svc.submitReport(report({ evidence: [{ kind: 'infrastructure_photo', noPeopleVisible: true, contentHash: HASH, capturedAt: NOW }] }));
    const id = idOf(svc, out);
    svc.transition(id, STATES.NOT_ACTIONABLE, { actor: TRIAGE, reasonCode: 'dup', reason: 'Already being handled elsewhere.' });
    svc.closeReport(id, TRIAGE);
    expect(svc.retentionDue()).toEqual([]);
    clock.advance(10 * DAY);
    expect(svc.purgeDue()).toEqual([id]);
    const raw = svc.getRaw(id);
    expect(raw.description).toBe('');
    expect(raw.reporter).toEqual({ anonymous: true, purged: true });
    expect(JSON.stringify(raw)).not.toContain(HASH);
    expect(verifyAuditChain(raw).ok).toBe(true);
    expect(svc.purgeDue()).toEqual([]);
  });
});

describe('locale fallback and mobile-friendly text', () => {
  it('every state has strings; incomplete or unknown locales fall back to English', () => {
    expect(missingLocaleKeys(STATUS_MESSAGES.en)).toEqual([]);
    expect(missingLocaleKeys(STATUS_MESSAGES['x-pseudo'])).toEqual([]);
    const { svc } = make({ locales: { 'xx-bad': { received: ['a', 'b'] } } });
    const out = svc.submitReport(report());
    expect(svc.statusView(out.ref, out.followUpSecret, 'x-pseudo').language).toBe('x-pseudo');
    expect(svc.statusView(out.ref, out.followUpSecret, 'xx-bad').language).toBe('en');
    expect(svc.statusView(out.ref, out.followUpSecret, 'fr').language).toBe('en');
  });

  it('English strings are short, ASCII and categories have labels', () => {
    for (const [h, n] of Object.values(STATUS_MESSAGES.en)) {
      expect(h.length).toBeLessThanOrEqual(40);
      expect(n.length).toBeLessThanOrEqual(120);
      expect(/^[\x20-\x7e]+$/.test(h + n)).toBe(true);
    }
    for (const c of Object.values(CATEGORIES)) expect(c.label.length).toBeGreaterThan(5);
  });
});

describe('abuse', () => {
  it('prototype-pollution keys are inert and references stay unique', () => {
    const { svc } = make();
    const evil = JSON.parse('{"category":"street_light_out","lat":10,"lng":20,"__proto__":{"polluted":true}}');
    svc.submitReport(evil);
    expect({}.polluted).toBeUndefined();
    const refs = new Set();
    for (let i = 0; i < 150; i += 1) refs.add(svc.submitReport(report({ lat: i / 100 })).ref);
    expect(refs.size).toBe(150);
  });
});
