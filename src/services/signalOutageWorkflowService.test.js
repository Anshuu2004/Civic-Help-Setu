import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEMO_ASSETS,
  WORKFLOW_PERMISSIONS,
  applyIncidentAction,
  buildCitizenReport,
  buildPublicConfig,
  buildWorkflowContext,
  canAppealFor,
  canDo,
  citizenStatusFor,
  routeIncident,
  runEscalationSweep,
  sortIncidentsForQueue,
  submitCitizenReport,
  toCitizenReportView,
  toStaffIncidentView,
  workflowRoleFor,
} from './signalOutageWorkflowService.js';
import { ROLE_PERMISSIONS, stableStringify, verifyAuditChain } from './signalCrossingMonitorService.js';

// SYNTHETIC fixtures only: invented actors (opaque hex buckets), assets and times.
const NOW = Date.parse('2026-12-08T12:00:00.000Z');
const BUCKET_A = 'a'.repeat(32);
const BUCKET_B = 'b'.repeat(32);
const REVIEWER = { id: 'c'.repeat(32), role: 'reviewer' };
const SUPERVISOR = { id: 'd'.repeat(32), role: 'supervisor' };
const SUPERVISOR_2 = { id: 'e'.repeat(32), role: 'supervisor' };
const MAINTENANCE = { id: 'f'.repeat(32), role: 'maintenance' };
const reporter = (bucket) => ({ id: bucket, role: 'reporter' });

let clock;
let ids;
let db;
let ctx;

const hex = (n) => n.toString(16).padStart(32, '0');
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const letterId = (n) => `inc-${Array.from({ length: 6 }, (_, i) => LETTERS[Math.floor(n / 24 ** i) % 24]).join('')}`;

/** A tiny persistence simulator: load like the store does, apply writes like it does. */
function load({ incidentId = null, loadOpen = false, reportId = null } = {}) {
  const last = db.audit[db.audit.length - 1];
  const open = (d) => d.status === 'open_unverified' || d.status === 'verified';
  let incidents = [];
  if (loadOpen) incidents = [...db.incidents.values()].filter(open);
  else if (incidentId && db.incidents.has(incidentId)) incidents = [db.incidents.get(incidentId)];
  return JSON.parse(JSON.stringify({
    auditHead: last ? { seq: last.seq, hash: last.hash } : null,
    incidents,
    existingReport: reportId ? db.reports.get(reportId) || null : null,
  }));
}
function commit(out) {
  const w = out.writes;
  if (w) {
    for (const inc of w.incidents) db.incidents.set(inc.id, JSON.parse(JSON.stringify(inc)));
    for (const r of w.reports) db.reports.set(r.reportId, r);
    db.notifications.push(...w.notifications);
    db.audit.push(...w.audit);
  }
  return out.result;
}

function body(over = {}) {
  return { jurisdiction: 'IN-DL', assetType: 'traffic_signal', assetId: 'dl-sig-001', declaredCondition: 'dark', observedAt: '2026-12-08T11:30:00Z', ...over };
}

async function submit(bucket, over = {}, reportId = null) {
  ids += 1;
  const built = buildCitizenReport(body(over), { reportId: reportId || hex(1000 + ids), reporterBucket: bucket, nowMs: NOW });
  expect(built.ok, JSON.stringify(built.errors)).toBe(true);
  return commit(await submitCitizenReport(load({ loadOpen: true, reportId: built.raw.reportId }), built, ctx));
}
const act = (action, incidentId, actor, input = {}) => commit(applyIncidentAction(load({ incidentId }), { action, incidentId, actor, input }, ctx));

beforeEach(() => {
  clock = NOW;
  ids = 0;
  db = { incidents: new Map(), reports: new Map(), notifications: [], audit: [] };
  let incCount = 0;
  let notifCount = 0;
  ctx = buildWorkflowContext({
    jurisdictionCode: 'IN-DL',
    nowMs: () => clock,
    newIncidentId: () => letterId((incCount += 1)),
    newId: () => hex((notifCount += 1)),
  });
});

