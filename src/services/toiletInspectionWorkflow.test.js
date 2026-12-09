import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SCORING, ROLE_PERMISSIONS, computeScore, findForbiddenContent, verifyAuditChain,
} from './toiletInspectionService.js';
import {
  CHECKLIST_SCHEMA_VERSION, DEMO_FACILITIES, applyReview, applyTicketUpdate, buildInspectionRecord, can,
  chainAuditEntry, checkNote, checklistConfig, createToiletInspectionWorkflow, findPersonalData, inJurisdiction, letterId,
  planTickets, pseudonymousActorRef, resolveInspectionJurisdiction, resolveInspectionRole, summarizeFacility,
  validateChecklistSubmission, verifyAuditWindow, workflowMessages,
} from './toiletInspectionWorkflow.js';
import { createMemoryInspectionStore } from './toiletInspectionMemoryStore.js';

// All fixtures are SYNTHETIC: invented facilities, staff references and conditions.
const NOW_MS = Date.parse('2026-12-09T12:00:00Z');
const clock = () => { let n = 0; return { now: () => new Date(NOW_MS + n * 1000).toISOString(), nowMs: () => NOW_MS + (n++) * 1000 }; };
const GOOD = { water_availability: 'available', fixtures: 'intact', cleanliness: 'clean', accessibility: 'accessible', lighting: 'good' };
const BAD = { water_availability: 'none', fixtures: 'broken', cleanliness: 'dirty', accessibility: 'partial', lighting: 'dim' };
const body = (id = 'insp-one', over = {}) => ({ inspectionId: id, facilityId: 'TF-DEMO-A1', startedAt: '2026-12-09T11:00:00Z', states: { ...GOOD }, ...over });
const insp = { ref: 'stf-inspector', role: 'inspector', jurisdiction: 'demo-ward-a' };
const insp2 = { ref: 'stf-inspector-two', role: 'inspector', jurisdiction: 'demo-ward-a' };
const sup = { ref: 'stf-supervisor', role: 'supervisor', jurisdiction: 'demo-ward-a' };
const supB = { ref: 'stf-supervisor-b', role: 'supervisor', jurisdiction: 'demo-ward-b' };
const mnt = { ref: 'stf-maintenance', role: 'maintenance', jurisdiction: 'DEMO-WARD-A' };
const mntB = { ref: 'stf-maintenance-b', role: 'maintenance', jurisdiction: 'demo-ward-b' };
const aud = { ref: 'stf-auditor', role: 'auditor', jurisdiction: '*' };
const build = () => {
  const store = createMemoryInspectionStore();
  const c = clock();
  return { store, wf: createToiletInspectionWorkflow({ store, ...c }) };
};
const v = (b, over = {}) => validateChecklistSubmission(b, { nowMs: NOW_MS, ...over });

