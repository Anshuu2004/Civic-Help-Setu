import { describe, it, expect } from 'vitest';
import { DEFAULT_POLICY, verifyAuditChain } from './treeHealthReportingService.js';
import {
  CASE_ID_RE, OBSERVED_SIGNS, REPORTABLE_ISSUES,
  alertsForCase, applyCaseAction, buildTreeRegistry, canAccessJurisdiction, canWorkflow, caseIdFor, currentAlerts,
  deriveInspectionStatus, evaluateCaseAttention, prepareCitizenReport, prepareWeatherAlert, pseudonymousRef,
  rechainAuditEntries, reprioritiseForWeather, resolveWorkflowActor, submitCitizenReport, toPublicCase,
  toPublicRegistryEntry, toReporterCase, toStaffCase,
} from './treeHealthReportWorkflow.js';

// SYNTHETIC fixtures only: invented account ids, the demo tree register and made-up alerts.
const NOW = Date.parse('2026-12-09T08:00:00Z');
const HOUR = 3600000;
const SALT = 'test-salt';
const REGISTRY = buildTreeRegistry();
const BLR = REGISTRY.filter((t) => t.jurisdictionId === 'blr');
const actor = (actorId, role = 'citizen', extra = {}) => resolveWorkflowActor({ actorId, role, ...extra }, { salt: SALT });
const citizen = actor('user_citizen_1');
const citizen2 = actor('user_citizen_2');
const arborist = actor('user_arb_1', 'admin', { treeRole: 'arborist', jurisdictionId: 'blr' });
const reviewer = actor('user_rev_1', 'admin', { treeRole: 'reviewer', jurisdictionId: 'blr' });
const supervisor = actor('user_sup_1', 'admin');
const supervisor2 = actor('user_sup_2', 'admin', { treeRole: 'supervisor', jurisdictionId: 'blr' });
const auditor = actor('user_op_1', 'admin', { treeRole: 'operator', jurisdictionId: 'blr' });

const form = (over = {}) => ({
  reportId: 'rep-aaaaaaaaaa', jurisdictionId: 'blr', treeCode: 'BLR-TREE-0001', declaredIssue: 'hanging_branch',
  exposure: 'road', observedSigns: ['near_power_lines'], safetyAcknowledged: true, ...over,
});
const submit = (over = {}, opts = {}) => submitCitizenReport({ body: form(over), actor: opts.actor || citizen, nowMs: opts.nowMs ?? NOW, trees: BLR, openCases: opts.openCases || [], alerts: opts.alerts || [] });
const act = (record, action, input = {}, who = arborist, nowMs = NOW + HOUR) =>
  applyCaseAction({ record, action, input, actor: who, nowMs, trees: BLR, alerts: [] });
const reviewed = (over = {}) => {
  const created = submit(over).record;
  const claimed = act(created, 'claim').record;
  return act(claimed, 'decide', { decision: 'confirmed' }).record;
};

describe('actors, roles and jurisdiction', () => {
  it('maps signed-in accounts to core roles the way treeAccessControl narrows administrators', () => {
    expect(citizen).toMatchObject({ role: 'reporter', staff: false });
    expect(actor('u', 'citizen', { treeRole: 'arborist', jurisdictionId: 'blr' }).role).toBe('reporter');
    expect(supervisor).toMatchObject({ role: 'supervisor', scope: '*' });
    expect(arborist).toMatchObject({ role: 'arborist', scope: ['blr'] });
    expect(auditor.role).toBe('auditor');
    expect(actor('u', 'admin', { treeRole: 'reviewer' }).scope).toEqual([]);
    expect(actor('u', 'admin', { treeRole: 'arborist', jurisdictionId: 'nowhere' }).scope).toEqual([]);
    expect(canAccessJurisdiction(arborist, 'blr')).toBe(true);
    expect(canAccessJurisdiction(arborist, 'del')).toBe(false);
    expect(canAccessJurisdiction(supervisor, 'del')).toBe(true);
    expect(canWorkflow(reviewer, 'schedule_inspection')).toBe(false);
    expect(canWorkflow(supervisor, 'record_weather')).toBe(true);
    expect(canWorkflow(citizen, 'view_cases')).toBe(false);
    expect(resolveWorkflowActor({ actorId: '' }, { salt: SALT })).toBeNull();
  });

  it('stores a salted pseudonymous reference, never the account id', () => {
    expect(citizen.ref).toMatch(/^a_[a-p]{32}$/);
    expect(citizen.ref).not.toContain('user_citizen_1');
    expect(pseudonymousRef('user_citizen_1', SALT)).toBe(citizen.ref);
    expect(pseudonymousRef('user_citizen_1', 'other-salt')).not.toBe(citizen.ref);
  });
});

