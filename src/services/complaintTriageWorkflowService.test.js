/**
 * Integration tests for the complaint triage workflow (#2752): the core triage service
 * from #2907, the grievance department routing rules (#1445) and the municipal
 * grievance workflow (#1669), on the in-memory store.
 *
 * All complaints, areas and people are SYNTHETIC. These tests check the workflow rules;
 * they are not evidence of classification accuracy in any real language.
 *
 * The municipal workflow reads the wall clock, so Date is faked and moved together with
 * the workflow's injected clock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComplaintWorkflowError, WORKFLOW_POLICY, can, createComplaintTriageWorkflow, statusForErrorCode } from './complaintTriageWorkflowService.js';
import { MemoryComplaintTriageStore } from './complaintTriageMemoryStore.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const START = Date.parse('2026-12-01T09:00:00.000Z');

const human = (id, role, jurisdiction = '') => ({ type: 'human', id, role, jurisdiction });
const citizen = human('ref-citizen-a', 'citizen');
const citizenB = human('ref-citizen-b', 'citizen');
const officer = human('ref-officer-north', 'triage_officer', 'demo-north');
const supervisor = human('ref-supervisor-north', 'supervisor', 'demo-north');
const supervisorAll = human('ref-supervisor-all', 'supervisor', '*');
const department = human('ref-department-north', 'department_officer', 'demo-north');
const auditor = human('ref-auditor', 'auditor', '*');
const appealsSupervisor = human('ref-supervisor-appeals', 'supervisor', '*');
const southOfficer = human('ref-officer-south', 'triage_officer', 'demo-south');

const ROAD = 'Deep pothole and broken road near the junction, two wheelers are falling';
const GARBAGE = 'Garbage has not been collected for a week and the waste is spreading';

let nowMs;
let store;
let wf;
let seq;

function advance(ms) {
  nowMs += ms;
  vi.setSystemTime(nowMs);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  nowMs = START;
  vi.setSystemTime(nowMs);
  seq = 0;
  store = new MemoryComplaintTriageStore();
  wf = createComplaintTriageWorkflow({ store, clock: () => nowMs });
});

afterEach(() => {
  vi.useRealTimers();
});

function form(over = {}) {
  seq += 1;
  return {
    jurisdiction: 'demo-north',
    wardId: 'N-01',
    citizenCategory: 'not_sure',
    landmarkType: 'main_road',
    startedWhen: 'this_week',
    danger: false,
    description: ROAD,
    notifyLanguage: 'en',
    clientRequestId: `request-${String(seq).padStart(4, '0')}`,
    consent: true,
    ...over,
  };
}

async function submit(over = {}, actor = citizen) {
  return (await wf.submitComplaint(actor, form(over))).complaint;
}

async function expectCode(promise, code) {
  const err = await promise.then(() => null, (e) => e);
  expect(err, `expected ${code}`).toBeInstanceOf(ComplaintWorkflowError);
  expect(err.code).toBe(code);
  return err;
}

const staffView = async (actor, id) => (await wf.getComplaint(actor, id)).complaint;
const stored = () => JSON.stringify([...store.data.values()].map((c) => [...c.values()]));

async function routed(over = {}) {
  const c = await submit(over);
  await wf.reviewComplaint(officer, c.id, { decision: 'approve', note: 'Matches the road category' });
  return c;
}

describe('citizen submission', () => {
  it('stores only redacted text and returns a tracking view with a plain explanation', async () => {
    const c = await submit({ description: `My name is Ravi Kumar, call 9876543210. ${ROAD} near house no 12/3` });
    expect(c.trackingCode).toMatch(/^CT-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(c.status).toBe('awaiting_review');
    expect(c.description.text).toContain('[name]');
    expect(c.description.text).toContain('[address]');
    expect(c.description.redactionCounts).toMatchObject({ name: 1, address: 1, long_number: 1 });
    expect(c.explanation.everyDecisionByAPerson).toBe(true);
    expect(c.explanation.reasons).toContain('medium_confidence');
    const all = stored();
    expect(all).not.toContain('Ravi');
    expect(all).not.toContain('9876543210');
    expect(all).not.toContain('12/3');
  });

  it('validates the structured form and names each field', async () => {
    const err = await expectCode(wf.submitComplaint(citizen, { ...form(), jurisdiction: 'nowhere', startedWhen: undefined, consent: false, description: 'short' }), 'invalid_input');
    expect(err.details.map((d) => d.field).sort()).toEqual(['consent', 'description', 'jurisdiction', 'startedWhen']);
    await expectCode(wf.submitComplaint(citizen, form({ wardId: 'S-01' })), 'invalid_input');
    await expectCode(wf.submitComplaint(citizen, form({ citizenCategory: 'fire' })), 'invalid_input');
    await expectCode(wf.submitComplaint(citizen, { ...form(), extra: 1 }), 'invalid_input');
  });

  it('refuses personal-data fields and text that is only personal data', async () => {
    const err = await expectCode(wf.submitComplaint(citizen, { ...form(), name: 'Ravi', phone: '9876543210' }), 'personal_data_rejected');
    expect(err.details.map((d) => d.field)).toEqual(['name', 'phone']);
    const short = await expectCode(wf.submitComplaint(citizen, form({ description: 'Mr Ravi Kumar 9876543210' })), 'invalid_input');
    expect(short.details).toEqual([{ field: 'description', code: 'too_short_after_redaction' }]);
    expect(store.data.get('complaints').size).toBe(0);
  });

  it('is idempotent per request id and refuses a reused id with other content', async () => {
    const body = form();
    const first = await wf.submitComplaint(citizen, body);
    const again = await wf.submitComplaint(citizen, body);
    expect(again.replay).toBe(true);
    expect(again.complaint.id).toBe(first.complaint.id);
    await expectCode(wf.submitComplaint(citizen, { ...body, description: GARBAGE }), 'idempotency_conflict');
    expect(store.data.get('complaints').size).toBe(1);
  });

  it('needs a signed-in person', async () => {
    await expectCode(wf.submitComplaint(null, form()), 'unauthenticated');
    await expectCode(wf.submitComplaint({ type: 'service', id: 'svc-1', role: 'citizen' }, form()), 'unauthenticated');
  });
});

describe('triage, urgency and explanation', () => {
  it('suggests from the routing phrase rules, never as a calibrated or high-confidence result', async () => {
    const c = await submit();
    const v = await staffView(officer, c.id);
    expect(v.triage.suggestion).toMatchObject({ category: 'road_damage', department: 'dept.roads', calibrated: false });
    expect(v.triage.suggestion.confidence).toBeLessThan(0.85);
    expect(v.triage.queue).toBe('human.review_suggested');
    expect(v.classifier).toMatchObject({ mode: 'keyword_rules', calibrated: false, scripts: ['latin'] });
    expect(v.routingEvidence.ranked[0]).toMatchObject({ routingCategory: 'ROADS_AND_INFRASTRUCTURE', category: 'road_damage' });
    expect(v.routingEvidence.ranked[0].evidencePhrases).toEqual(expect.arrayContaining(['pothole', 'broken road']));
    // The synthetic area declares no official jurisdiction, so no rule is shown as verified for it.
    expect(v.suggestedRule).toMatchObject({ appliesToArea: false });
    expect(v.available.review).toEqual(['approve', 'correct', 'reject']);
  });

  it('marks emergency keywords and citizen-reported danger urgent and requires a supervisor', async () => {
    const fire = await submit({ description: 'There is a fire and the transformer is sparking near the market' });
    expect(fire.urgency).toBe('urgent');
    expect(fire.urgencySources).toEqual(['emergency_keyword']);
    expect(fire.explanation.reasons).toContain('emergency_keyword');
    const v = await staffView(officer, fire.id);
    expect(v.review.requiredRole).toBe('supervisor');
    expect(v.available.review).toEqual([]);
    await expectCode(wf.reviewComplaint(officer, fire.id, { decision: 'reject', reasonCode: 'DUPLICATE_REPORT', note: 'Duplicate of another one' }), 'forbidden');

    const danger = await submit({ danger: true, description: GARBAGE });
    expect(danger.urgency).toBe('urgent');
    expect(danger.urgencySources).toEqual(['citizen_reported_danger']);
    const notes = await wf.listNotifications(supervisor);
    expect(notes.items.filter((n) => n.messageKey === 'staff_new_urgent')).toHaveLength(2);
    expect((await wf.listNotifications(officer)).items.filter((n) => n.complaintId === fire.id)).toHaveLength(0);
  });

  it('sends scripts the phrase rules do not cover to language review without a suggestion to approve', async () => {
    const c = await submit({ description: 'पानी की सप्लाई तीन दिन से बंद है, बहुत परेशानी है' });
    const v = await staffView(officer, c.id);
    expect(v.triage.language.script).toBe('devanagari');
    expect(v.triage.queue).toBe('human.language_review');
    expect(v.triage.reasons).toContain('language_not_supported_by_model');
    expect(v.triage.flags).toContain('script_not_covered_by_model');
    expect(v.available.review).toEqual(['correct', 'reject']);
    await expectCode(wf.reviewComplaint(officer, c.id, { decision: 'approve', note: 'Looks like water' }), 'no_suggestion');
  });

  it('flags a different citizen category and a ward without the suggested department', async () => {
    const c = await submit({ citizenCategory: 'water_supply' });
    expect((await staffView(officer, c.id)).flags).toEqual(['citizen_category_differs']);
    const n3 = await submit({ wardId: 'N-03', description: 'Sewer overflow near the market and the manhole is open' });
    const v = await staffView(officer, n3.id);
    expect(v.triage.suggestion).toMatchObject({ category: 'drainage_flooding', department: null });
    // Without a department in this ward the suggestion cannot be approved as is.
    expect(v.available.review).toEqual(['correct', 'reject']);
  });

  it('asks a person to find the ward when none was given', async () => {
    const c = await submit({ wardId: '' });
    expect(c.explanation.reasons).toContain('ward_missing');
    expect((await staffView(officer, c.id)).available.review).toEqual(['correct', 'reject']);
  });
});

describe('review and routing into the municipal grievance workflow', () => {
  it('routes an approved suggestion as a municipal grievance with stage and due date', async () => {
    const c = await routed();
    const v = await staffView(supervisor, c.id);
    expect(v.status).toBe('routed');
    expect(v.routing).toMatchObject({ category: 'road_damage', department: 'dept.roads', wardId: 'N-01' });
    expect(v.grievance).toMatchObject({ stage: 'WARD_OFFICER', status: 'SUBMITTED', overdue: false });
    expect(Date.parse(v.grievance.dueAt) - START).toBe(72 * HOUR);
    expect(v.review.decision).toMatchObject({ decision: 'approve', role: 'triage_officer', by: 'other' });
    const mine = (await wf.listMine(citizen)).items[0];
    expect(mine).toMatchObject({ status: 'routed', department: 'dept.roads', stage: 'WARD_OFFICER' });
    expect(mine.timeline.map((e) => e.event)).toEqual(['submitted', 'routed']);
    expect((await wf.listNotifications(citizen)).items.map((n) => n.messageKey)).toEqual(expect.arrayContaining(['submitted', 'routed']));
    expect((await wf.listNotifications(department)).items.map((n) => n.messageKey)).toEqual(['staff_routed']);
  });

  it('checks the correction fields against the ward and the reason rules', async () => {
    const c = await submit();
    await expectCode(wf.reviewComplaint(officer, c.id, { decision: 'correct', category: 'drainage_flooding', department: 'dept.drainage', wardId: 'N-03', note: 'Drain problem' }), 'invalid_department');
    await expectCode(wf.reviewComplaint(officer, c.id, { decision: 'correct', category: 'nope', department: 'dept.roads', note: 'Road problem' }), 'invalid_category');
    await expectCode(wf.reviewComplaint(officer, c.id, { decision: 'reject', note: 'Not a civic issue' }), 'invalid_reason_code');
    await expectCode(wf.reviewComplaint(officer, c.id, { decision: 'approve', note: 'ok' }), 'note_required');
    await expectCode(wf.reviewComplaint(officer, c.id, { decision: 'escalate', note: 'Something' }), 'invalid_decision');
    const done = await wf.reviewComplaint(officer, c.id, { decision: 'correct', category: 'road_damage', department: 'dept.general', wardId: 'N-02', urgency: 'high', note: 'General desk handles this ward' });
    expect(done.complaint.routing).toMatchObject({ department: 'dept.general', wardId: 'N-02' });
    expect(done.complaint.urgencySources).toContain('set_by_reviewer');
  });

  it('enforces roles, area and own-complaint rules', async () => {
    const c = await submit();
    await expectCode(wf.reviewComplaint(citizen, c.id, { decision: 'approve', note: 'I approve this' }), 'forbidden');
    await expectCode(wf.reviewComplaint(department, c.id, { decision: 'approve', note: 'I approve this' }), 'forbidden');
    await expectCode(wf.reviewComplaint(southOfficer, c.id, { decision: 'approve', note: 'I approve this' }), 'jurisdiction_forbidden');
    await expectCode(wf.listQueue(southOfficer, { jurisdiction: 'demo-north' }), 'jurisdiction_forbidden');
    await expectCode(wf.getComplaint(citizenB, c.id), 'not_found');
    const own = await submit({}, officer);
    await expectCode(wf.reviewComplaint(officer, own.id, { decision: 'approve', note: 'Approving mine' }), 'own_complaint');
    expect((await wf.getComplaint(officer, own.id, { as: 'citizen' })).view).toBe('citizen');
  });

  it('refuses a stale version', async () => {
    const c = await submit();
    await expectCode(wf.reviewComplaint(officer, c.id, { decision: 'approve', note: 'Matches the road', expectedVersion: c.version + 1 }), 'version_conflict');
  });

  it('rejects with a reason code and tells the citizen in plain words', async () => {
    const c = await submit();
    await wf.reviewComplaint(officer, c.id, { decision: 'reject', reasonCode: 'DUPLICATE_REPORT', note: 'Same pothole as an earlier complaint' });
    const mine = (await wf.listMine(citizen)).items[0];
    expect(mine.status).toBe('rejected');
    expect(mine.explanation.rejectReason).toBe('DUPLICATE_REPORT');
    expect(mine.actions.canAppeal).toBe(true);
    expect(Date.parse(mine.actions.appealUntil) - START).toBe(30 * DAY);
  });
});

describe('department work, tracking and appeals', () => {
  it('follows the municipal stages through escalation, resolution, appeal and overdue checks', async () => {
    const c = await routed();
    await expectCode(wf.departmentAction(department, c.id, { action: 'RESOLVE', reasonCode: 'SATISFACTORILY_RESOLVED' }), 'note_required');
    await wf.departmentAction(department, c.id, { action: 'START_WORK' });
    await wf.departmentAction(department, c.id, { action: 'RETURN_FOR_INFO', reasonCode: 'INSUFFICIENT_EVIDENCE', note: 'Which side of the junction?' });
    expect((await wf.listMine(citizen)).items[0].status).toBe('needs_information');

    const added = await wf.requestCorrection(citizen, c.id, { field: 'details', text: 'It is on the north side near the temple' });
    await expectCode(wf.requestCorrection(citizen, c.id, { field: 'ward', proposedWardId: 'N-02' }), 'bad_state');
    await wf.decideCorrection(officer, c.id, added.correctionId, { decision: 'accept' });

    await wf.departmentAction(department, c.id, { action: 'START_WORK' });
    await wf.departmentAction(department, c.id, { action: 'ESCALATE', reasonCode: 'BUDGET_ALLOCATION_REQUIRED', note: 'Needs a resurfacing budget' });
    let v = await staffView(supervisor, c.id);
    expect(v.grievance.stage).toBe('ZONAL_COMMISSIONER');
    expect(v.description.additions).toHaveLength(1);

    advance(6 * DAY);
    expect((await wf.listQueue(supervisor, { queue: 'department' })).items[0].overdue).toBe(true);
    expect((await wf.summary(supervisor)).overdue).toBe(1);

    await wf.departmentAction(supervisor, c.id, { action: 'RESOLVE', reasonCode: 'SATISFACTORILY_RESOLVED', note: 'Road resurfaced last week' });
    const appealed = await wf.fileAppeal(citizen, c.id, { grounds: 'The pothole came back after the first rain' });
    expect(appealed.complaint.status).toBe('appealed');
    expect(appealed.complaint.appeal).toMatchObject({ kind: 'department', status: 'open' });

    await expectCode(wf.decideAppeal(department, c.id, { outcome: 'overturn', note: 'Reopen the work order' }), 'forbidden');
    // The supervisor who resolved it cannot decide the appeal.
    await expectCode(wf.decideAppeal(supervisor, c.id, { outcome: 'overturn', note: 'Reopen the work order' }), 'four_eyes');
    v = await staffView(supervisor, c.id);
    expect(v.available.appeal).toBe(false);
    await wf.decideAppeal(supervisorAll, c.id, { outcome: 'overturn', note: 'Photos from the ward show it is back' });
    v = await staffView(supervisorAll, c.id);
    expect(v.status).toBe('in_progress');
    expect(v.grievance.stage).toBe('APPELLATE_AUTHORITY');
    expect((await wf.listMine(citizen)).items[0].timeline.map((e) => e.event)).toEqual([
      'submitted', 'routed', 'work_started', 'information_requested', 'correction_requested', 'correction_accepted',
      'work_started', 'escalated', 'resolved', 'appeal_filed', 'appeal_overturned',
    ]);
  });

  it('lets a different supervisor decide a triage appeal and limits appeals and the window', async () => {
    const c = await submit();
    await wf.reviewComplaint(supervisor, c.id, { decision: 'reject', reasonCode: 'INSUFFICIENT_EVIDENCE', note: 'Location is not clear' });
    await wf.fileAppeal(citizen, c.id, { grounds: 'The junction is clearly named in my text' });
    await expectCode(wf.decideAppeal(supervisor, c.id, { outcome: 'overturn', note: 'Reconsidered the case' }), 'four_eyes');
    await wf.decideAppeal(supervisorAll, c.id, { outcome: 'overturn', note: 'The junction is identifiable' });
    let v = await staffView(officer, c.id);
    expect(v).toMatchObject({ status: 'awaiting_review', review: { requiredRole: 'supervisor', reopenedByAppeal: true } });
    expect(v.available.review).toEqual([]);

    await wf.reviewComplaint(supervisor, c.id, { decision: 'reject', reasonCode: 'DUPLICATE_REPORT', note: 'Duplicate of an open complaint' });
    await wf.fileAppeal(citizen, c.id, { grounds: 'There is no other complaint about this junction' });
    // A second appeal goes to someone who decided neither the decision nor the first appeal.
    await expectCode(wf.decideAppeal(supervisorAll, c.id, { outcome: 'uphold', note: 'Duplicate confirmed in the register' }), 'four_eyes');
    await wf.decideAppeal(appealsSupervisor, c.id, { outcome: 'uphold', note: 'Duplicate confirmed in the register' });
    v = await staffView(officer, c.id);
    expect(v.status).toBe('rejected');
    await expectCode(wf.fileAppeal(citizen, c.id, { grounds: 'I still think this decision is wrong' }), 'appeal_limit_reached');

    const late = await submit({ description: GARBAGE });
    await wf.reviewComplaint(officer, late.id, { decision: 'reject', reasonCode: 'DUPLICATE_REPORT', note: 'Duplicate garbage complaint' });
    advance(31 * DAY);
    await expectCode(wf.fileAppeal(citizen, late.id, { grounds: 'The garbage is still there today' }), 'appeal_window_closed');
    await expectCode(wf.fileAppeal(citizen, late.id, { grounds: 'short' }), 'note_required');
  });
});

describe('corrections before review', () => {
  it('re-runs triage when a person accepts a ward correction and needs a reason to decline', async () => {
    const c = await submit({ wardId: '' });
    const { correctionId } = await wf.requestCorrection(citizen, c.id, { field: 'ward', proposedWardId: 'N-02' });
    expect((await wf.listQueue(officer, { queue: 'corrections' })).items.map((i) => i.id)).toEqual([c.id]);
    await expectCode(wf.decideCorrection(officer, c.id, correctionId, { decision: 'decline' }), 'note_required');
    await wf.decideCorrection(officer, c.id, correctionId, { decision: 'accept' });
    const v = await staffView(officer, c.id);
    expect(v.wardId).toBe('N-02');
    expect(v.triage.reasons).not.toContain('ward_missing');
    expect(v.available.review).toContain('approve');
    expect((await wf.listQueue(officer, { queue: 'corrections' })).items).toEqual([]);
    expect((await wf.listNotifications(citizen)).items.map((n) => n.messageKey)).toContain('correction_accepted');
  });

  it('limits open corrections and checks the proposals', async () => {
    const c = await submit();
    await expectCode(wf.requestCorrection(citizen, c.id, { field: 'category', proposedCategory: 'fire' }), 'invalid_category');
    await expectCode(wf.requestCorrection(citizen, c.id, { field: 'ward', proposedWardId: 'S-01' }), 'invalid_ward');
    await expectCode(wf.requestCorrection(citizenB, c.id, { field: 'details', text: 'Someone else adding details' }), 'not_found');
    await wf.requestCorrection(citizen, c.id, { field: 'category', proposedCategory: 'road_damage' });
    await wf.requestCorrection(citizen, c.id, { field: 'details', text: 'The pothole is about one metre wide' });
    await expectCode(wf.requestCorrection(citizen, c.id, { field: 'details', text: 'It is getting deeper every day' }), 'correction_limit_reached');
  });
});

describe('closure', () => {
  it('closes only after the citizen confirms or the appeal time ends, and needs a supervisor for urgent cases', async () => {
    const c = await routed();
    await wf.departmentAction(department, c.id, { action: 'RESOLVE', reasonCode: 'SATISFACTORILY_RESOLVED', note: 'Pothole filled' });
    await expectCode(wf.closeComplaint(officer, c.id, { reason: 'Work finished and checked' }), 'closure_not_allowed_yet');
    await wf.confirmResolution(citizen, c.id);
    await expectCode(wf.closeComplaint(department, c.id, { reason: 'Work finished and checked' }), 'forbidden');
    await expectCode(wf.closeComplaint(officer, c.id, { reason: 'short' }), 'note_required');
    const closed = await wf.closeComplaint(officer, c.id, { reason: 'Citizen confirmed the repair' });
    expect(closed.complaint.status).toBe('closed');
    expect(closed.complaint.grievance.status).toBe('CLOSED');

    const urgent = await submit({ danger: true });
    await wf.reviewComplaint(supervisor, urgent.id, { decision: 'approve', note: 'Dangerous pothole' });
    await expectCode(wf.departmentAction(department, urgent.id, { action: 'REJECT', reasonCode: 'DUPLICATE_REPORT', note: 'Duplicate of another' }), 'supervisor_required');
    await wf.departmentAction(department, urgent.id, { action: 'RESOLVE', reasonCode: 'SATISFACTORILY_RESOLVED', note: 'Barricaded and filled' });
    advance(31 * DAY);
    await expectCode(wf.closeComplaint(officer, urgent.id, { reason: 'Appeal time is over now' }), 'supervisor_required');
    expect((await wf.closeComplaint(supervisor, urgent.id, { reason: 'Appeal time is over now' })).complaint.status).toBe('closed');
  });
});

describe('withdrawal, retention and deletion', () => {
  it('deletes a complaint at once before any decision', async () => {
    const c = await submit();
    expect(await wf.withdraw(citizen, c.id)).toEqual({ deleted: true, id: c.id });
    expect(store.data.get('complaints').size).toBe(0);
    expect(store.data.get('receipts').size).toBe(0);
    await expectCode(wf.getComplaint(officer, c.id), 'not_found');
  });

  it('erases the text and unlinks the owner after a decision, then deletes on schedule', async () => {
    const c = await routed();
    expect(await wf.withdraw(citizen, c.id)).toEqual({ deleted: false, id: c.id, erased: true });
    expect((await wf.listMine(citizen)).items).toEqual([]);
    const v = await staffView(supervisor, c.id);
    expect(v).toMatchObject({ status: 'withdrawn', ownerRemoved: true, description: { text: null, erased: true } });
    expect(stored()).not.toContain('pothole and broken road');
    advance(31 * DAY);
    const run = await wf.runRetention(supervisor);
    expect(run).toMatchObject({ erased: 0, deleted: 1 });
    expect(store.data.get('complaints').size).toBe(0);
  });

  it('erases text 90 days and deletes 365 days after a complaint is final, and expires notifications', async () => {
    const c = await routed();
    await wf.departmentAction(department, c.id, { action: 'RESOLVE', reasonCode: 'SATISFACTORILY_RESOLVED', note: 'Pothole filled' });
    await wf.confirmResolution(citizen, c.id);
    await wf.closeComplaint(officer, c.id, { reason: 'Citizen confirmed the repair' });
    const closed = (await wf.listMine(citizen)).items[0];
    expect(Date.parse(closed.retention.eraseAt) - START).toBe(90 * DAY);
    expect(Date.parse(closed.retention.deleteAt) - START).toBe(365 * DAY);

    await expectCode(wf.runRetention(officer), 'forbidden');
    advance(89 * DAY);
    expect(await wf.runRetention(supervisor)).toMatchObject({ erased: 0, deleted: 0, notificationsDeleted: 0 });
    advance(2 * DAY);
    expect(await wf.runRetention(supervisor)).toMatchObject({ erased: 1, deleted: 0 });
    const erased = (await wf.listMine(citizen)).items[0];
    expect(erased.description).toMatchObject({ text: null, erased: true });
    expect(erased.timeline.at(-1).event).toBe('text_erased');
    expect(store.data.get('notifications').size).toBe(0);
    advance(275 * DAY);
    expect(await wf.runRetention(supervisor)).toMatchObject({ deleted: 1 });
    expect(store.data.get('complaints').size).toBe(0);
  });
});

describe('notifications, dashboard and audit', () => {
  it('keeps notifications per recipient in the chosen language and marks them read', async () => {
    const c = await submit({ notifyLanguage: 'ta' });
    const mine = await wf.listNotifications(citizen);
    expect(mine.unread).toBe(1);
    expect(mine.items[0]).toMatchObject({ complaintId: c.id, messageKey: 'submitted', language: 'ta', read: false, forRole: null });
    await expectCode(wf.markNotificationRead(citizenB, mine.items[0].id), 'not_found');
    await wf.markNotificationRead(citizen, mine.items[0].id);
    expect((await wf.listNotifications(citizen)).unread).toBe(0);
    const staff = await wf.listNotifications(officer);
    expect(staff.items[0]).toMatchObject({ messageKey: 'staff_new', forRole: 'triage_officer', language: null });
  });

  it('summarises queues and suggestion quality without claiming accuracy', async () => {
    await routed();
    const other = await submit({ description: GARBAGE });
    await wf.reviewComplaint(officer, other.id, { decision: 'correct', category: 'drainage_flooding', department: 'dept.drainage', wardId: 'N-01', note: 'It is the drain, not garbage' });
    await submit({ description: 'There is a fire near the transformer at the market' });
    const s = await wf.summary(supervisor);
    expect(s.counts.review).toEqual({ count: 1, more: false });
    expect(s.counts.department.count).toBe(2);
    expect(s.urgentWaiting).toBe(1);
    expect(s.quality.reviewed).toBe(2);
    expect(s.quality.feedback).toMatchObject({ total: 2, overridden: 1, overrideRate: 0.5 });
    expect(s.quality.drift.status).toBe('insufficient_data');
    expect(s.quality.note).toMatch(/synthetic demo data says nothing about real-language accuracy/i);
    expect((await wf.summary(officer)).quality).toBeNull();
    expect((await wf.summary(auditor, { jurisdiction: 'demo-north' })).quality.reviewed).toBe(2);
    expect(await wf.summary(citizen)).not.toHaveProperty('counts');
  });

  it('writes a hash-chained audit log without personal data and detects tampering', async () => {
    const c = await submit({ description: `My name is Ravi Kumar. ${ROAD}` });
    await wf.reviewComplaint(officer, c.id, { decision: 'approve', note: 'Matches the road category' });
    await expectCode(wf.auditLog(officer), 'forbidden');
    const log = await wf.auditLog(auditor, { jurisdiction: 'demo-north' });
    expect(log.entries.map((e) => e.type)).toEqual(['complaint.submitted', 'review.approved']);
    expect(log.verification).toEqual({ ok: true, brokenAt: null, checked: 2 });
    expect(JSON.stringify(log)).not.toMatch(/Ravi|pothole|Matches the road/);
    const first = [...store.data.get('auditEntries').values()].find((e) => e.seq === 1);
    first.detail = { ...first.detail, urgency: 'high' };
    expect((await wf.auditLog(auditor, { jurisdiction: 'demo-north' })).verification).toMatchObject({ ok: false, brokenAt: 1 });
  });
});

describe('storage behaviour', () => {
  it('retries a step when another writer changed the complaint in between', async () => {
    const c = await submit();
    const commit = store.commit.bind(store);
    let failures = 1;
    store.commit = async (ops) => {
      if (failures > 0 && ops.some((op) => op.collection === 'complaints' && op.op === 'replace')) {
        failures -= 1;
        const err = new Error('changed');
        err.code = 'version_conflict';
        throw err;
      }
      return commit(ops);
    };
    const done = await wf.reviewComplaint(officer, c.id, { decision: 'approve', note: 'Matches the road category' });
    expect(done.complaint.status).toBe('routed');
    expect(failures).toBe(0);
  });

  it('reports storage failures with a stable code', async () => {
    store.commit = async () => {
      const err = new Error('down');
      err.code = 'storage_unavailable';
      throw err;
    };
    const err = await expectCode(wf.submitComplaint(citizen, form()), 'storage_unavailable');
    expect(statusForErrorCode(err.code)).toBe(503);
  });
});

describe('roles and policy', () => {
  it('gives each staff role only its permissions', () => {
    expect(can('citizen', 'list')).toBe(false);
    expect(can('department_officer', 'review')).toBe(false);
    expect(can('auditor', 'audit')).toBe(true);
    expect(can('auditor', 'review')).toBe(false);
    expect(can('triage_officer', 'appeals')).toBe(false);
    expect(can('supervisor', 'retention')).toBe(true);
  });

  it('exposes the placeholder time limits in the config the form uses', () => {
    const config = wf.config();
    expect(config.policy).toMatchObject({ appealWindowDays: WORKFLOW_POLICY.appealWindowDays, retention: WORKFLOW_POLICY.retention });
    expect(config.classifier).toMatchObject({ mode: 'keyword_rules', calibrated: false });
    expect(config.areas.every((a) => a.synthetic)).toBe(true);
    expect(config.areas[0].wardDepartments['N-03']).not.toContain('dept.drainage');
    expect(config.areas[0].wardDepartments['N-03']).toContain('dept.general');
  });
});