describe('configuration and citizen intake', () => {
  it('publishes form options without coordinates and without the healthy states', () => {
    const cfg = buildPublicConfig();
    expect(cfg.assets.every((a) => !('lat' in a) && !('lon' in a))).toBe(true);
    for (const t of cfg.assetTypes) expect(t.conditions.map((c) => c.value)).not.toContain(t.value === 'traffic_signal' ? 'working' : 'clear');
    expect(cfg.notices.privacy).toMatch(/Photos are not collected/);
  });

  it('builds an engine report from a listed asset, without any image', () => {
    const r = buildCitizenReport(body({ note: '  Off since 7 pm.  ' }), { reportId: hex(1), reporterBucket: BUCKET_A, nowMs: NOW });
    expect(r.ok).toBe(true);
    expect(r.raw).not.toHaveProperty('image');
    expect(r.raw.roadClass).toBe('arterial');
    expect(r.report.imageSha256).toBeNull();
    expect(r.note).toBe('Off since 7 pm.');
  });

  it('builds a report from coordinates and a road type, and keeps the server ids out of the body', () => {
    const r = buildCitizenReport(body({ assetId: undefined, location: { lat: 28.7, lon: 77.1 }, roadClass: 'school_zone' }), { reportId: hex(2), reporterBucket: BUCKET_A, nowMs: NOW });
    expect(r.ok).toBe(true);
    expect(r.raw.reporterBucket).toBe(BUCKET_A);
    expect(buildCitizenReport({ ...body(), reportId: 'x' }, { reportId: hex(3), reporterBucket: BUCKET_A, nowMs: NOW }).errors).toContain('unknown field: reportId');
    expect(buildCitizenReport({ ...body(), reporterBucket: 'x' }, { reportId: hex(3), reporterBucket: BUCKET_A, nowMs: NOW }).ok).toBe(false);
  });

  it('refuses mixed location input, missing server ids, bad request ids and personal data', () => {
    const both = buildCitizenReport(body({ location: { lat: 28.7, lon: 77.1 }, roadClass: 'local' }), { reportId: hex(4), reporterBucket: BUCKET_A, nowMs: NOW });
    expect(both.errors).toContain('send either assetId, or location and roadClass, not both');
    expect(buildCitizenReport(body(), { reportId: 'has space', reporterBucket: BUCKET_A, nowMs: NOW }).errors).toContain('server ids missing');
    expect(buildCitizenReport(body({ clientRequestId: 'short' }), { reportId: hex(4), reporterBucket: BUCKET_A, nowMs: NOW }).errors).toContain('clientRequestId invalid');
    const pii = buildCitizenReport(body({ note: 'owner name is on the pole, call +91 98450 12345' }), { reportId: hex(4), reporterBucket: BUCKET_A, nowMs: NOW });
    expect(pii).toMatchObject({ ok: false, code: 'personal_data' });
    expect(buildCitizenReport(null, {}).code).toBe('invalid');
    expect(buildCitizenReport(body({ jurisdiction: 'constructor' }), { reportId: hex(4), reporterBucket: BUCKET_A, nowMs: NOW }).errors).toContain('jurisdiction is not supported');
  });
});