describe('tree registry reuse', () => {
  it('maps the tree inventory demo register to the core registry shape', () => {
    expect(REGISTRY.map((t) => t.id)).toContain('BLR-TREE-0001');
    expect(REGISTRY.find((t) => t.id === 'BLR-TREE-0006').protected).toBe(true);
    expect(REGISTRY.find((t) => t.id === 'BLR-TREE-0001')).toMatchObject({ species: 'sp_neem', ward: 'Ward 14 - Indiranagar East', protected: false });
    const pub = toPublicRegistryEntry(REGISTRY[0]);
    expect(pub).toMatchObject({ treeCode: 'BLR-TREE-0001', species: 'Neem' });
    expect(JSON.stringify(pub)).not.toContain('12.971612');
  });
});

describe('citizen report intake', () => {
  it('accepts a structured report without a photo and uses the registry position for a tree code', () => {
    const p = prepareCitizenReport(form(), { actor: citizen, nowMs: NOW, trees: BLR });
    expect(p.ok).toBe(true);
    expect(p.report).toMatchObject({ treeCode: 'BLR-TREE-0001', imageSha256: null, reporterBucket: citizen.ref, location: { lat: 12.9716, lon: 77.6412 } });
    expect(p.details).toEqual({ jurisdictionId: 'blr', ward: null, observedSigns: ['near_power_lines'] });
  });

  it('rejects invalid input and personal data', () => {
    const bad = (over) => prepareCitizenReport(form(over), { actor: citizen, nowMs: NOW, trees: BLR });
    expect(bad({ treeCode: undefined }).errors).toContain('location is required unless a registered tree code is given');
    expect(bad({ declaredIssue: 'no_issue' }).errors).toContain('declaredIssue invalid');
    expect(bad({ safetyAcknowledged: false }).errors).toContain('safety guidance must be acknowledged');
    expect(bad({ observedSigns: ['laser_scan'] }).errors).toContain('observedSigns invalid');
    expect(bad({ ward: 'Ward 4 - Civil Lines' }).errors).toContain('ward invalid');
    expect(bad({ jurisdictionId: 'mars' }).errors).toContain('jurisdictionId invalid');
    expect(bad({ extra: 1 }).errors).toContain('unknown field: extra');
    expect(bad({ location: { lat: '12.9', lon: 77.6 }, treeCode: undefined }).errors).toContain('location invalid');
    expect(bad({ phone: '1' }).code).toBe('personal_data_rejected');
    expect(bad({ ward: 'call 9876543210' }).code).toBe('personal_data_rejected');
    expect(bad({ reportId: 'has space' }).code).toBe('invalid_report');
    expect(REPORTABLE_ISSUES).not.toContain('no_issue');
    expect(OBSERVED_SIGNS.length).toBeGreaterThan(4);
  });

  it('creates a case with the core urgency rules, a review item and a received notice', () => {
    const r = submit();
    expect(r.ok).toBe(true);
    expect(r.created).toBe(true);
    const c = r.record;
    expect(c.id).toBe(caseIdFor('blr', 'rep-aaaaaaaaaa'));
    expect(c.id).toMatch(CASE_ID_RE);
    // hanging branch (80) over a road (1.4) = 112: the core's "priority" tier, 24 h SLA.
    expect(c.urgency).toMatchObject({ score: 112, tier: 'priority', recommendation: 'field_inspection', removalAuthorized: false });
    expect(c).toMatchObject({ status: 'open_unreviewed', treeId: 'BLR-TREE-0001', ward: 'Ward 14 - Indiranagar East', provisional: true, open: true, version: 1, urgencyScore: 112 });
    expect(c.review).toMatchObject({ id: `rev-${c.id}`, status: 'pending', reason: 'manual_fallback' });
    expect(c.inspection.dueAt).toBe(new Date(NOW + 24 * HOUR).toISOString());
    expect(c.notifications.map((n) => n.type)).toEqual(['report_received']);
    expect(deriveInspectionStatus(c)).toBe('reported');
    expect(r.auditEntries.map((e) => e.type)).toEqual(['report.received', 'case.created', 'review.enqueued']);
    expect(JSON.stringify(r.auditEntries)).not.toContain('user_citizen_1');
  });

  it('merges reports for the same tree and counts distinct reporters once', () => {
    const first = submit().record;
    const again = submit({ reportId: 'rep-bbbbbbbbbb' }, { openCases: [first], nowMs: NOW + HOUR });
    expect(again.created).toBe(false);
    expect(again.record.distinctReports).toBe(1);
    expect(again.expectedVersion).toBe(1);
    const second = submit({ reportId: 'rep-cccccccccc', observedSigns: ['cracks_or_splits'] }, { actor: citizen2, openCases: [first], nowMs: NOW + HOUR });
    expect(second.record.distinctReports).toBe(2);
    expect(second.record.urgency.score).toBeCloseTo(123.2, 5);
    expect(second.record.observedSigns).toEqual(['cracks_or_splits', 'near_power_lines']);
    expect(second.record.reporterBuckets).toHaveLength(2);
    expect(second.record.notifications.map((n) => n.type)).toEqual(['report_received', 'report_merged']);
    const dup = submit({}, { openCases: [first] });
    expect(dup).toMatchObject({ ok: false, code: 'duplicate_report', caseId: first.id });
  });

  it('opens a new case instead of merging into a dismissed one', () => {
    const created = submit().record;
    const dismissed = act(act(created, 'claim').record, 'decide', { decision: 'dismissed' }).record;
    expect(deriveInspectionStatus(dismissed)).toBe('dismissed');
    const fresh = submit({ reportId: 'rep-dddddddddd' }, { openCases: [dismissed], nowMs: NOW + 2 * HOUR });
    expect(fresh.created).toBe(true);
    expect(fresh.record.id).not.toBe(dismissed.id);
  });

  it('uses the reporter ward for an unregistered tree and applies only matching weather alerts', () => {
    const alerts = [
      { id: 'wx-a', jurisdictionId: 'blr', type: 'strong_wind', severity: 'warning', startsAt: '2026-12-09T06:00:00Z', endsAt: '2026-12-09T20:00:00Z', wards: ['Ward 22 - Koramangala South'] },
      { id: 'wx-b', jurisdictionId: 'del', type: 'strong_wind', severity: 'warning', startsAt: '2026-12-09T06:00:00Z', endsAt: '2026-12-09T20:00:00Z' },
    ];
    expect(alertsForCase(alerts, { jurisdictionId: 'blr', ward: 'Ward 22 - Koramangala South' }).map((a) => a.id)).toEqual(['wx-a']);
    expect(alertsForCase(alerts, { jurisdictionId: 'blr', ward: null })).toEqual([]);
    const r = submit({ treeCode: undefined, location: { lat: 12.95, lon: 77.6 }, ward: 'Ward 22 - Koramangala South' }, { alerts });
    expect(r.record).toMatchObject({ treeId: null, treeMatch: 'no_tree_in_range', protectedOrUnregistered: true, reportedWard: 'Ward 22 - Koramangala South' });
    // 112 x 1.5 (warning) = 168: urgent, 4 h SLA.
    expect(r.record.urgency).toMatchObject({ score: 168, tier: 'urgent', slaHours: 4 });
    expect(r.record.urgency.factors.alertIds).toEqual(['wx-a']);
    expect(currentAlerts(alerts, Date.parse('2026-12-09T21:00:00Z'))).toEqual([]);
  });
});

