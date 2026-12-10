import { describe, expect, it } from 'vitest';
import { createAuditLog, prioritiseFinding } from './roadSignInventoryService.js';
import {
  FINDING_FLOORS,
  assessInspection,
  canAccessJurisdiction,
  chainAuditEvents,
  createRoadSignInspectionWorkflow,
  findPersonalData,
  isInspectionOverdue,
  statusForErrorCode,
  validateInspectionInput,
  verifyAuditTrail,
} from './roadSignInspectionWorkflowService.js';
import { MemoryRoadSignInspectionStore } from './roadSignInspectionMemoryStore.js';
import { createSeedInventoryProvider } from '../data/roadSignSeedInventory.js';

const NOW = '2026-12-01T10:00:00.000Z';
const SCHOOL_SIGN = 'RS-KA-BLR-NH44-KM14-02'; // school zone, last inspected 2025-07-01 (overdue)
const STANDARD_SIGN = 'RS-KA-BLR-NH44-KM14-01'; // standard zone, inspected 2026-08-12
const MH_SIGN = 'RS-MH-MUM-WEH-GOREGAON-01';

const inspectorA = { type: 'human', id: 'act-inspector-a', role: 'inspector', jurisdiction: 'IN-KA' };
const inspectorB = { type: 'human', id: 'act-inspector-b', role: 'inspector', jurisdiction: 'IN-KA' };
const supervisorKA = { type: 'human', id: 'act-supervisor-ka', role: 'supervisor', jurisdiction: 'IN-KA' };
const supervisorKA2 = { type: 'human', id: 'act-supervisor-ka-2', role: 'supervisor', jurisdiction: 'IN-KA' };
const supervisorMH = { type: 'human', id: 'act-supervisor-mh', role: 'supervisor', jurisdiction: 'IN-MH' };
const citizen = { type: 'human', id: 'act-citizen', role: 'citizen', jurisdiction: 'IN-KA' };

function setup({ inventory = createSeedInventoryProvider() } = {}) {
  let ms = Date.parse(NOW);
  let seed = 7;
  const store = new MemoryRoadSignInspectionStore();
  const workflow = createRoadSignInspectionWorkflow({
    store,
    inventory,
    clock: () => {
      ms += 1000;
      return new Date(ms).toISOString();
    },
    random: () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    },
  });
  return { store, workflow };
}

const damaged = (overrides = {}) => ({
  assetId: SCHOOL_SIGN,
  condition: 'damaged',
  faceCondition: 'faded',
  damageType: 'bent',
  obstructionPercent: 0,
  tiltDeg: 25,
  observedAt: '2026-12-01T09:30:00.000Z',
  note: 'Sign bent towards the road edge',
  ...overrides,
});

async function codeOf(promise) {
  try {
    await promise;
  } catch (err) {
    return err.code;
  }
  return 'no_error';
}