describe('deterministic routing and roles', () => {
  it('routes by asset type and asks for junction control only for serious signal faults', () => {
    expect(routeIncident({ assetType: 'traffic_signal', condition: 'dark', tier: 'urgent', roadClass: 'arterial' })).toMatchObject({ team: 'signal_maintenance', alsoNotify: ['traffic_police'] });
    expect(routeIncident({ assetType: 'traffic_signal', condition: 'flashing_fault', tier: 'priority', roadClass: 'school_zone' }).alsoNotify).toEqual(['traffic_police']);
    expect(routeIncident({ assetType: 'traffic_signal', condition: 'dark', tier: 'priority', roadClass: 'local' }).alsoNotify).toEqual([]);
    expect(routeIncident({ assetType: 'traffic_signal', condition: 'partial_failure', tier: 'urgent', roadClass: 'school_zone' }).alsoNotify).toEqual([]);
    expect(routeIncident({ assetType: 'zebra_crossing', condition: 'faded', tier: 'routine', roadClass: 'local' }).team).toBe('road_markings');
    expect(routeIncident({ assetType: 'road_sign', condition: 'obscured', tier: 'routine', roadClass: 'local' }).team).toBe('signage');
    expect(routeIncident({ assetType: 'road_sign', condition: 'clear', tier: 'none' })).toMatchObject({ team: null, reason: 'no_defect' });
    expect(routeIncident({ assetType: 'road_sign', condition: 'dark' }).team).toBeNull();
  });

  it('maps app roles to workflow roles with least privilege for staff without a municipal role', () => {
    expect(workflowRoleFor('citizen', 'supervisor')).toBe('reporter');
    expect(workflowRoleFor('admin', 'supervisor')).toBe('supervisor');
    expect(workflowRoleFor('admin', 'mayor')).toBe('reviewer');
    expect(workflowRoleFor('admin', null)).toBe('reviewer');
    for (const role of Object.keys(ROLE_PERMISSIONS)) {
      for (const action of ROLE_PERMISSIONS[role]) expect(WORKFLOW_PERMISSIONS[role]).toContain(action);
    }
    expect(canDo('supervisor', 'run_escalation')).toBe(true);
    expect(canDo('reviewer', 'run_escalation')).toBe(false);
    expect(canDo('reporter', 'list')).toBe(false);
    expect(canDo('auditor', 'view_audit')).toBe(true);
  });

  it('describes each status in plain words', () => {
    const inc = (status, reviewStatus, team = 'signal_maintenance') => ({ status, review: { status: reviewStatus }, routing: { team } });
    expect(citizenStatusFor(null).code).toBe('received');
    expect(citizenStatusFor(inc('open_unverified', 'pending')).code).toBe('received');
    expect(citizenStatusFor(inc('open_unverified', 'in_review')).code).toBe('in_review');
    expect(citizenStatusFor(inc('verified', 'confirmed')).detail).toContain('Traffic signal maintenance');
    expect(citizenStatusFor(inc('dismissed', 'dismissed')).code).toBe('not_confirmed');
    expect(citizenStatusFor(inc('dismissed', 'appealed')).code).toBe('appeal_pending');
    expect(citizenStatusFor(inc('verified', 'appeal_upheld')).code).toBe('appeal_upheld');
    expect(citizenStatusFor(inc('dismissed', 'appeal_rejected')).code).toBe('appeal_rejected');
    expect(citizenStatusFor(inc('resolved', 'appealed')).label).toBe('Repaired');
  });
});

