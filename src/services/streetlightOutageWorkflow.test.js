import { describe, it, expect } from 'vitest';
import {
  WORKFLOW_VERSION,
  validateJurisdictions,
  publicJurisdiction,
  resolveStreetlightRole,
  can,
  isJurisdictionAuthorized,
  scopeTouchesJurisdiction,
  pseudonymousRef,
  validateCitizenReport,
  assessCitizenReport,
  createOutageRecord,
  findMergeTarget,
  planIngest,
  verifyOutage,
  updateOutage,
  resolveOutage,
  assessPriority,
  sortByPriority,
  feederClusters,
  publicOutageView,
  trackingView,
  staffOutageView,
  buildAuditEntry,
  verifyAuditEntries,
  workflowCatalog,
} from './streetlightOutageWorkflow.js';
import { verifyAuditChain, outageAnalytics, RULE_VERSION } from './streetlightOutageService.js';
import { DEMO_STREETLIGHT_JURISDICTIONS } from '../data/streetlightOutageJurisdictions.js';

// All fixtures are SYNTHETIC (see src/data/streetlightOutageJurisdictions.js).
const J = DEMO_STREETLIGHT_JURISDICTIONS[0];
const NOW_MS = Date.parse('2026-12-08T18:30:00Z'); // 00:00 local (UTC+5:30), inside the night band
const iso = (ms) => new Date(ms).toISOString();
const NOW = iso(NOW_MS);
const H = 3600000;
const pole = (id) => J.poles.find((p) => p.id === id);
const input = (over = {}) => ({
  reportId: 'SL-ABCD-EFGH-JKMN-PQRS',
  jurisdiction: 'demo-city',
  location: { lat: 30.70001, lon: 76.70001 },
  observedAt: '2026-12-08T17:00:00Z', // 22:30 local
  poleCode: 'DC-W1-001',
  declaredState: 'off',
  ...over,
});
const codeN = (n) => `SL-${String.fromCharCode(65 + (n % 26)).repeat(4)}-EFGH-JKMN-${String.fromCharCode(65 + ((n * 7) % 26)).repeat(4)}`;
const validated = (over = {}, bucket = 'p-bucket-1') => {
  const v = validateCitizenReport(input(over), { jurisdictions: [J], nowMs: NOW_MS });
  if (!v.ok) throw new Error(v.errors.join('; '));
  return { ...v.report, reporterBucket: bucket };
};
const ingest = (candidates, report, { id = 'slo-test01-0000aaaa', nowIso = NOW } = {}) =>
  planIngest(candidates, { id, jurisdiction: J, report, assessment: assessCitizenReport(report, J), nowIso, actorRef: report.reporterBucket });
const op = { role: 'operator', actorRef: 'p-operator', nowIso: NOW };
const reviewer = { role: 'reviewer', actorRef: 'p-reviewer', nowIso: NOW };
const fresh = (over = {}) => ingest([], validated(over)).outage;
const confirmedAt = (ms, over = {}) => ({ ...verifyOutage(fresh(over), { decision: 'confirmed' }, { ...op, nowIso: iso(ms) }).outage });