describe('arborist review and inspection', () => {
  it('runs claim and decide through the core review queue with its permissions', () => {
    const c = submit().record;
    const denied = act(c, 'claim', {}, auditor);
    expect(denied).toMatchObject({ ok: false, code: 'forbidden' });
    expect(denied.auditEntries.map((e) => e.type)).toEqual(['review.denied']);
    const claimed = act(c, 'claim', {}, reviewer);
    expect(deriveInspectionStatus(claimed.record)).toBe('under_review');
    expect(claimed.expectedVersion).toBe(1);
    expect(claimed.record.version).toBe(2);
    expect(act(claimed.record, 'decide', { decision: 'confirmed' }, arborist).code).toBe('bad_state');
    expect(act(claimed.record, 'decide', { decision: 'corrected', finalLabel: 'lightning' }, reviewer).code).toBe('rejected_by_policy');
    const decided = act(claimed.record, 'decide', { decision: 'corrected', finalLabel: 'trunk_damage', note: 'Crack at the base, not a branch' }, reviewer);
    expect(decided.ok).toBe(true);
    expect(decided.record).toMatchObject({ status: 'reviewed', effectiveIssue: 'trunk_damage' });
    expect(decided.record.urgency.score).toBeCloseTo(126, 5);
    expect(deriveInspectionStatus(decided.record)).toBe('inspection_pending');
    expect(decided.record.notifications.at(-1).type).toBe('review_corrected');
    expect(act(claimed.record, 'decide', { decision: 'confirmed', note: 'ring 9876543210' }, reviewer).code).toBe('personal_data_rejected');
    expect(act(claimed.record, 'decide', { decision: 'confirmed', note: 'x'.repeat(501) }, reviewer).code).toBe('invalid_note');
  });

  it('schedules a field visit (arborist or supervisor only, valid date window)', () => {
    const r = reviewed();
    expect(act(r, 'schedule', { scheduledFor: '2026-12-10' }, reviewer).code).toBe('forbidden');
    expect(act(r, 'schedule', { scheduledFor: '2026-12-01' }).code).toBe('invalid_date');
    expect(act(r, 'schedule', { scheduledFor: '2027-06-01' }).code).toBe('invalid_date');
    expect(act(r, 'schedule', { scheduledFor: '10/12/2026' }).code).toBe('invalid_date');
    expect(act(submit().record, 'schedule', { scheduledFor: '2026-12-10' }).code).toBe('bad_state');
    const s = act(r, 'schedule', { scheduledFor: '2026-12-10' });
    expect(s.ok).toBe(true);
    expect(deriveInspectionStatus(s.record)).toBe('inspection_scheduled');
    expect(s.record.notifications.at(-1)).toMatchObject({ type: 'inspection_scheduled', params: { date: '2026-12-10' } });
    expect(s.auditEntries.map((e) => e.type)).toEqual(['inspection.scheduled']);
  });

  it('records assessments as human decisions; removal of a protected tree needs a different supervisor', () => {
    expect(act(submit().record, 'assess', { assessment: 'prune', reason: 'x' }).code).toBe('review_required');
    const r = reviewed();
    expect(act(r, 'assess', { assessment: 'remove' }).code).toBe('reason_required');
    expect(act(r, 'assess', { assessment: 'chop' }).code).toBe('invalid_action');
    expect(act(r, 'assess', { assessment: 'prune', reason: 'x' }, reviewer).code).toBe('forbidden');
    const pruned = act(r, 'assess', { assessment: 'prune', reason: 'Remove the hanging limb' });
    expect(pruned.record.status).toBe('assessed');
    expect(pruned.record.assessment).toMatchObject({ action: 'prune', status: 'recorded', executedByThisModule: false, by: arborist.ref });

    const banyan = reviewed({ treeCode: 'BLR-TREE-0006', reportId: 'rep-eeeeeeeeee' });
    const removal = act(banyan, 'assess', { assessment: 'remove', reason: 'Split trunk over the road' }, supervisor);
    expect(removal.record.status).toBe('awaiting_second_approval');
    expect(removal.record.notifications.at(-1)).toMatchObject({ type: 'assessment_pending_approval', params: { action: 'remove' } });
    expect(act(removal.record, 'second_approval', { approve: true }, supervisor).code).toBe('four_eyes_required');
    expect(act(removal.record, 'second_approval', { approve: true }, arborist).code).toBe('forbidden');
    expect(act(removal.record, 'second_approval', { approve: 'yes' }, supervisor2).code).toBe('invalid_input');
    const declined = act(removal.record, 'second_approval', { approve: false, note: 'Try bracing first' }, supervisor2);
    expect(declined.record.status).toBe('reviewed');
    expect(deriveInspectionStatus(declined.record)).toBe('inspection_pending');
    const again = act(declined.record, 'assess', { assessment: 'remove', reason: 'Bracing not possible' }, supervisor);
    const approved = act(again.record, 'second_approval', { approve: true }, supervisor2);
    expect(approved.record).toMatchObject({ status: 'assessed', assessment: { status: 'recorded', executedByThisModule: false } });
    const closed = act(approved.record, 'close', {}, arborist);
    expect(deriveInspectionStatus(closed.record)).toBe('closed');
    expect(closed.record.open).toBe(false);
    expect(act(closed.record, 'close', {}, arborist).code).toBe('bad_state');
  });

  it('never authorises removal from a report or a rule', () => {
    const records = [submit().record, reviewed(), reviewed({ treeCode: 'BLR-TREE-0006', reportId: 'rep-ffffffffff' })];
    for (const c of records) {
      expect(c.urgency.removalAuthorized).toBe(false);
      expect(c.urgency.recommendation).toBe('field_inspection');
      expect(c.assessment).toBeNull();
      expect(toPublicCase(c).removalAuthorized).toBe(false);
      expect(toStaffCase(c, NOW).removalAuthorized).toBe(false);
    }
  });

  it('rejects unknown actions, personal data and unauthenticated callers', () => {
    const c = submit().record;
    expect(act(c, 'remove_tree').code).toBe('invalid_action');
    expect(act(c, 'claim', { email: 'a@b.co' }).code).toBe('personal_data_rejected');
    expect(applyCaseAction({ record: c, action: 'claim', actor: null, nowMs: NOW }).code).toBe('unauthenticated');
    expect(submitCitizenReport({ body: form(), actor: null, nowMs: NOW }).code).toBe('unauthenticated');
  });
});