describe('checklist config and roles', () => {
  it('derives the checklist from the existing scoring config, with labels and ticket flags', () => {
    const cfg = checklistConfig();
    expect(cfg.schemaVersion).toBe(CHECKLIST_SCHEMA_VERSION);
    expect(cfg.items.map((i) => i.itemId)).toEqual(Object.keys(DEFAULT_SCORING.items));
    const water = cfg.items.find((i) => i.itemId === 'water_availability');
    expect(water.label).toBe('Water availability');
    expect(water.states.find((s) => s.state === 'none')).toMatchObject({ critical: true, createsTicket: true, label: 'No water' });
    expect(water.states.find((s) => s.state === 'available').createsTicket).toBe(false);
    expect(cfg.items.find((i) => i.itemId === 'fixtures').label).toBe('Broken fixtures');
  });

  it('resolves roles and jurisdiction from server metadata only, and never trusts unknown roles', () => {
    expect(resolveInspectionRole({ toiletInspectionRole: ' Maintenance ' }, 'citizen')).toBe('maintenance');
    expect(resolveInspectionRole({ toiletInspectionRole: 'superuser' }, 'citizen')).toBeNull();
    expect(resolveInspectionRole({}, 'admin')).toBe('supervisor');
    expect(resolveInspectionRole(undefined, 'citizen')).toBeNull();
    expect(resolveInspectionJurisdiction({ jurisdiction: 'demo-ward-a' }, 'citizen')).toBe('demo-ward-a');
    expect(resolveInspectionJurisdiction({}, 'admin')).toBe('*');
    expect(resolveInspectionJurisdiction({}, 'citizen')).toBe('');
    expect(resolveInspectionJurisdiction({ jurisdiction: '<script>' }, 'citizen')).toBe('');
    expect(can(insp, 'submit')).toBe(true);
    expect(can(insp, 'confirm')).toBe(false);
    expect(can({ ...sup, ref: 'bad ref' }, 'confirm')).toBe(false);
    expect(inJurisdiction(mnt, 'demo-ward-a')).toBe(true);
    expect(inJurisdiction(supB, 'demo-ward-a')).toBe(false);
    expect(inJurisdiction({ ...insp, jurisdiction: '' }, 'demo-ward-a')).toBe(false);
    expect(inJurisdiction(aud, 'anything')).toBe(true);
  });

  it('makes pseudonymous, digit-free references that pass the core personal-data scan', () => {
    const ref = pseudonymousActorRef('user_2abcDEF1234567890');
    expect(ref).toMatch(/^stf-[a-p]{24}$/);
    expect(ref).toBe(pseudonymousActorRef('user_2abcDEF1234567890'));
    expect(ref).not.toBe(pseudonymousActorRef('user_other'));
    expect(letterId('tkt-', 'x')).toMatch(/^tkt-[a-p]{20}$/);
    expect(findForbiddenContent({ ref, id: letterId('tkt-', 'seed') })).toEqual([]);
    expect(() => pseudonymousActorRef('')).toThrow();
  });

  it('checks notes for contact details and identity numbers', () => {
    expect(checkNote('Tap at basin 2 leaking').ok).toBe(true);
    expect(checkNote('call 98765 43210').code).toBe('invalid_note');
    expect(checkNote('aadhaar 1234 5678 9012').code).toBe('invalid_note');
    expect(checkNote('PAN ABCDE1234F').code).toBe('invalid_note');
    expect(checkNote('mail a@b.co').code).toBe('invalid_note');
    expect(checkNote('', { required: true }).code).toBe('note_required');
    expect(checkNote(undefined).value).toBe('');
  });
});