describe('configuration, roles and scope', () => {
  it('accepts the synthetic demo inventory and refuses broken config', () => {
    expect(validateJurisdictions(DEMO_STREETLIGHT_JURISDICTIONS)).toHaveLength(1);
    expect(() => validateJurisdictions([])).toThrow();
    expect(() => validateJurisdictions([J, J])).toThrow(/duplicate/);
    expect(() => validateJurisdictions([{ ...J, poles: [{ ...J.poles[0], ward: 'ward-9' }] }])).toThrow(/unknown ward/);
    expect(() => validateJurisdictions([{ ...J, poles: [{ ...J.poles[0], criticalClass: 'mall' }] }])).toThrow(/criticalClass/);
    expect(() => validateJurisdictions([{ ...J, nightBand: [25, 6] }])).toThrow(/nightBand/);
  });

  it('public jurisdiction config leaves out feeders', () => {
    const pub = publicJurisdiction(J);
    expect(pub.poles).toHaveLength(J.poles.length);
    expect(JSON.stringify(pub)).not.toContain('F-11');
  });

  it('only platform admins get a staff role, defaulting to operator', () => {
    expect(resolveStreetlightRole('citizen', 'supervisor')).toBe('reporter');
    expect(resolveStreetlightRole(undefined, null)).toBe('reporter');
    expect(resolveStreetlightRole('admin', null)).toBe('operator');
    expect(resolveStreetlightRole('admin', ' Auditor ')).toBe('auditor');
    expect(resolveStreetlightRole('admin', 'superuser')).toBe('operator');
    expect(can('reviewer', 'decide')).toBe(true);
    expect(can('reviewer', 'resolve_outage')).toBe(false);
    expect(can('auditor', 'decide')).toBe(false);
    expect(can('reporter', 'list')).toBe(false);
  });

  it('jurisdiction scope matches the whole area or one ward', () => {
    const o = { jurisdiction: 'demo-city', ward: 'ward-1' };
    expect(isJurisdictionAuthorized('*', o)).toBe(true);
    expect(isJurisdictionAuthorized('Demo-City', o)).toBe(true);
    expect(isJurisdictionAuthorized('ward-1', o)).toBe(true);
    expect(isJurisdictionAuthorized('ward-2', o)).toBe(false);
    expect(isJurisdictionAuthorized('', o)).toBe(false);
    expect(isJurisdictionAuthorized('ward-1', { jurisdiction: 'demo-city', ward: null })).toBe(false);
    expect(scopeTouchesJurisdiction('ward-3', J)).toBe(true);
    expect(scopeTouchesJurisdiction('other-city', J)).toBe(false);
  });

  it('pseudonymous references are stable, salted and do not contain the account id', () => {
    const a = pseudonymousRef('user_2abc', 'salt-1');
    expect(a).toBe(pseudonymousRef('user_2abc', 'salt-1'));
    expect(a).not.toBe(pseudonymousRef('user_2abc', 'salt-2'));
    expect(a).not.toContain('user_2abc');
    expect(a).toMatch(/^p-[0-9a-f]{24}$/);
  });
});

describe('citizen intake', () => {
  it('accepts a report and returns the core report shape with a coarsened location', () => {
    const v = validateCitizenReport(input(), { jurisdictions: [J], nowMs: NOW_MS });
    expect(v.ok).toBe(true);
    expect(v.jurisdiction.id).toBe('demo-city');
    expect(v.report).toEqual({
      reportId: 'SL-ABCD-EFGH-JKMN-PQRS', location: { lat: 30.7, lon: 76.7 }, capturedAt: '2026-12-08T17:00:00Z',
      poleCode: 'DC-W1-001', declaredState: 'off', imageSha256: null, reporterBucket: null, maskVersion: null,
    });
    expect(validateCitizenReport(input({ poleCode: '' }), { jurisdictions: [J], nowMs: NOW_MS }).report.poleCode).toBeNull();
  });

  it('rejects personal data anywhere in the payload', () => {
    for (const bad of [{ name: 'A Person' }, { phone: '9876543210' }, { location: { lat: 30.7, lon: 76.7, email: 'a@b.co' } }, { poleCode: 'call 98765 43210' }]) {
      const v = validateCitizenReport(input(bad), { jurisdictions: [J], nowMs: NOW_MS });
      expect(v.ok).toBe(false);
      expect(v.code).toBe('personal_data');
    }
  });

  it('rejects malformed, out-of-area, stale and future reports with readable errors', () => {
    const check = (over) => validateCitizenReport(input(over), { jurisdictions: [J], nowMs: NOW_MS });
    expect(check({ reportId: 'abc' }).errors[0]).toMatch(/tracking code/);
    expect(check({ jurisdiction: 'nowhere' }).errors).toContain('Choose a supported area.');
    expect(check({ location: { lat: 28.6, lon: 77.2 } }).errors[0]).toMatch(/outside the chosen area/);
    expect(check({ location: { lat: 95, lon: 0 } }).errors[0]).toMatch(/latitude/);
    expect(check({ observedAt: '2026-12-09T18:00:00Z' }).errors[0]).toMatch(/future/);
    expect(check({ observedAt: '2026-11-01T18:00:00Z' }).errors[0]).toMatch(/last 14 days/);
    expect(check({ observedAt: 'yesterday' }).ok).toBe(false);
    expect(check({ declaredState: 'on' }).errors[0]).toMatch(/off, flickering or dim/);
    expect(check({ poleCode: 'P 1/2' }).ok).toBe(false);
    expect(check({ extra: 1 }).errors).toContain('Unknown field: extra.');
    expect(validateCitizenReport(null, { jurisdictions: [J] }).ok).toBe(false);
  });

  it('assesses with the core rules: manual fallback, pole code, night band, dark zone', () => {
    const a = assessCitizenReport(validated(), J);
    expect(a.triage.mode).toBe('manual_fallback');
    expect(a.triage.humanConfirmationRequired).toBe(true);
    expect(a.triage.effectiveLabel).toBe('failed');
    expect(a.match).toMatchObject({ poleId: 'DC-W1-001', reason: 'pole_code' });
    expect(a.night).toBe(true);
    expect(a.explanation.lines[0]).toMatch(/operator will check/);

    const day = assessCitizenReport(validated({ observedAt: '2026-12-08T08:00:00Z' }), J);
    expect(day.triage.reasons).toContain('capture_outside_night_band');

    const dark = assessCitizenReport(validated({ poleCode: 'DC-W3-001', location: { lat: 30.72, lon: 76.72 } }), J);
    expect(dark.zone.zoneId).toBe('DZ-1');
    expect(dark.triage.effectiveLabel).toBe('intentionally_dark');

    const flicker = assessCitizenReport(validated({ declaredState: 'flickering', poleCode: undefined, location: { lat: 30.705, lon: 76.705 } }), J);
    expect(flicker.triage.effectiveLabel).toBeNull();
    expect(flicker.match.reason).toBe('no_pole_in_range');
  });
});