describe('status tracking, attention and weather re-ranking', () => {
  it('flags overdue reviews (core escalation) and overdue field inspections', () => {
    const c = submit().record;
    expect(evaluateCaseAttention(c, NOW + 23 * HOUR).reviewOverdue).toBe(false);
    expect(evaluateCaseAttention(c, NOW + 24 * HOUR)).toMatchObject({ reviewOverdue: true, escalationReason: 'review_overdue' });
    const r = reviewed();
    expect(evaluateCaseAttention(r, NOW + 23 * HOUR).inspectionOverdue).toBe(false);
    expect(evaluateCaseAttention(r, NOW + 25 * HOUR)).toMatchObject({ status: 'inspection_pending', inspectionOverdue: true });
  });

  it('re-ranks waiting cases when an alert is recorded and leaves assessed cases alone', () => {
    const c = submit().record;
    const alerts = [{ id: 'wx-c', jurisdictionId: 'blr', type: 'thunderstorm', severity: 'watch', startsAt: '2026-12-09T07:00:00Z', endsAt: '2026-12-09T12:00:00Z' }];
    const next = reprioritiseForWeather(c, alerts, NOW, DEFAULT_POLICY);
    expect(next.urgency.score).toBe(140);
    expect(next.tier).toBe('urgent');
    expect(next.trace.at(-1)).toMatchObject({ step: 'weather_reprioritised', alertIds: ['wx-c'] });
    expect(reprioritiseForWeather(next, alerts, NOW)).toBeNull();
    const assessed = act(reviewed(), 'assess', { assessment: 'monitor', reason: '' }).record;
    expect(reprioritiseForWeather(assessed, alerts, NOW)).toBeNull();
  });

  it('validates manual weather alerts', () => {
    const base = { type: 'strong_wind', severity: 'warning', startsAt: '2026-12-09T06:00:00Z', endsAt: '2026-12-09T20:00:00Z' };
    const ok = prepareWeatherAlert(base, { jurisdictionId: 'blr', nowMs: NOW, actorRef: supervisor.ref });
    expect(ok.ok).toBe(true);
    expect(ok.alert).toMatchObject({ jurisdictionId: 'blr', source: 'manual', recordedBy: supervisor.ref });
    expect(ok.alert.id).toMatch(/^wx-[a-p]{20}$/);
    const errs = (over, j = 'blr') => prepareWeatherAlert({ ...base, ...over }, { jurisdictionId: j, nowMs: NOW, actorRef: 'a' }).errors || [];
    expect(errs({ severity: 'extreme' })).toContain('severity invalid');
    expect(errs({ type: 'snow' })).toContain('type invalid');
    expect(errs({ endsAt: '2026-12-09T05:00:00Z' })).toContain('endsAt must be after startsAt');
    expect(errs({ startsAt: '2026-12-08T00:00:00Z', endsAt: '2026-12-09T07:00:00Z' })).toContain('alert has already ended');
    expect(errs({ endsAt: '2026-12-20T00:00:00Z' })).toContain('an alert can last at most 168 hours');
    expect(errs({ wards: ['Ward 4 - Civil Lines'] })).toContain('wards invalid');
    expect(errs({}, 'mars')).toContain('jurisdictionId invalid');
  });
});