describe('validateInspectionInput', () => {
  it('accepts a complete manual inspection and normalises it', () => {
    const result = validateInspectionInput(damaged({ clientRequestId: 'req_abcdef12' }), { now: NOW });
    expect(result.ok).toBe(true);
    expect(result.value).toMatchObject({ assetId: SCHOOL_SIGN, condition: 'damaged', damageType: 'bent', tiltDeg: 25, clientRequestId: 'req_abcdef12' });
  });

  it('needs a damage type for a damaged sign and a cause and at least 10% for an obstructed one', () => {
    const d = validateInspectionInput(damaged({ damageType: 'none' }), { now: NOW });
    expect(d.errors).toContainEqual({ field: 'damageType', code: 'damage_required' });
    const o = validateInspectionInput(damaged({ condition: 'obstructed', damageType: 'none', obstructionCause: 'none', obstructionPercent: 5 }), { now: NOW });
    expect(o.errors).toEqual(expect.arrayContaining([
      { field: 'obstructionCause', code: 'cause_required' },
      { field: 'obstructionPercent', code: 'obstruction_too_low' },
    ]));
  });

  it('skips the face fields for a possibly missing sign', () => {
    const r = validateInspectionInput({ assetId: SCHOOL_SIGN, condition: 'possibly_missing', observedAt: NOW }, { now: NOW });
    expect(r.ok).toBe(true);
    expect(r.value.faceCondition).toBeNull();
  });

  it('refuses times in the future or older than 90 days', () => {
    expect(validateInspectionInput(damaged({ observedAt: '2026-12-01T11:00:00Z' }), { now: NOW }).errors).toContainEqual({ field: 'observedAt', code: 'in_future' });
    expect(validateInspectionInput(damaged({ observedAt: '2026-08-01T00:00:00Z' }), { now: NOW }).errors).toContainEqual({ field: 'observedAt', code: 'too_old' });
  });

  it('refuses personal-data fields and unknown fields', () => {
    const r = validateInspectionInput(damaged({ photo: 'data:image/png;base64,AAAA', reporterName: 'x', colour: 'red' }), { now: NOW });
    expect(r.errors).toEqual(expect.arrayContaining([
      { field: 'photo', code: 'personal_data_field' },
      { field: 'reporterName', code: 'personal_data_field' },
      { field: 'colour', code: 'unknown_field' },
    ]));
  });

  it('refuses personal details in the note', () => {
    for (const note of ['call 9876543210 please', 'mail me at someone@example.org', 'car KA 01 AB 1234 parked in front']) {
      const r = validateInspectionInput(damaged({ note }), { now: NOW });
      expect(r.errors.map((e) => e.code)).toContain('personal_data');
    }
    expect(findPersonalData('Sign bent near the bus stop')).toEqual([]);
  });

  it('checks the client request id format', () => {
    expect(validateInspectionInput(damaged({ clientRequestId: 'bad id!' }), { now: NOW }).errors).toContainEqual({ field: 'clientRequestId', code: 'invalid_format' });
  });
});

describe('assessInspection (core rules, manual floors)', () => {
  const asset = { assetId: STANDARD_SIGN, signClass: 'speed_limit', zone: 'standard', lastInspectedAt: '2026-10-01T00:00:00Z', status: 'active' };

  it('rates a clean upright sign as readable', () => {
    const a = assessInspection({ condition: 'readable', obstructionPercent: 0, faceCondition: 'clear', tiltDeg: 0, damageType: 'none' }, asset, NOW);
    expect(a.finding).toBe('readable');
    expect(a.warnings).toEqual([]);
    expect(a.readability.score).toBeGreaterThan(0.75);
  });

  it('only makes the measured band worse with the recorded condition', () => {
    const broken = assessInspection({ condition: 'damaged', obstructionPercent: 0, faceCondition: 'clear', tiltDeg: 0, damageType: 'broken' }, asset, NOW);
    expect(broken.finding).toBe(FINDING_FLOORS.damage.broken);
    expect(broken.findingReasons).toContain('damage:poor');
    const covered = assessInspection({ condition: 'obstructed', obstructionPercent: 95, faceCondition: 'clear', tiltDeg: 0, damageType: 'none', obstructionCause: 'vegetation' }, asset, NOW);
    expect(covered.finding).toBe('unreadable');
  });

  it('warns when "readable" conflicts with the recorded measurements', () => {
    const a = assessInspection({ condition: 'readable', obstructionPercent: 0, faceCondition: 'very_faded', tiltDeg: 0, damageType: 'none' }, asset, NOW);
    expect(a.finding).not.toBe('readable');
    expect(a.warnings).toContain('condition_conflicts_with_measurements');
  });

  it('treats possibly missing as a hint with no readability score', () => {
    const a = assessInspection({ condition: 'possibly_missing' }, asset, NOW);
    expect(a.finding).toBe('likely_missing');
    expect(a.readability).toBeNull();
  });

  it('uses the core priority rules, so school zones and intersections rank higher', () => {
    const obs = { condition: 'damaged', obstructionPercent: 0, faceCondition: 'faded', tiltDeg: 0, damageType: 'bent' };
    const school = assessInspection(obs, { ...asset, zone: 'school_zone', signClass: 'school_zone' }, NOW);
    const junction = assessInspection(obs, { ...asset, zone: 'intersection', signClass: 'give_way' }, NOW);
    const plain = assessInspection(obs, asset, NOW);
    expect(school.priority.score).toBeGreaterThan(plain.priority.score);
    expect(junction.priority.score).toBeGreaterThan(plain.priority.score);
    expect(plain.priority).toEqual(prioritiseFinding({ finding: plain.finding }, asset, NOW));
  });

  it('knows when an inspection is overdue', () => {
    expect(isInspectionOverdue({ lastInspectedAt: null }, NOW)).toBe(true);
    expect(isInspectionOverdue({ lastInspectedAt: '2025-01-01T00:00:00Z' }, NOW)).toBe(true);
    expect(isInspectionOverdue({ lastInspectedAt: '2026-11-01T00:00:00Z' }, NOW)).toBe(false);
  });
});