describe('create and merge', () => {
  it('creates a record the core functions accept', () => {
    const r = ingest([], validated());
    expect(r.merged).toBe(false);
    expect(r.outage).toMatchObject({
      id: 'slo-test01-0000aaaa', jurisdiction: 'demo-city', poleId: 'DC-W1-001', ward: 'ward-1', criticalClass: 'none',
      status: 'open_unconfirmed', label: 'failed', firstReportedAt: NOW, distinctReports: 1, version: 1,
      ruleVersion: RULE_VERSION, workflowVersion: WORKFLOW_VERSION,
    });
    expect(r.audit.type).toBe('outage.created');
    expect(outageAnalytics([r.outage], NOW_MS).byStatus).toEqual({ open_unconfirmed: 1 });
    const report = validated();
    expect(createOutageRecord({ id: 'slo-direct1-0000bbbb', jurisdiction: J, report, assessment: assessCitizenReport(report, J), nowIso: NOW }))
      .toEqual({ ...r.outage, id: 'slo-direct1-0000bbbb' });
  });

  it('merges reports on the same pole, counting each person once, even days later', () => {
    const first = ingest([], validated()).outage;
    const same = ingest([first], validated({ reportId: codeN(1) }, 'p-bucket-1'));
    expect(same.merged).toBe(true);
    expect(same.outage.distinctReports).toBe(1);
    const later = ingest([same.outage], validated({ reportId: codeN(2) }, 'p-bucket-2'), { nowIso: iso(NOW_MS + 72 * H) });
    expect(later.merged).toBe(true);
    expect(later.outage.distinctReports).toBe(2);
    expect(later.outage.reports).toHaveLength(3);
    expect(later.audit.type).toBe('outage.report_merged');
    expect(ingest([later.outage], validated({ reportId: codeN(2) })).code).toBe('duplicate_report_id');
  });

  it('without a pole, merges only within 20 m and the dedupe window', () => {
    const loc = { lat: 30.705, lon: 76.705 };
    const base = ingest([], validated({ poleCode: undefined, location: loc })).outage;
    expect(base.poleId).toBeNull();
    const report = validated({ reportId: codeN(3), poleCode: undefined, location: { lat: 30.7051, lon: 76.705 } });
    expect(findMergeTarget([base], { report, poleId: null, nowIso: iso(NOW_MS + H) })).not.toBeNull();
    expect(findMergeTarget([base], { report, poleId: null, nowIso: iso(NOW_MS + 13 * H) })).toBeNull();
    const far = validated({ reportId: codeN(4), poleCode: undefined, location: { lat: 30.7055, lon: 76.705 } });
    expect(findMergeTarget([base], { report: far, poleId: null, nowIso: NOW })).toBeNull();
    expect(findMergeTarget([{ ...base, status: 'resolved' }], { report, poleId: null, nowIso: NOW })).toBeNull();
  });
});