describe('checklist submission validation', () => {
  it('accepts a complete checklist without photos', () => {
    const r = v(body());
    expect(r.ok).toBe(true);
    expect(r.facility.id).toBe('TF-DEMO-A1');
    expect(r.value.states).toEqual(GOOD);
  });

  it('requires a valid condition for every item and refuses unknown items', () => {
    const missing = v(body('x', { states: { ...GOOD, lighting: undefined } }));
    expect(missing.ok).toBe(false);
    expect(missing.errors.join(' ')).toMatch(/lighting/);
    expect(v(body('x', { states: { ...GOOD, cleanliness: 'sparkling' } })).errors.join(' ')).toMatch(/cleanliness has an invalid condition/);
    expect(v(body('x', { states: { ...GOOD, odour: 'bad' } })).errors.join(' ')).toMatch(/unknown item odour/);
    expect(v(body('x', { states: null })).ok).toBe(false);
  });

  it('refuses photos, unknown fields, bad ids, unknown facilities and bad times', () => {
    expect(v({ ...body(), photos: [] }).errors).toContain('photos are not accepted: use the checklist only');
    expect(v({ ...body(), extra: 1 }).errors).toContain('unknown field: extra');
    expect(v(body('bad id!')).errors).toContain('inspectionId must be an opaque id');
    expect(v(body('x', { facilityId: 'TF-NOPE' })).errors).toContain('facilityId unknown');
    expect(v(body('x', { startedAt: 'yesterday' })).errors).toContain('startedAt must be UTC ISO-8601');
    expect(v(body('x', { startedAt: '2026-12-09T13:00:00Z' })).errors).toContain('startedAt is in the future');
    expect(v(body('x', { startedAt: '2026-11-01T00:00:00Z' })).errors).toContain('inspection is too old to submit');
    expect(v(body('x', { schemaVersion: 'other' })).errors).toContain('unsupported schemaVersion');
    expect(v(body('x', { deviceClockOffsetSeconds: 1e9 })).errors).toContain('deviceClockOffsetSeconds invalid');
    expect(v([]).ok).toBe(false);
  });

  it('rejects personal data in keys, values or notes', () => {
    expect(v({ ...body(), inspectorName: 'A' }).code).toBe('personal_data_rejected');
    expect(v({ ...body(), note: 'contact 9876543210' }).code).toBe('personal_data_rejected');
    expect(v({ ...body(), note: 'mail someone@example.org' }).code).toBe('personal_data_rejected');
    expect(v({ ...body(), note: 'PAN ABCDE1234F seen' }).code).toBe('invalid_submission');
    expect(v({ ...body(), states: { ...GOOD, selfie: 'x' } }).code).toBe('personal_data_rejected');
    expect(v({ ...body(), photos: [{ imageData: 'x' }] }).code).toBe('personal_data_rejected');
    expect(findPersonalData({ a: [{ contactNumber: 'x' }] })).toEqual(['$.a[0].contactNumber']);
    expect(findPersonalData(body())).toEqual([]);
  });
});