describe('stored audit chain and views', () => {
  it('re-chains request entries onto the stored head so the core verifier checks the stored log', () => {
    const a = rechainAuditEntries(submit().auditEntries);
    const b = rechainAuditEntries(act(submit().record, 'claim').auditEntries, a.head);
    const all = [...a.entries, ...b.entries];
    expect(verifyAuditChain(all)).toEqual({ ok: true, length: 4 });
    expect(verifyAuditChain(b.entries, { prevHash: a.head.hash, startSeq: 4 }).ok).toBe(true);
    const tampered = all.map((e) => ({ ...e }));
    tampered[1].data = { ...tampered[1].data, tier: 'none' };
    expect(verifyAuditChain(tampered)).toEqual({ ok: false, brokenAt: 2 });
  });

  it('builds public, reporter and staff views without reporter references', () => {
    const second = submit({ reportId: 'rep-gggggggggg' }, { actor: citizen2, openCases: [submit().record] }).record;
    const pub = toPublicCase(second);
    expect(pub.location).toEqual({ lat: 12.972, lon: 77.641 });
    expect(JSON.stringify(pub)).not.toMatch(/a_[a-p]{32}|reporterBuckets|trace/);
    const mine = toReporterCase(second);
    expect(mine.notifications.map((n) => n.type)).toEqual(['report_received', 'report_merged']);
    expect(mine.location).toEqual({ lat: 12.9716, lon: 77.6412 });
    expect(JSON.stringify(mine)).not.toContain(citizen.ref);
    const staff = toStaffCase(second, NOW);
    expect(staff.reporterCount).toBe(2);
    expect(staff.reports.every((r) => !('bucket' in r))).toBe(true);
    expect(JSON.stringify(staff)).not.toContain(citizen2.ref);
    expect(staff.inspectionStatus).toBe('reported');
  });

  it('is deterministic for the same inputs', () => {
    expect(JSON.stringify(submit())).toBe(JSON.stringify(submit()));
  });
});