describe('municipal review', () => {
  it('only staff with "decide" can verify; verification confirms and starts the repair stage', () => {
    const o = fresh();
    expect(verifyOutage(o, { decision: 'confirmed' }, { ...op, role: 'reporter' }).code).toBe('forbidden');
    expect(verifyOutage(o, { decision: 'confirmed' }, { ...op, role: 'auditor' }).code).toBe('forbidden');
    const r = verifyOutage(o, { decision: 'confirmed' }, reviewer);
    expect(r.ok).toBe(true);
    expect(r.outage).toMatchObject({ status: 'confirmed', label: 'failed', confirmedAt: NOW, workStage: 'awaiting_crew', version: 2 });
    expect(r.outage.timeline.map((e) => e.key)).toEqual(['status.open_unconfirmed', 'status.confirmed']);
    expect(r.audit).toMatchObject({ type: 'outage.verified', actorId: 'p-reviewer', data: { decision: 'confirmed', status: 'confirmed' } });
    expect(verifyOutage(r.outage, { decision: 'confirmed' }, reviewer).code).toBe('bad_state');
  });

  it('needs a reason to dismiss or correct, and applies the core outcome rule', () => {
    const o = fresh();
    expect(verifyOutage(o, { decision: 'dismissed' }, reviewer).code).toBe('note_required');
    expect(verifyOutage(o, { decision: 'maybe' }, reviewer).code).toBe('invalid_decision');
    expect(verifyOutage(o, { decision: 'corrected', note: 'x' }, reviewer).code).toBe('final_label_required');
    expect(verifyOutage(o, { decision: 'dismissed', note: 'call 9876543210' }, reviewer).code).toBe('invalid_note');
    const dismissed = verifyOutage(o, { decision: 'dismissed', note: 'Duplicate of an earlier outage' }, reviewer).outage;
    expect(dismissed).toMatchObject({ status: 'dismissed', label: 'failed', closedAt: NOW, workStage: null });
    const working = verifyOutage(o, { decision: 'corrected', finalLabel: 'working', note: 'Light was on at inspection' }, reviewer).outage;
    expect(working).toMatchObject({ status: 'dismissed', label: 'working' });
    const failed = verifyOutage(o, { decision: 'corrected', finalLabel: 'failed', note: 'Lamp is out' }, reviewer).outage;
    expect(failed.status).toBe('confirmed');
  });

  it('a confirmation inside an intentionally dark zone needs a reason', () => {
    const o = fresh({ poleCode: 'DC-W3-001', location: { lat: 30.72, lon: 76.72 } });
    expect(o.darkZone.zoneId).toBe('DZ-1');
    expect(verifyOutage(o, { decision: 'confirmed' }, reviewer).code).toBe('note_required');
    expect(verifyOutage(o, { decision: 'confirmed', note: 'Path light is outside the dark section' }, reviewer).ok).toBe(true);
  });

  it('updates the repair stage and corrects the pole', () => {
    const o = fresh();
    expect(updateOutage(o, { workStage: 'crew_assigned' }, { ...reviewer, poles: J.poles }).code).toBe('bad_state');
    const c = verifyOutage(o, { decision: 'confirmed' }, reviewer).outage;
    expect(updateOutage(c, {}, { ...reviewer, poles: J.poles }).code).toBe('nothing_to_update');
    expect(updateOutage(c, { workStage: 'teleport' }, { ...reviewer, poles: J.poles }).code).toBe('invalid_work_stage');
    expect(updateOutage(c, { poleId: 'NOPE-1' }, { ...reviewer, poles: J.poles }).code).toBe('unknown_pole');
    expect(updateOutage(c, { workStage: 'awaiting_crew' }, { ...reviewer, poles: J.poles }).code).toBe('no_change');
    const staged = updateOutage(c, { workStage: 'crew_assigned', note: 'Crew 4' }, { ...reviewer, poles: J.poles });
    expect(staged.outage.workStage).toBe('crew_assigned');
    expect(staged.outage.timeline.at(-1).key).toBe('stage.crew_assigned');
    const moved = updateOutage(staged.outage, { poleId: 'DC-W1-002' }, { ...reviewer, poles: J.poles });
    expect(moved.outage).toMatchObject({ poleId: 'DC-W1-002', criticalClass: 'junction', poleMatch: 'operator_override' });
    expect(moved.audit.data).toEqual({ poleFrom: 'DC-W1-001', poleTo: 'DC-W1-002' });
  });

  it('resolves only verified outages and only with resolve_outage', () => {
    const o = fresh();
    expect(resolveOutage(o, {}, op).code).toBe('bad_state');
    const c = verifyOutage(o, { decision: 'confirmed' }, { ...op, nowIso: iso(NOW_MS - 10 * H) }).outage;
    expect(resolveOutage(c, {}, reviewer).code).toBe('forbidden');
    const r = resolveOutage(c, { note: 'Lamp replaced' }, op);
    expect(r.outage).toMatchObject({ status: 'resolved', resolvedAt: NOW, workStage: null });
    expect(r.audit.data.hoursSinceConfirmation).toBe(10);
    expect(r.outage.timeline.at(-1).key).toBe('status.resolved');
  });
});