describe('audit chain and helpers', () => {
  it('chains core audit events and detects tampering', () => {
    const log = createAuditLog();
    log.append('inspection.submitted', 'act-1', 'rsi-1', { condition: 'damaged' }, NOW);
    log.append('review.approved', 'act-2', 'rsi-1', { decision: 'approve' }, NOW);
    const chain = chainAuditEvents([], log.all());
    expect(verifyAuditTrail(chain)).toEqual({ ok: true, brokenAt: null });
    const tampered = chain.map((e, i) => (i === 0 ? { ...e, actorId: 'act-9' } : e));
    expect(verifyAuditTrail(tampered).ok).toBe(false);
  });

  it('maps error codes to HTTP status and checks jurisdictions', () => {
    expect(statusForErrorCode('four_eyes')).toBe(403);
    expect(statusForErrorCode('version_conflict')).toBe(409);
    expect(statusForErrorCode('invalid_input')).toBe(400);
    expect(canAccessJurisdiction({ jurisdiction: '*' }, 'IN-MH')).toBe(true);
    expect(canAccessJurisdiction({ jurisdiction: 'IN-KA' }, 'IN-MH')).toBe(false);
  });
});

describe('workflow: access rules', () => {
  it('refuses anyone who is not a signed-in inspector or supervisor with an area', async () => {
    const { workflow } = setup();
    expect(await codeOf(workflow.listReports(null))).toBe('unauthenticated');
    expect(await codeOf(workflow.listReports({ ...inspectorA, type: 'model' }))).toBe('unauthenticated');
    expect(await codeOf(workflow.listReports(citizen))).toBe('forbidden');
    expect(await codeOf(workflow.listReports({ ...inspectorA, jurisdiction: '' }))).toBe('forbidden');
  });

  it('keeps each area to its own records', async () => {
    const { workflow } = setup();
    expect(await codeOf(workflow.submitReport(inspectorA, damaged({ assetId: MH_SIGN })))).toBe('jurisdiction_forbidden');
    const { report } = await workflow.submitReport(inspectorA, damaged());
    expect(await codeOf(workflow.getReport(supervisorMH, report.id))).toBe('jurisdiction_forbidden');
    expect((await workflow.listReports(supervisorMH)).items).toEqual([]);
    expect((await workflow.listAssets(supervisorMH)).items.every((a) => a.jurisdiction === 'IN-MH')).toBe(true);
    expect(await codeOf(workflow.reviewReport(supervisorMH, report.id, { decision: 'approve', note: 'Looks right to me', expectedRevision: 1 }))).toBe('jurisdiction_forbidden');
  });

  it('refuses an unknown sign', async () => {
    const { workflow } = setup();
    expect(await codeOf(workflow.submitReport(inspectorA, damaged({ assetId: 'RS-NOPE-01' })))).toBe('not_found');
  });

  it('fails safely when the inventory cannot be loaded', async () => {
    const { workflow } = setup({ inventory: { id: 'broken', listSegments: async () => { throw new Error('down'); }, listAssets: async () => [] } });
    expect(await codeOf(workflow.submitReport(inspectorA, damaged()))).toBe('inventory_unavailable');
  });
});