describe('end-to-end workflow on persisted state', () => {
  it('creates, merges and replays reports through the engine', async () => {
    const first = await submit(BUCKET_A, {}, hex(500));
    expect(first).toMatchObject({ ok: true, merged: false, replay: false });
    expect(first.incident.status).toBe('open_unverified');
    expect(first.incident.review.status).toBe('pending');
    expect(first.incident.jurisdiction).toBe('IN-DL');
    const second = await submit(BUCKET_B, { declaredCondition: 'partial_failure', observedAt: '2026-12-08T11:40:00Z', note: 'Red light out.' });
    expect(second.merged).toBe(true);
    expect(second.incident.distinctReports).toBe(2);
    expect(second.incident.condition).toBe('partial_failure');
    expect(second.incident.lastReportAt).toBe('2026-12-08T11:40:00Z');
    expect(second.incident.citizenNotes).toEqual([{ at: '2026-12-08T12:00:00.000Z', condition: 'partial_failure', note: 'Red light out.' }]);
    const replay = await submit(BUCKET_A, {}, hex(500));
    expect(replay).toMatchObject({ ok: true, replay: true });
    expect(db.incidents.size).toBe(1);
    expect(verifyAuditChain(db.audit).ok).toBe(true);
  });

  it('runs review, routing and repair, and keeps the audit chain valid across steps', async () => {
    const { incident } = await submit(BUCKET_A);
    const id = incident.id;
    expect(act('claim', id, REVIEWER).ok).toBe(true);
    const bad = act('decide', id, REVIEWER, { decision: 'corrected', finalLabel: 'faded' });
    expect(bad.code).toBe('invalid_final_label');
    expect(db.incidents.get(id).review.status).toBe('in_review');
    const decided = act('decide', id, REVIEWER, { decision: 'confirmed', note: 'Checked.' });
    expect(decided.incident.status).toBe('verified');
    expect(db.notifications.map((n) => [n.kind, n.to])).toEqual([['routing', 'signal_maintenance'], ['routing', 'traffic_police']]);
    expect(act('resolve', id, REVIEWER).code).toBe('forbidden');
    expect(act('resolve', id, MAINTENANCE, { note: 'Fixed.' }).incident.status).toBe('resolved');
    expect(verifyAuditChain(db.audit).ok).toBe(true);
    const types = db.audit.map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(['incident.created', 'review.decided', 'incident.routed', 'incident.denied', 'incident.resolved']));
    expect(db.audit.map((e) => e.seq)).toEqual(db.audit.map((_, i) => i + 1));
  });

  it('writes only the audit entry when an action is denied, and nothing for other failures', async () => {
    const { incident } = await submit(BUCKET_A);
    const before = db.audit.length;
    const denied = applyIncidentAction(load({ incidentId: incident.id }), { action: 'decide', incidentId: incident.id, actor: MAINTENANCE, input: { decision: 'confirmed' } }, ctx);
    expect(denied.result.code).toBe('forbidden');
    expect(denied.writes.incidents).toEqual([]);
    expect(denied.writes.audit.map((e) => e.type)).toEqual(['review.denied']);
    commit(denied);
    expect(db.audit.length).toBe(before + 1);
    const failed = applyIncidentAction(load({ incidentId: incident.id }), { action: 'decide', incidentId: incident.id, actor: REVIEWER, input: { decision: 'confirmed' } }, ctx);
    expect(failed).toEqual({ result: { ok: false, code: 'bad_state' }, writes: null });
    expect(applyIncidentAction(load({ incidentId: 'inc-NOPE' }), { action: 'claim', incidentId: 'inc-NOPE', actor: REVIEWER }, ctx).result.code).toBe('not_found');
    expect(applyIncidentAction(load(), { action: 'delete', incidentId: incident.id, actor: REVIEWER }, ctx).result.code).toBe('unknown_action');
  });

  it('reopens a dismissed incident when an appeal is upheld by a different supervisor', async () => {
    const { incident } = await submit(BUCKET_A, { assetType: 'zebra_crossing', assetId: 'dl-zeb-001', declaredCondition: 'missing' });
    const id = incident.id;
    act('claim', id, SUPERVISOR);
    expect(act('decide', id, SUPERVISOR, { decision: 'dismissed' }).incident.status).toBe('dismissed');
    expect(canAppealFor(db.incidents.get(id), BUCKET_A)).toBe(true);
    expect(canAppealFor(db.incidents.get(id), BUCKET_B)).toBe(false);
    expect(act('appeal', id, reporter(BUCKET_B), { reason: 'Not mine' }).code).toBe('not_your_report');
    expect(act('appeal', id, reporter(BUCKET_A), { reason: 'x'.repeat(501) }).code).toBe('invalid_reason');
    expect(act('appeal', id, reporter(BUCKET_A), { reason: 'The crossing has no paint left.' }).ok).toBe(true);
    expect(act('resolve', id, MAINTENANCE).code).toBe('appeal_pending');
    expect(act('resolve_appeal', id, SUPERVISOR, { outcome: 'upheld', finalLabel: 'missing' }).code).toBe('four_eyes_required');
    expect(act('resolve_appeal', id, SUPERVISOR_2, { outcome: 'upheld', finalLabel: 'faded' }).ok).toBe(true);
    const doc = db.incidents.get(id);
    expect(doc).toMatchObject({ status: 'verified', condition: 'faded', tier: 'routine' });
    expect(doc.history.map((h) => h.event)).toEqual(['created', 'review_dismissed', 'reopened_on_appeal']);
    expect(db.notifications.map((n) => n.to)).toEqual(['road_markings']);
    expect(db.audit.map((e) => e.type)).toEqual(expect.arrayContaining(['review.appealed', 'review.appeal_resolved', 'incident.reopened_on_appeal']));
    expect(verifyAuditChain(db.audit).ok).toBe(true);
  });

  it('applies an upheld appeal through the engine when the incident is still open', async () => {
    const { incident } = await submit(BUCKET_A);
    const id = incident.id;
    act('claim', id, REVIEWER);
    act('decide', id, REVIEWER, { decision: 'corrected', finalLabel: 'partial_failure' });
    act('appeal', id, reporter(BUCKET_A), { reason: 'All three lights are off.' });
    expect(act('resolve', id, MAINTENANCE).code).toBe('appeal_pending');
    expect(act('resolve_appeal', id, SUPERVISOR, { outcome: 'upheld', finalLabel: 'flashing' }).code).toBe('invalid_final_label');
    const up = act('resolve_appeal', id, SUPERVISOR, { outcome: 'upheld', finalLabel: 'dark' });
    expect(up.incident).toMatchObject({ status: 'verified', condition: 'dark' });
    expect(act('resolve', id, MAINTENANCE).ok).toBe(true);
  });

  it('escalates once per step, only for supervisors, using the engine SLA rules', async () => {
    const { incident } = await submit(BUCKET_A);
    const sweep = () => commit(runEscalationSweep(load({ loadOpen: true }), { actor: SUPERVISOR }, ctx));
    expect(runEscalationSweep(load({ loadOpen: true }), { actor: REVIEWER }, ctx).result.code).toBe('forbidden');
    expect(sweep()).toMatchObject({ checked: 1, notified: 0 });
    clock = NOW + 24 * 3600000;
    expect(sweep().notifications.map((n) => n.action)).toEqual(['notify_review_lead']);
    expect(sweep().notified).toBe(0);
    act('claim', incident.id, REVIEWER);
    act('decide', incident.id, REVIEWER, { decision: 'confirmed' });
    clock += 4 * 3600000;
    expect(sweep().notifications.map((n) => n.action)).toEqual(['escalate_supervisor']);
    clock += 4 * 3600000;
    expect(sweep().notifications.map((n) => n.to)).toEqual(['department_head']);
    expect(db.incidents.get(incident.id).notifiedActions).toEqual(['notify_review_lead', 'escalate_supervisor', 'escalate_department_head']);
    expect(verifyAuditChain(db.audit).ok).toBe(true);
  });

  it('gives staff and reporters views without reporter buckets or reviewer ids', async () => {
    const { incident, report } = await submit(BUCKET_A, { note: 'Dark at night.' });
    act('claim', incident.id, REVIEWER);
    const doc = db.incidents.get(incident.id);
    const staff = toStaffIncidentView(doc, { actor: REVIEWER, nowMs: clock });
    expect(staff.review.claimedByMe).toBe(true);
    expect(staff.availableActions).toEqual(['decide']);
    expect(toStaffIncidentView(doc, { actor: SUPERVISOR, nowMs: clock }).availableActions).toEqual([]);
    expect(staff.citizenNotes[0].note).toBe('Dark at night.');
    const citizen = toCitizenReportView(report, doc, { actorRef: BUCKET_A });
    expect(citizen.status.code).toBe('in_review');
    expect(citizen.assetLabel).toBe(DEMO_ASSETS[0].label);
    for (const view of [staff, citizen]) {
      const dump = JSON.stringify(view);
      expect(dump).not.toContain(BUCKET_A);
      expect(dump).not.toContain(REVIEWER.id);
    }
  });

  it('is deterministic for the same inputs and orders the queue by tier and score', async () => {
    const runOnce = async () => {
      db = { incidents: new Map(), reports: new Map(), notifications: [], audit: [] };
      let n = 0;
      let m = 0;
      ctx = buildWorkflowContext({ jurisdictionCode: 'IN-DL', nowMs: () => NOW, newIncidentId: () => letterId((n += 1)), newId: () => hex((m += 1)) });
      ids = 0;
      await submit(BUCKET_A, { assetId: 'dl-sig-003' });
      await submit(BUCKET_A, { assetId: 'dl-sig-002' });
      await submit(BUCKET_B, { assetType: 'road_sign', assetId: 'dl-sgn-001', declaredCondition: 'obscured' });
      return { audit: db.audit, incidents: [...db.incidents.values()] };
    };
    const a = await runOnce();
    const b = await runOnce();
    expect(stableStringify(a)).toBe(stableStringify(b));
    const order = sortIncidentsForQueue(a.incidents).map((d) => d.assetId);
    expect(order).toEqual(['dl-sig-002', 'dl-sig-003', 'dl-sgn-001']);
  });
});