describe('prioritisation and escalation', () => {
  it('unverified reports escalate to the review lead after 24 h, or 12 h at a critical location', () => {
    const plain = fresh();
    expect(assessPriority(plain, NOW_MS + 23 * H).escalation.action).toBe('none');
    const late = assessPriority(plain, NOW_MS + 25 * H);
    expect(late).toMatchObject({ band: 'high', tier: 'unconfirmed', verificationSlaHours: 24 });
    expect(late.escalation.action).toBe('notify_review_lead');
    expect(late.notification).toMatchObject({ to: 'review_lead', id: plain.id });

    const school = fresh({ poleCode: 'DC-W2-001', location: { lat: 30.71, lon: 76.71 } });
    const p = assessPriority(school, NOW_MS + 13 * H);
    expect(p.verificationSlaHours).toBe(12);
    expect(p.escalation.action).toBe('notify_review_lead');
    expect(p.reasons).toContain('critical_location:school');
  });

  it('verified outages follow the core age tiers, shorter at critical locations', () => {
    const c = confirmedAt(NOW_MS);
    expect(assessPriority(c, NOW_MS + 10 * H)).toMatchObject({ band: 'normal', tier: 'new' });
    expect(assessPriority(c, NOW_MS + 25 * H)).toMatchObject({ band: 'high', tier: 'priority' });
    const urgent = assessPriority(c, NOW_MS + 73 * H);
    expect(urgent).toMatchObject({ band: 'urgent', tier: 'urgent' });
    expect(urgent.notification.to).toBe('supervisor');

    const junction = confirmedAt(NOW_MS, { poleCode: 'DC-W1-002', location: { lat: 30.7004, lon: 76.7 } });
    expect(assessPriority(junction, NOW_MS + 13 * H)).toMatchObject({ band: 'high', tier: 'priority' });
    expect(assessPriority(junction, NOW_MS + 37 * H).band).toBe('urgent');
    expect(assessPriority(junction, NOW_MS + H).band).toBe('elevated');
  });

  it('three distinct reporters bump the tier, and closed outages have no priority', () => {
    const c = confirmedAt(NOW_MS);
    expect(assessPriority({ ...c, distinctReports: 3 }, NOW_MS + H).tier).toBe('priority');
    const closed = resolveOutage(c, {}, op).outage;
    expect(assessPriority(closed, NOW_MS + 500 * H)).toMatchObject({ band: 'closed', notification: null });
  });

  it('sorts by escalation, then critical location, then age, deterministically', () => {
    const at = NOW_MS + 30 * H;
    const items = [
      confirmedAt(NOW_MS + 29 * H),
      confirmedAt(NOW_MS, { poleCode: 'DC-W2-002', location: { lat: 30.7104, lon: 76.7106 } }),
      fresh({ poleCode: 'DC-W2-001', location: { lat: 30.71, lon: 76.71 } }),
      confirmedAt(NOW_MS - 50 * H),
    ].map((o, i) => ({ ...o, id: `slo-sort0${i}-0000000${i}` })).map((o) => ({ ...o, priority: assessPriority(o, at) }));
    const order = sortByPriority(items).map((o) => o.id);
    expect(order).toEqual(['slo-sort03-00000003', 'slo-sort01-00000001', 'slo-sort02-00000002', 'slo-sort00-00000000']);
    expect(sortByPriority([...items].reverse()).map((o) => o.id)).toEqual(order);
  });

  it('flags a possible feeder fault for three verified outages on one feeder', () => {
    const outages = ['DC-W1-001', 'DC-W1-002', 'DC-W1-003'].map((id, i) => ({
      ...confirmedAt(NOW_MS, { poleCode: id, location: { lat: pole(id).lat, lon: pole(id).lon } }),
      id: `slo-feed0${i}-0000000${i}`,
    }));
    const [cluster] = feederClusters(outages, J.poles);
    expect(cluster).toMatchObject({ size: 3, feeders: ['F-11'], possibleFeederFault: true });
  });
});