describe('workflow: report, review, task, inventory change', () => {
  it('runs the whole flow with human approval at every consequential step', async () => {
    const { workflow, store } = setup();

    // 1. Inspector records a damaged school-zone sign.
    const sent = await workflow.submitReport(inspectorA, damaged({ clientRequestId: 'req_flow_0001' }));
    const report = sent.report;
    expect(report.status).toBe('pending_review');
    expect(report.priorityBand).toBe('P1');
    expect(report.payloadHash).toBeUndefined();
    expect(report.auditCheck.ok).toBe(true);
    expect((await store.list('tasks')).items).toEqual([]);

    // Same request again: no second report. Same id with other details: refused.
    const again = await workflow.submitReport(inspectorA, damaged({ clientRequestId: 'req_flow_0001' }));
    expect(again).toMatchObject({ duplicate: true, report: { id: report.id } });
    expect(await codeOf(workflow.submitReport(inspectorA, damaged({ clientRequestId: 'req_flow_0001', tiltDeg: 45 })))).toBe('idempotency_conflict');

    // Supervisors in the area are told; the sender is not.
    const supNotes = await workflow.listNotifications(supervisorKA);
    expect(supNotes.items.map((n) => n.type)).toContain('report_submitted');
    expect((await workflow.listNotifications(inspectorA)).items).toEqual([]);

    // 2. Nobody approves their own report; an inspector cannot approve at all.
    expect(await codeOf(workflow.reviewReport(inspectorA, report.id, { decision: 'approve', note: 'Approving my own work', expectedRevision: 1 }))).toBe('four_eyes');
    expect(await codeOf(workflow.reviewReport(inspectorB, report.id, { decision: 'approve', note: 'Looks right to me', expectedRevision: 1 }))).toBe('forbidden');
    expect(await codeOf(workflow.reviewReport(supervisorKA, report.id, { decision: 'approve', note: 'ok', expectedRevision: 1 }))).toBe('invalid_input');

    // 3. Another inspector corrects the values: new revision, old one kept.
    const corrected = await workflow.reviewReport(inspectorB, report.id, {
      decision: 'correct',
      note: 'Sign is broken, not only bent',
      expectedRevision: 1,
      correction: { damageType: 'broken' },
    });
    expect(corrected.report.revision).toBe(2);
    expect(corrected.report.assessment.finding).toBe('poor');
    expect(await codeOf(workflow.reviewReport(supervisorKA, report.id, { decision: 'approve', note: 'Stale revision', expectedRevision: 1 }))).toBe('version_conflict');
    const full = await workflow.getReport(supervisorKA, report.id);
    expect(full.report.revisions).toHaveLength(1);
    expect(full.report.revisions[0].observation.damageType).toBe('bent');
    expect((await workflow.listNotifications(inspectorA)).items.map((n) => n.type)).toContain('report_corrected');

    // 4. A supervisor approves: an inspection task is created, never a repair order.
    const approved = await workflow.reviewReport(supervisorKA, report.id, { decision: 'approve', note: 'Confirmed from the notes', expectedRevision: 2 });
    expect(approved.report.status).toBe('approved');
    expect(approved.task).toMatchObject({ status: 'open', action: 'inspect_on_site', assetId: SCHOOL_SIGN, priorityBand: 'P1' });
    expect(approved.report.taskId).toBe(approved.task.id);
    expect(await codeOf(workflow.reviewReport(supervisorKA2, report.id, { decision: 'reject', note: 'Too late now', expectedRevision: 2 }))).toBe('not_pending');
    const sign = (await workflow.listAssets(supervisorKA)).items.find((a) => a.assetId === SCHOOL_SIGN);
    expect(sign).toMatchObject({ lastInspectedAt: '2026-12-01T09:30:00.000Z', lastCondition: 'damaged', status: 'active', overdue: false });

    const audit = (await workflow.getReport(supervisorKA, report.id)).report.audit;
    expect(audit.map((e) => e.type)).toEqual(['inspection.submitted', 'review.enqueued', 'review.corrected', 'inspection.reassessed', 'review.approved', 'task.linked']);
    expect(JSON.stringify(audit)).not.toMatch(/Sign is broken|Confirmed from the notes/);

    // 5. Task: start, then complete with "confirmed missing"; inspectors cannot cancel.
    const taskId = approved.task.id;
    expect(await codeOf(workflow.updateTask(inspectorA, taskId, { status: 'completed', outcome: 'fixed_on_site', note: 'Skipping ahead', expectedVersion: 1 }))).toBe('invalid_transition');
    expect(await codeOf(workflow.updateTask(inspectorA, taskId, { status: 'cancelled', note: 'Not needed anymore', expectedVersion: 1 }))).toBe('forbidden');
    const started = await workflow.updateTask(inspectorA, taskId, { status: 'in_progress', expectedVersion: 1 });
    expect(started.task.status).toBe('in_progress');
    const done = await workflow.updateTask(inspectorA, taskId, { status: 'completed', outcome: 'confirmed_missing', note: 'Only the post is left', expectedVersion: 2 });
    expect(done.task).toMatchObject({ status: 'completed', outcome: 'confirmed_missing' });
    expect(done.suggestedChange).toEqual({ type: 'set_status', assetId: SCHOOL_SIGN, changes: { status: 'missing' }, taskId });
    // A suggestion does not change the inventory.
    expect((await workflow.listAssets(supervisorKA)).items.find((a) => a.assetId === SCHOOL_SIGN).status).toBe('active');

    // 6. Inventory change needs a supervisor who did not propose it.
    const proposed = await workflow.proposeChange(supervisorKA, { ...done.suggestedChange, reason: 'Confirmed missing during the site visit' });
    expect(proposed.change).toMatchObject({ status: 'pending_approval', before: { status: 'active' } });
    expect(await codeOf(workflow.reviewChange(supervisorKA, proposed.change.id, { decision: 'approve', note: 'Approving my own change', expectedVersion: 1 }))).toBe('four_eyes');
    expect(await codeOf(workflow.reviewChange(inspectorB, proposed.change.id, { decision: 'approve', note: 'Inspector trying to approve', expectedVersion: 1 }))).toBe('forbidden');
    const decided = await workflow.reviewChange(supervisorKA2, proposed.change.id, { decision: 'approve', note: 'Matches the task outcome', expectedVersion: 1 });
    expect(decided.change.status).toBe('approved');
    const after = (await workflow.listAssets(supervisorKA)).items.find((a) => a.assetId === SCHOOL_SIGN);
    expect(after.status).toBe('missing');
    expect(after.history.map((h) => h.action)).toEqual(['inspection_recorded', 'change_set_status']);
    expect(await codeOf(workflow.proposeChange(inspectorA, { type: 'set_status', assetId: SCHOOL_SIGN, changes: { status: 'missing' }, reason: 'Same value again' }))).toBe('no_change');

    // 7. Summary counts and notification read state.
    const sum = await workflow.summary(supervisorKA);
    expect(sum).toMatchObject({ reports: { pending: 0 }, tasks: { completed: 1 }, changes: { pending: 0 }, storage: { kind: 'memory', persistent: false }, inventory: { synthetic: true } });
    const notes = await workflow.listNotifications(inspectorA);
    const unread = notes.items.find((n) => !n.read);
    await workflow.markNotificationRead(inspectorA, unread.id);
    const reread = await workflow.listNotifications(inspectorA);
    expect(reread.items.find((n) => n.id === unread.id).read).toBe(true);
    expect(reread.unread).toBe(notes.unread - 1);
    expect(await codeOf(workflow.markNotificationRead(supervisorMH, unread.id))).toBe('not_found');
  });

  it('creates no task when an approved finding is readable, and rejection creates nothing', async () => {
    const { workflow, store } = setup();
    const readable = await workflow.submitReport(inspectorA, damaged({ assetId: STANDARD_SIGN, condition: 'readable', faceCondition: 'clear', damageType: 'none', tiltDeg: 0 }));
    const ok = await workflow.reviewReport(supervisorKA, readable.report.id, { decision: 'approve', note: 'Readable on site', expectedRevision: 1 });
    expect(ok.task).toBeNull();
    const second = await workflow.submitReport(inspectorA, damaged());
    const rejected = await workflow.reviewReport(supervisorKA, second.report.id, { decision: 'reject', note: 'Wrong sign selected', expectedRevision: 1 });
    expect(rejected.report.status).toBe('rejected');
    expect((await store.list('tasks')).items).toEqual([]);
  });

  it('blocks decisions when the stored history was altered', async () => {
    const { workflow, store } = setup();
    const { report } = await workflow.submitReport(inspectorA, damaged());
    const stored = await store.get('reports', report.id);
    stored.audit[0].actorId = 'act-someone-else';
    await store.replace('reports', { ...stored, version: stored.version + 1 }, stored.version);
    const listed = (await workflow.listReports(supervisorKA)).items[0];
    expect(listed.auditCheck.ok).toBe(false);
    expect(await codeOf(workflow.reviewReport(supervisorKA, report.id, { decision: 'approve', note: 'Should be blocked', expectedRevision: 1 }))).toBe('audit_broken');
  });

  it('adds a sign only near its road and only after approval', async () => {
    const { workflow } = setup();
    const far = { type: 'add_sign', reason: 'Sign seen but not listed', changes: { segmentId: 'seg-ka-blr-nh44-01', signClass: 'no_entry', lat: 12.5, lng: 77.0, facingDeg: 90, zone: 'standard' } };
    expect(await codeOf(workflow.proposeChange(inspectorA, far))).toBe('invalid_input');
    const blank = { ...far, changes: { ...far.changes, lat: '', facingDeg: null } };
    const blankErr = await workflow.proposeChange(inspectorA, blank).catch((e) => e);
    expect(blankErr.details.map((d) => d.field)).toEqual(expect.arrayContaining(['changes.lat', 'changes.facingDeg']));
    const near = { ...far, changes: { ...far.changes, lat: 13.0386, lng: 77.5982 } };
    const { change } = await workflow.proposeChange(inspectorA, near);
    expect((await workflow.listAssets(supervisorKA)).items.some((a) => a.assetId === change.assetId)).toBe(false);
    await workflow.reviewChange(supervisorKA, change.id, { decision: 'approve', note: 'Seen on the site plan', expectedVersion: 1 });
    const added = (await workflow.listAssets(supervisorKA)).items.find((a) => a.assetId === change.assetId);
    expect(added).toMatchObject({ signClass: 'no_entry', status: 'active', synthetic: false, jurisdiction: 'IN-KA' });
    expect(await codeOf(workflow.proposeChange(inspectorA, near))).toBe('duplicate');
  });

  it('finds a listed sign by position with the core matcher', async () => {
    const { workflow } = setup();
    const hit = await workflow.locateSign(inspectorA, { lat: '13.03742', lng: '77.59766', signClass: 'school_zone' });
    expect(hit).toMatchObject({ state: 'matched', best: { assetId: SCHOOL_SIGN }, facingChecked: false });
    const miss = await workflow.locateSign(inspectorA, { lat: '13.03742', lng: '77.59766', signClass: 'stop' });
    expect(miss.state).toBe('unmatched_detection');
    expect(await codeOf(workflow.locateSign(inspectorA, { lat: '', lng: '77.5', signClass: 'stop' }))).toBe('invalid_input');
    expect(await codeOf(workflow.locateSign(supervisorMH, { lat: '13.03742', lng: '77.59766', signClass: 'school_zone' }))).toBe('no_error');
    expect((await workflow.locateSign(supervisorMH, { lat: '13.03742', lng: '77.59766', signClass: 'school_zone' })).state).toBe('unmatched_detection');
  });

  it('pages lists newest first and filters by status', async () => {
    const { workflow } = setup();
    for (let i = 0; i < 3; i += 1) await workflow.submitReport(inspectorA, damaged({ tiltDeg: 10 + i }));
    const first = await workflow.listReports(supervisorKA, { status: 'pending_review', limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBeTruthy();
    const second = await workflow.listReports(supervisorKA, { status: 'pending_review', limit: 2, cursor: first.nextCursor });
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect(await codeOf(workflow.listReports(supervisorKA, { status: 'bogus' }))).toBe('invalid_input');
    expect((await workflow.listReports(supervisorKA, { assetId: SCHOOL_SIGN })).items).toHaveLength(3);
  });
});