describe('pure review, ticket and summary rules', () => {
  const record = () => buildInspectionRecord(v(body('insp-r', { states: { ...BAD } })).value, {
    facility: DEMO_FACILITIES[0], actor: insp, now: '2026-12-09T11:30:00Z', nowMs: NOW_MS - 1800000,
  });

  it('keeps a provisional score from reported states but creates no tickets on submission', () => {
    const r = record();
    expect(r.status).toBe('submitted');
    expect(r.reported.score).toEqual(computeScore(BAD));
    expect(r.ticketIds).toEqual([]);
  });

  it('plans tickets with the existing rule: at or below the configured level, critical states urgent', () => {
    expect(planTickets(GOOD)).toEqual([]);
    expect(planTickets(BAD)).toEqual([
      { itemId: 'accessibility', state: 'partial', priority: 'normal' },
      { itemId: 'cleanliness', state: 'dirty', priority: 'normal' },
      { itemId: 'fixtures', state: 'broken', priority: 'normal' },
      { itemId: 'lighting', state: 'dim', priority: 'normal' },
      { itemId: 'water_availability', state: 'none', priority: 'urgent' },
    ]);
    const strict = { ...DEFAULT_SCORING, ticketAtOrBelow: 0.2 };
    expect(planTickets(BAD, strict).map((t) => t.itemId)).toEqual(['cleanliness', 'fixtures', 'water_availability']);
  });

  it('confirm records corrections, needs a reason for them, and is not allowed on your own inspection', () => {
    const ctx = { actor: sup, now: '2026-12-09T12:00:00Z', nowMs: NOW_MS };
    expect(applyReview(record(), { decision: 'confirm', finalStates: { ...BAD } }, { ...ctx, actor: insp }).code).toBe('self_review_not_allowed');
    expect(applyReview(record(), { decision: 'confirm', finalStates: { ...BAD, cleanliness: 'acceptable' } }, ctx).code).toBe('note_required');
    expect(applyReview(record(), { decision: 'confirm', finalStates: { ...BAD, lighting: undefined } }, ctx).code).toBe('incomplete_states');
    expect(applyReview(record(), { decision: 'maybe' }, ctx).code).toBe('invalid_review');
    expect(applyReview(record(), { decision: 'confirm', finalStates: BAD, extra: 1 }, ctx).code).toBe('invalid_review');
    const ok = applyReview(record(), { decision: 'confirm', finalStates: { ...BAD, cleanliness: 'acceptable' }, note: 'Cleaned during the visit' }, ctx);
    expect(ok.ok).toBe(true);
    expect(ok.record.review.corrections).toEqual([{ itemId: 'cleanliness', reported: 'dirty', final: 'acceptable' }]);
    expect(ok.record.review.score).toEqual(computeScore({ ...BAD, cleanliness: 'acceptable' }));
    expect(ok.tickets.map((t) => t.itemId)).toEqual(['accessibility', 'fixtures', 'lighting', 'water_availability']);
    expect(ok.tickets.every((t) => t.status === 'open' && t.scoringConfigHash === ok.record.review.score.configHash)).toBe(true);
    expect(applyReview(ok.record, { decision: 'confirm', finalStates: BAD }, ctx).code).toBe('already_reviewed');
  });

  it('reject needs a reason and creates no tickets', () => {
    const ctx = { actor: sup, now: '2026-12-09T12:00:00Z', nowMs: NOW_MS };
    expect(applyReview(record(), { decision: 'reject' }, ctx).code).toBe('note_required');
    const r = applyReview(record(), { decision: 'reject', note: 'Wrong facility selected' }, ctx);
    expect(r.record.status).toBe('rejected');
    expect(r.tickets).toEqual([]);
  });

  it('ticket status follows the core lifecycle: open, in_progress, done (final)', () => {
    const ctx = { actor: mnt, now: '2026-12-09T13:00:00Z', nowMs: NOW_MS + 3600000 };
    const t = applyReview(record(), { decision: 'confirm', finalStates: BAD }, { actor: sup, now: '2026-12-09T12:00:00Z', nowMs: NOW_MS }).tickets[0];
    expect(applyTicketUpdate(t, { status: 'open' }, ctx).code).toBe('invalid_status');
    expect(applyTicketUpdate(t, { status: 'closed' }, ctx).code).toBe('invalid_status');
    const started = applyTicketUpdate(t, { status: 'in_progress', note: 'Plumber assigned' }, ctx);
    expect(started.ticket.history.map((h) => h.status)).toEqual(['open', 'in_progress']);
    expect(applyTicketUpdate(started.ticket, { status: 'in_progress' }, ctx).code).toBe('no_change');
    const done = applyTicketUpdate(started.ticket, { status: 'done' }, ctx);
    expect(done.ticket.status).toBe('done');
    expect(applyTicketUpdate(done.ticket, { status: 'in_progress' }, ctx).code).toBe('bad_state');
    expect(applyTicketUpdate(t, { status: 'done', note: 'call 9876543210' }, ctx).code).toBe('invalid_note');
    expect(applyTicketUpdate(t, { status: 'done', who: 'x' }, ctx).code).toBe('invalid_ticket_update');
  });

  it('summarizes a facility from confirmed inspections only', () => {
    const ctx = { actor: sup, now: '2026-12-09T12:00:00Z', nowMs: NOW_MS };
    const confirmed = applyReview(record(), { decision: 'confirm', finalStates: BAD }, ctx);
    const pending = buildInspectionRecord(v(body('insp-p')).value, { facility: DEMO_FACILITIES[0], actor: insp2, now: '2026-12-09T12:10:00Z', nowMs: NOW_MS + 600000 });
    const s = summarizeFacility(DEMO_FACILITIES[0], [confirmed.record, pending], confirmed.tickets);
    expect(s.latest).toMatchObject({ inspectionId: 'insp-r', grade: 'critical_attention' });
    expect(s.pendingReview).toBe(1);
    expect(s.openTickets).toBe(5);
    expect(s.history).toHaveLength(1);
    expect(summarizeFacility(DEMO_FACILITIES[2], [confirmed.record], []).latest).toBeNull();
  });

  it('chains audit entries the same way as the core audit log', () => {
    let head = null;
    const list = [];
    for (const type of ['a.one', 'a.two', 'a.three']) {
      head = chainAuditEntry(head, { type, actorRef: 'stf-x', actorRole: 'supervisor', subjectId: 'insp-1', data: { n: list.length }, at: '2026-12-09T12:00:00Z' });
      list.push(head);
    }
    expect(verifyAuditChain(list).ok).toBe(true);
    expect(verifyAuditWindow(list.slice(1)).ok).toBe(true);
    const tampered = list.map((e) => ({ ...e }));
    tampered[1].data = { n: 99 };
    expect(verifyAuditWindow(tampered.slice(1)).ok).toBe(false);
    expect(() => chainAuditEntry(null, { type: 'x', actorRef: 'stf-x', data: { phone: '1' }, at: 'now' })).toThrow();
    expect(() => chainAuditEntry(null, { type: 'Bad Type', actorRef: 'stf-x', at: 'now' })).toThrow();
    expect(chainAuditEntry(null, { type: 'x.y', actorRef: 'stf-x', subjectId: 'bad id!', at: 'now' }).subjectId).toBeNull();
  });

  it('message catalog keeps the core messages and falls back to English', () => {
    expect(workflowMessages.t('en', 'ticket.after_confirmation')).toMatch(/only after staff confirm/);
    expect(workflowMessages.t('hi', 'error.forbidden')).toBe('Your role cannot do this.');
    expect(workflowMessages.t('en', 'notify.ticket_updated', { subjectId: 'tkt-a', facilityId: 'F', status: 'done' })).toBe('Ticket tkt-a at F is now done.');
  });
});