describe('views and audit', () => {
  it('public and tracking views leave out reporter data and staff notes', () => {
    const first = ingest([], validated()).outage;
    const merged = ingest([first], validated({ reportId: codeN(5) }, 'p-bucket-secret')).outage;
    const verified = verifyOutage(merged, { decision: 'confirmed', note: 'Seen by inspector Ravi' }, reviewer).outage;
    const pub = publicOutageView(verified, NOW_MS);
    expect(pub.location).toEqual({ lat: 30.7, lon: 76.7 });
    const text = JSON.stringify(pub);
    for (const secret of ['p-bucket', 'Ravi', 'p-reviewer', 'SL-ABCD']) expect(text).not.toContain(secret);

    const track = trackingView(verified, codeN(5), NOW_MS);
    expect(track.yourReport).toMatchObject({ merged: true, declaredState: 'off' });
    expect(track.yourReport.mergedMessage).toMatch(/already reported/);
    expect(track.timeline.map((e) => e.message)).toEqual([
      workflowCatalog.t('en', 'status.open_unconfirmed'),
      workflowCatalog.t('en', 'status.confirmed'),
    ]);
    expect(track.latestMessage).toMatch(/verified the outage/);
    expect(JSON.stringify(track)).not.toContain('p-bucket-secret');
    expect(trackingView(verified, 'SL-ZZZZ-ZZZZ-ZZZZ-ZZZZ', NOW_MS).yourReport).toBeNull();

    const staff = staffOutageView(verified, NOW_MS);
    expect(staff.history.at(-1)).toMatchObject({ by: 'p-reviewer', note: 'Seen by inspector Ravi' });
    expect(JSON.stringify(staff)).not.toContain('p-bucket-secret');
    expect(JSON.stringify(staff)).not.toContain('SL-');
    expect(staff.reports).toHaveLength(2);
  });

  it('builds audit entries the core verifyAuditChain accepts and detects tampering', () => {
    const chain = [];
    for (const type of ['outage.created', 'outage.verified', 'outage.resolved']) {
      chain.push(buildAuditEntry(chain.at(-1) || null, { type, actorId: 'p-abc', actorRole: 'operator', subjectId: 'slo-x', data: { n: chain.length } }, NOW));
    }
    expect(verifyAuditChain(chain).ok).toBe(true);
    expect(verifyAuditEntries(chain)).toMatchObject({ ok: true, complete: true });
    expect(verifyAuditEntries(chain.slice(1))).toMatchObject({ ok: true, complete: false });
    const tampered = chain.map((e) => ({ ...e }));
    tampered[1].data = { n: 99 };
    expect(verifyAuditEntries(tampered)).toMatchObject({ ok: false, brokenAt: 2 });
    expect(verifyAuditEntries(tampered.slice(1)).ok).toBe(false);
    expect(verifyAuditEntries([])).toMatchObject({ ok: true, length: 0 });
    expect(() => buildAuditEntry(null, { type: 'x', data: { email: 'a@b.co' } }, NOW)).toThrow(/rejected/);
    expect(() => buildAuditEntry(null, { type: 'x', actorId: 'Ravi Kumar' }, NOW)).toThrow(/opaque/);
  });
});