describe('workflow over the memory store', () => {
  it('submit is idempotent per inspection id and content, and flags conflicts', async () => {
    const { wf, store } = build();
    const first = await wf.submit(insp, body());
    expect(first).toMatchObject({ ok: true, duplicate: false });
    expect(first.inspection.status).toBe('submitted');
    expect((await wf.submit(insp, { ...body(), deviceClockOffsetSeconds: 30 })).duplicate).toBe(true);
    expect((await wf.submit(insp, body('insp-one', { states: { ...GOOD, lighting: 'dim' } }))).code).toBe('conflict');
    expect((await wf.submit(insp2, body())).code).toBe('conflict');
    expect(await store.listTickets()).toEqual([]);
    const types = (await store.listAudit()).map((e) => e.type);
    expect(types).toEqual(['inspection.submitted', 'inspection.conflict', 'inspection.conflict']);
  });

  it('enforces roles and jurisdiction, and audits denials without payloads', async () => {
    const { wf, store } = build();
    expect((await wf.submit(mnt, body())).code).toBe('forbidden');
    expect((await wf.submit({ ...insp, jurisdiction: 'demo-ward-b' }, body())).code).toBe('wrong_jurisdiction');
    expect((await wf.submit(insp, { ...body(), visitorPhone: '1' })).code).toBe('personal_data_rejected');
    await wf.submit(insp, body());
    expect((await wf.review(insp2, 'insp-one', { decision: 'confirm', finalStates: GOOD })).code).toBe('forbidden');
    expect((await wf.review(supB, 'insp-one', { decision: 'confirm', finalStates: GOOD })).code).toBe('wrong_jurisdiction');
    expect((await wf.getInspection(insp2, 'insp-one')).code).toBe('forbidden');
    expect((await wf.getInspection(supB, 'insp-one')).code).toBe('wrong_jurisdiction');
    expect((await wf.listInspections(mnt)).code).toBe('forbidden');
    expect((await wf.listTickets(insp)).code).toBe('forbidden');
    expect((await wf.updateTicket(sup, 'tkt-x', { status: 'done' })).code).toBe('forbidden');
    expect((await wf.auditLog(sup)).code).toBe('forbidden');
    expect((await wf.facilityHistory(insp, 'TF-DEMO-A1')).code).toBe('forbidden');
    expect((await wf.facilityHistory(supB, 'TF-DEMO-A1')).code).toBe('wrong_jurisdiction');
    const audit = await store.listAudit();
    const denied = audit.filter((e) => e.type === 'access.denied');
    expect(denied.length).toBeGreaterThanOrEqual(10);
    expect(JSON.stringify(audit)).not.toMatch(/visitorPhone/);
    expect(audit.find((e) => e.type === 'inspection.rejected').data).toEqual({ code: 'personal_data_rejected', errorCount: 1 });
  });

  it('inspectors see only their own inspections; supervisors see their jurisdiction', async () => {
    const { wf } = build();
    await wf.submit(insp, body('insp-a'));
    await wf.submit(insp2, body('insp-b', { facilityId: 'TF-DEMO-A2' }));
    await wf.submit(supB, body('insp-c', { facilityId: 'TF-DEMO-B1' }));
    expect((await wf.listInspections(insp)).items.map((i) => i.inspectionId)).toEqual(['insp-a']);
    expect((await wf.listInspections(sup)).items.map((i) => i.inspectionId).sort()).toEqual(['insp-a', 'insp-b']);
    expect((await wf.listInspections(aud)).items).toHaveLength(3);
    expect((await wf.listInspections(sup, { facilityId: 'TF-DEMO-A2' })).items).toHaveLength(1);
    expect((await wf.listInspections(sup, { status: 'nope' })).code).toBe('invalid_query');
    expect((await wf.listInspections(sup, { limit: '500' })).code).toBe('invalid_query');
    expect((await wf.listFacilities(insp)).facilities.map((f) => f.id)).toEqual(['TF-DEMO-A1', 'TF-DEMO-A2']);
    expect((await wf.listFacilities(insp)).facilities[0].summary).toBeUndefined();
  });

  it('runs the full flow: submit, review with correction, tickets, maintenance status, notifications, history', async () => {
    const { wf, store } = build();
    await wf.submit(insp, body('insp-flow', { states: { ...BAD } }));
    expect(await store.listTickets()).toEqual([]);
    const supNotes = await wf.listNotifications(sup);
    expect(supNotes.items.map((n) => n.type)).toEqual(['inspection_submitted']);
    expect((await wf.listNotifications(supB)).items).toEqual([]);

    expect((await wf.review(sup, 'insp-flow', { decision: 'confirm', finalStates: { ...BAD, water_availability: 'intermittent' } })).code).toBe('note_required');
    const reviewed = await wf.review(sup, 'insp-flow', { decision: 'confirm', finalStates: { ...BAD, water_availability: 'intermittent' }, note: 'Supply restored during visit' });
    expect(reviewed.ok).toBe(true);
    expect(reviewed.tickets.map((t) => [t.itemId, t.priority])).toEqual([
      ['accessibility', 'normal'], ['cleanliness', 'normal'], ['fixtures', 'normal'], ['lighting', 'normal'], ['water_availability', 'normal'],
    ]);
    expect((await wf.review(sup, 'insp-flow', { decision: 'confirm', finalStates: BAD })).code).toBe('already_reviewed');

    const inspectorNotes = (await wf.listNotifications(insp)).items;
    expect(inspectorNotes.map((n) => n.type)).toEqual(['inspection_confirmed']);
    expect(inspectorNotes[0].params).toEqual({ corrections: 1, tickets: 5 });
    expect((await wf.listNotifications(mnt)).items.filter((n) => n.type === 'ticket_created')).toHaveLength(5);
    expect((await wf.listNotifications(mntB)).items).toEqual([]);

    const tickets = (await wf.listTickets(mnt)).items;
    expect(tickets).toHaveLength(5);
    expect((await wf.listTickets(mntB)).items).toEqual([]);
    expect((await wf.updateTicket(mntB, tickets[0].ticketId, { status: 'done' })).code).toBe('wrong_jurisdiction');
    const moved = await wf.updateTicket(mnt, tickets[0].ticketId, { status: 'in_progress', note: 'Crew scheduled' });
    expect(moved.ticket.status).toBe('in_progress');
    expect((await wf.updateTicket(mnt, tickets[0].ticketId, { status: 'done' })).ticket.status).toBe('done');
    expect((await wf.updateTicket(mnt, tickets[0].ticketId, { status: 'in_progress' })).code).toBe('bad_state');
    expect((await wf.updateTicket(mnt, 'tkt-missing', { status: 'done' })).code).toBe('not_found');
    expect((await wf.listTickets(sup, { status: 'done' })).items).toHaveLength(1);
    expect((await wf.listNotifications(sup)).items.filter((n) => n.type === 'ticket_updated').map((n) => n.params.status)).toEqual(['done', 'in_progress']);

    const detail = await wf.getInspection(insp, 'insp-flow');
    expect(detail.inspection.review.corrections).toHaveLength(1);
    expect(detail.tickets).toHaveLength(5);

    const history = await wf.facilityHistory(sup, 'TF-DEMO-A1');
    expect(history.summary.latest.score).toBe(computeScore({ ...BAD, water_availability: 'intermittent' }).score);
    expect(history.summary.openTickets).toBe(4);
    const facilities = await wf.listFacilities(sup);
    expect(facilities.facilities.find((f) => f.id === 'TF-DEMO-A1').summary.history).toHaveLength(1);

    const audit = await wf.auditLog(aud);
    expect(audit.verify.ok).toBe(true);
    expect(verifyAuditChain(audit.entries).ok).toBe(true);
    const text = JSON.stringify(audit.entries);
    expect(text).not.toMatch(/Supply restored|Crew scheduled/);
    expect(findForbiddenContent(audit.entries)).toEqual([]);
  });

  it('a clean inspection creates no tickets and a rejection notifies the inspector', async () => {
    const { wf, store } = build();
    await wf.submit(insp, body('insp-clean'));
    expect((await wf.review(sup, 'insp-clean', { decision: 'confirm', finalStates: GOOD })).tickets).toEqual([]);
    await wf.submit(insp, body('insp-wrong', { facilityId: 'TF-DEMO-A2' }));
    expect((await wf.review(sup, 'insp-wrong', { decision: 'reject', note: 'Duplicate of an earlier visit' })).inspection.status).toBe('rejected');
    expect(await store.listTickets()).toEqual([]);
    expect((await wf.listNotifications(insp)).items.map((n) => n.type).sort()).toEqual(['inspection_confirmed', 'inspection_rejected']);
  });

  it('a supervisor cannot confirm their own inspection (four eyes)', async () => {
    const { wf } = build();
    await wf.submit(sup, body('insp-own'));
    expect((await wf.review(sup, 'insp-own', { decision: 'confirm', finalStates: GOOD })).code).toBe('self_review_not_allowed');
  });

  it('rolls back every write when a transaction fails', async () => {
    const { store } = build();
    await expect(store.runInTransaction(async (tx) => {
      tx.putInspection({ inspectionId: 'x', submittedAtMs: 1 });
      tx.appendAudit({ type: 'x.y', actorRef: 'stf-x', data: { email: 'a@b.co' }, at: 'now' });
    })).rejects.toThrow(/audit data rejected/);
    expect(await store.getInspection('x')).toBeNull();
    expect(await store.listAudit()).toEqual([]);
  });

  it('only staff roles get an identity answer', async () => {
    const { wf } = build();
    expect((await wf.whoami(insp)).actor.permissions).toEqual(ROLE_PERMISSIONS.inspector);
    expect((await wf.whoami(insp)).storage).toBe('memory');
    expect((await wf.whoami({ ref: 'stf-x', role: 'citizen', jurisdiction: '*' })).code).toBe('staff_role_required');
  });
});
