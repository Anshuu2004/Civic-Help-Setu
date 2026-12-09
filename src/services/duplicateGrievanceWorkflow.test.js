import { describe, it, expect, beforeEach } from 'vitest';
import { createDuplicateCaseStore, DuplicateGrievanceError, verifyAuditLog } from './semanticDuplicateGrievanceService.js';
import {
  DEV_REF_SALT,
  can,
  chainAuditEntry,
  createDuplicateGrievanceWorkflow,
  findPersonalData,
  normalizeTrackingCode,
  pairIdFor,
  pseudonymousRef,
  resolveGrievanceJurisdiction,
  resolveGrievanceRole,
  resolveRefSalt,
  trackingCodeFor,
  validateIntake,
  verifyWorkflowAudit,
} from './duplicateGrievanceWorkflow.js';
import { createMemoryDuplicateGrievanceStore } from './duplicateGrievanceMemoryStore.js';
import { DEMO_GRIEVANCE_ASSETS, DEMO_GRIEVANCE_WARDS } from '../data/duplicateGrievanceWards.js';
import { createGrievanceTranslator, notificationText } from '../data/duplicateGrievanceStrings.js';

// All complaints, people and wards below are SYNTHETIC.
const SALT = 'synthetic-test-salt-0123456789';
const T0 = Date.parse('2026-12-09T10:00:00Z');
const DAY = 86400000;
const ref = (id) => pseudonymousRef(id, SALT);
const A = {
  citizenA: { ref: ref('user_citizen_a'), role: 'citizen', jurisdiction: [] },
  citizenB: { ref: ref('user_citizen_b'), role: 'citizen', jurisdiction: [] },
  intake: { ref: ref('user_intake'), role: 'intake', jurisdiction: ['demo-ward-01', 'demo-ward-02'] },
  reviewer1: { ref: ref('user_reviewer_1'), role: 'reviewer', jurisdiction: ['demo-ward-01'] },
  reviewer2: { ref: ref('user_reviewer_2'), role: 'reviewer', jurisdiction: '*' },
  reviewerWard3: { ref: ref('user_reviewer_3'), role: 'reviewer', jurisdiction: ['demo-ward-03'] },
  supervisor: { ref: ref('user_supervisor'), role: 'supervisor', jurisdiction: '*' },
  auditor: { ref: ref('user_auditor'), role: 'auditor', jurisdiction: '*' },
};
const LIGHT_WEB = {
  clientRequestId: 'req-light-web-01', channel: 'web', ward: 'demo-ward-01', assetId: 'SL-DEMO-0101', category: 'streetlight', language: 'en',
  text: 'The streetlight at the market gate has not worked for three nights and the road is very dark.',
};
const LIGHT_CALL = {
  clientRequestId: 'req-light-call-01', channel: 'call_centre', ward: 'demo-ward-01', assetId: 'SL-DEMO-0101', category: 'streetlight', language: 'en',
  text: 'Caller says the streetlight at the market gate has not worked for three nights, road is dark.',
};
const TAP_MOBILE = {
  clientRequestId: 'req-tap-mobile-01', channel: 'mobile', ward: 'demo-ward-02', category: 'water_supply', language: 'en',
  text: 'The public tap at the ghat is leaking all day and a lot of water is wasted.',
};
const TAP_MAIL = {
  clientRequestId: 'req-tap-mail-0001', channel: 'email_import', ward: 'demo-ward-02', assetId: 'WS-DEMO-0202', category: 'water_supply', language: 'en',
  text: 'E-mail reports that the public tap at the ghat is leaking all day and water is wasted.',
};

let clock;
let store;
let wf;
const make = (over = {}) => createDuplicateGrievanceWorkflow({ store, salt: SALT, nowMs: () => clock, ...over });

async function linkedPair() {
  const web = await wf.fileComplaint(A.citizenA, LIGHT_WEB);
  clock += 3600000;
  const call = await wf.fileComplaint(A.intake, { ...LIGHT_CALL, receivedAt: new Date(clock - 1800000).toISOString() });
  return { web, call, pairId: call.detection.candidates[0].pairId };
}

beforeEach(() => {
  clock = T0;
  store = createMemoryDuplicateGrievanceStore();
  wf = make();
});

describe('core service: loading saved cases (additive options.cases)', () => {
  it('continues the review rules on a case saved from an earlier store', () => {
    const first = createDuplicateCaseStore({ now: () => 1 });
    const detection = { incomingId: 'c-2', requiresHumanConfirmation: true, modelVersion: 'm', ruleVersion: 'r' };
    const saved = first.propose({ id: 'sys', role: 'system' }, detection, { complaintId: 'c-1', score: 0.9, band: 'suggest', components: {} });
    first.confirm({ id: 'rev-1', role: 'reviewer' }, saved.caseId, 'same pole, same night');
    const persisted = { ...first.get(saved.caseId), ward: 'w1', extraField: 'ignored' };

    const second = createDuplicateCaseStore({ cases: [persisted], now: () => 2 });
    expect(second.get(saved.caseId)).toEqual(first.get(saved.caseId));
    expect(() => second.resolveAppeal({ id: 'rev-2', role: 'reviewer' }, saved.caseId, 'upheld', 'reason text')).toThrow(/no open appeal/);
    second.appeal({ id: 'cit', role: 'citizen', complaintId: 'c-1' }, saved.caseId, 'not the same pole');
    expect(() => second.resolveAppeal({ id: 'rev-1', role: 'reviewer' }, saved.caseId, 'reversed', 'reason text')).toThrow(DuplicateGrievanceError);
    expect(second.resolveAppeal({ id: 'rev-2', role: 'reviewer' }, saved.caseId, 'reversed', 'different pole').status).toBe('undone');
  });

  it('refuses records that are not cases and keeps the old default', () => {
    expect(createDuplicateCaseStore().snapshot().cases).toEqual([]);
    for (const bad of [null, {}, { caseId: 'dup-a--b', complaintId: 'a', matchedId: 'b', status: 'merged', score: 1, history: [] },
      { caseId: 'dup-b--a', complaintId: 'a', matchedId: 'b', status: 'pending', score: 1, history: [] },
      { caseId: 'dup-a--b', complaintId: 'a', matchedId: 'b', status: 'pending', score: 2, history: [] }]) {
      expect(() => createDuplicateCaseStore({ cases: [bad] })).toThrow(/saved case is not valid/);
    }
  });
});

describe('ids, salts, roles and personal data', () => {
  it('fails closed without a proper salt in production and preview', () => {
    expect(resolveRefSalt({ NODE_ENV: 'production' })).toBeNull();
    expect(resolveRefSalt({ VERCEL_ENV: 'preview' })).toBeNull();
    expect(resolveRefSalt({ NODE_ENV: 'production', GRIEVANCE_REF_SALT: 'short' })).toBeNull();
    expect(resolveRefSalt({ GRIEVANCE_REF_SALT: 'short' })).toBeNull();
    expect(resolveRefSalt({ NODE_ENV: 'production', GRIEVANCE_REF_SALT: SALT })).toBe(SALT);
    expect(resolveRefSalt({ NODE_ENV: 'development' })).toBe(DEV_REF_SALT);
    expect(() => pseudonymousRef('user_1', 'short')).toThrow();
    expect(() => createDuplicateGrievanceWorkflow({ store: createMemoryDuplicateGrievanceStore(), salt: null })).toThrow();
  });

  it('derives references and tracking codes that do not contain the account id', () => {
    const r = ref('user_citizen_a');
    expect(r).toMatch(/^usr-[a-p]{24}$/);
    expect(r).toBe(ref('user_citizen_a'));
    expect(pseudonymousRef('user_citizen_a', `${SALT}-other`)).not.toBe(r);
    const code = trackingCodeFor('grv-abcdefghijklmnopabcd', SALT);
    expect(code).toMatch(/^DG(-[A-P]{5}){4}$/);
    expect(normalizeTrackingCode(` ${code.toLowerCase()} `)).toBe(code);
    expect(normalizeTrackingCode('DG-1234')).toBeNull();
  });

  it('reads roles and wards from server metadata only', () => {
    expect(resolveGrievanceRole({ grievanceRole: 'Reviewer' }, 'citizen')).toBe('reviewer');
    expect(resolveGrievanceRole({ grievanceRole: 'root' }, 'citizen')).toBe('citizen');
    expect(resolveGrievanceRole({}, 'admin')).toBe('supervisor');
    expect(resolveGrievanceJurisdiction({ grievanceWards: 'demo-ward-01, demo-ward-02,bad ward!' }, 'reviewer', 'citizen')).toEqual(['demo-ward-01', 'demo-ward-02']);
    expect(resolveGrievanceJurisdiction({ jurisdiction: '*' }, 'reviewer', 'citizen')).toBe('*');
    expect(resolveGrievanceJurisdiction({}, 'reviewer', 'citizen')).toEqual([]);
    expect(resolveGrievanceJurisdiction({}, 'supervisor', 'admin')).toBe('*');
    expect(resolveGrievanceJurisdiction({ grievanceWards: '*' }, 'citizen', 'citizen')).toEqual([]);
    expect(can(A.intake, 'decide')).toBe(false);
    expect(can(A.citizenA, 'appeal')).toBe(true);
  });

  it('finds contact details and ids but lets dates and times through', () => {
    expect(findPersonalData({ text: 'Light off since 2026-12-07 at 21:30, pole near shop 12' })).toEqual([]);
    expect(findPersonalData({ text: 'call me on 98765 43210' })).toEqual(['$.text']);
    expect(findPersonalData({ text: 'write to someone@example.org' })).toEqual(['$.text']);
    expect(findPersonalData({ text: 'aadhaar 1234 5678 9012' })).toEqual(['$.text']);
    expect(findPersonalData({ text: 'PAN ABCDE1234F' })).toEqual(['$.text']);
    expect(findPersonalData({ callerName: 'x', nested: { mobile: '1' } })).toEqual(['$.callerName', '$.nested.mobile']);
  });

  it('allows citizen channels to citizens and staff channels to staff only', () => {
    const ctx = { wards: DEMO_GRIEVANCE_WARDS, assets: DEMO_GRIEVANCE_ASSETS, nowMs: T0 };
    expect(validateIntake(LIGHT_WEB, { ...ctx, role: 'citizen' }).ok).toBe(true);
    expect(validateIntake({ ...LIGHT_WEB, channel: 'mobile' }, { ...ctx, role: 'citizen' }).ok).toBe(true);
    expect(validateIntake({ ...LIGHT_WEB, channel: 'call_centre' }, { ...ctx, role: 'citizen' }).errors).toContain('channel');
    expect(validateIntake(LIGHT_WEB, { ...ctx, role: 'intake' }).errors).toContain('channel');
    expect(validateIntake({ ...LIGHT_WEB, receivedAt: '2026-12-08T10:00:00Z' }, { ...ctx, role: 'citizen' }).errors).toContain('receivedAt');
    expect(validateIntake({ ...LIGHT_CALL, receivedAt: '2026-10-01T10:00:00Z' }, { ...ctx, role: 'intake' }).errors).toContain('receivedAt');
    expect(validateIntake({ ...LIGHT_CALL, receivedAt: '2026-12-10T10:00:00Z' }, { ...ctx, role: 'intake' }).errors).toContain('receivedAt');
    const back = validateIntake({ ...LIGHT_CALL, receivedAt: '2026-12-08T10:00:00Z' }, { ...ctx, role: 'intake' });
    expect(back.value.createdAtMs).toBe(Date.parse('2026-12-08T10:00:00Z'));
    expect(validateIntake({ ...LIGHT_WEB, assetId: 'RD-DEMO-0201' }, { ...ctx, role: 'citizen' }).errors).toContain('assetId');
    expect(validateIntake({ ...LIGHT_WEB, photo: 'x', text: 'short' }, { ...ctx, role: 'citizen' }).errors).toEqual(expect.arrayContaining(['unknown:photo', 'text']));
  });
});

describe('intake and candidate retrieval', () => {
  it('files a web complaint and a call-centre complaint and proposes the pair for review', async () => {
    const { web, call, pairId } = await linkedPair();
    expect(web).toMatchObject({ ok: true, duplicate: false, detectionStatus: 'ok' });
    expect(web.complaint).toMatchObject({ channel: 'web', links: [], text: LIGHT_WEB.text });
    expect(web.trackingCode).toMatch(/^DG-/);
    expect(call.complaint).toMatchObject({ channel: 'call_centre', enteredBy: 'staff', inAccount: false });
    expect(call.detection.retrieval).toMatchObject({ strategy: 'ward+asset+time', queries: 2, fetched: 1, truncated: false });
    expect(call.detection.candidates).toHaveLength(1);
    expect(pairId).toBe(pairIdFor(web.complaint.complaintId, call.complaint.complaintId));

    const queue = await wf.reviewQueue(A.reviewer1, { lang: 'en' });
    expect(queue.items).toHaveLength(1);
    const pair = queue.items[0];
    expect(pair).toMatchObject({ status: 'pending', band: 'suggest', channels: expect.arrayContaining(['web', 'call_centre']), crossLanguage: false });
    expect(pair.explanation.map((e) => e.code)).toEqual(['similar_text', 'same_asset', 'close_in_time', 'same_ward', 'needs_human']);
    expect(pair.constraints).toMatchObject({ ward: 'demo-ward-01', wardRule: 'same_ward_required', assetRule: 'same_asset', timeWindowHours: 168, hoursApart: 0.5 });
    expect(pair.complaints.map((c) => c.channel).sort()).toEqual(['call_centre', 'web']);
    expect(JSON.stringify(queue)).not.toContain(A.citizenA.ref);
    expect(queue.constraints.embedder).toMatch(/does not match across languages/);
  });

  it('handles mobile and e-mail import complaints, with and without an asset', async () => {
    const mobile = await wf.fileComplaint(A.citizenB, TAP_MOBILE);
    const mail = await wf.fileComplaint(A.intake, TAP_MAIL);
    expect(mobile.complaint.channel).toBe('mobile');
    expect(mail.detection.retrieval.strategy).toBe('ward+asset+time');
    expect(mail.detection.candidates).toHaveLength(1);
    const pair = (await wf.reviewQueue(A.reviewer2, {})).items[0];
    expect(pair.explanation.map((e) => e.code)).toContain('asset_unknown');
    expect(pair.constraints.assetRule).toBe('asset_unknown');
  });

  it('is idempotent per request id and refuses a different payload under the same id', async () => {
    const first = await wf.fileComplaint(A.citizenA, LIGHT_WEB);
    const again = await wf.fileComplaint(A.citizenA, LIGHT_WEB);
    expect(again).toMatchObject({ ok: true, duplicate: true, trackingCode: first.trackingCode });
    expect(await wf.fileComplaint(A.citizenA, { ...LIGHT_WEB, text: `${LIGHT_WEB.text} Still dark.` })).toMatchObject({ ok: false, code: 'conflict' });
    expect((await wf.myComplaints(A.citizenA)).items).toHaveLength(1);
    const other = await wf.fileComplaint(A.citizenB, LIGHT_WEB);
    expect(other.complaint.complaintId).not.toBe(first.complaint.complaintId);
  });

  it('reads only one ward inside the time window, not the whole pool', async () => {
    const filler = (i, ward, atMs) => {
      clock = atMs;
      return wf.fileComplaint(A.citizenB, { ...TAP_MOBILE, clientRequestId: `req-bulk-${String(i).padStart(4, '0')}`, ward, category: 'other', text: `Synthetic filler complaint number ${i} about a broken bench in the park.` });
    };
    for (let i = 0; i < 60; i += 1) await filler(i, 'demo-ward-01', T0 - 20 * DAY + i * 1000); // same ward, outside the window
    for (let i = 60; i < 120; i += 1) await filler(i, i % 2 ? 'demo-ward-02' : 'demo-ward-03', T0 + i * 1000); // inside the window, other wards
    for (let i = 120; i < 122; i += 1) await filler(i, 'demo-ward-01', T0 + i * 1000); // same ward, inside the window
    clock = T0 + 3600000;
    const before = store.stats().candidateRowsExamined;
    const r = await wf.fileComplaint(A.citizenA, LIGHT_WEB);
    expect(r.ok).toBe(true);
    expect(store.stats().complaints).toBe(123);
    // Two indexed reads (same asset, and no asset), each walking only ward 1 inside the window:
    // the two fillers there and the new complaint itself. The other 120 complaints are never read.
    expect(store.stats().candidateRowsExamined - before).toBe(6);
    const mine = await wf.myComplaints(A.citizenA);
    expect(mine.items[0].complaintId).toBe(r.complaint.complaintId);
    expect((await store.getComplaint(r.complaint.complaintId)).detection).toMatchObject({ strategy: 'ward+asset+time', retrieved: 2, truncated: false });
  });

  it('reports truncation when an indexed query hits its limit', async () => {
    const small = make({ options: { retrievalLimit: 2 } });
    for (let i = 0; i < 3; i += 1) {
      await small.fileComplaint(A.citizenB, { ...LIGHT_WEB, assetId: undefined, clientRequestId: `req-trunc-${i}-abcd`, text: `Road near the market is dark at night, report ${i}.` });
    }
    const r = await small.fileComplaint(A.intake, { ...LIGHT_CALL, assetId: undefined });
    expect(r.detection.retrieval).toMatchObject({ strategy: 'ward+time', fetched: 2, truncated: true });
    expect(r.complaint.detection.truncated).toBe(true);
  });

  it('does not match across languages with the lexical embedder (known limit)', async () => {
    await wf.fileComplaint(A.citizenA, LIGHT_WEB);
    const hindi = await wf.fileComplaint(A.citizenB, { ...LIGHT_WEB, clientRequestId: 'req-light-hindi-1', language: 'hi', text: 'बाज़ार गेट के पास की स्ट्रीटलाइट तीन रात से बंद है और सड़क पर बहुत अंधेरा है।' });
    expect(hindi.ok).toBe(true);
    expect((await wf.reviewQueue(A.reviewer2, {})).items).toEqual([]);
  });

  it('rejects personal data, wrong wards for staff and roles that cannot file', async () => {
    expect(await wf.fileComplaint(A.citizenA, { ...LIGHT_WEB, text: 'Dark road, call 9876543210 for details' })).toMatchObject({ ok: false, code: 'personal_data_rejected' });
    expect(await wf.fileComplaint(A.intake, { ...LIGHT_CALL, ward: 'demo-ward-03', assetId: 'SL-DEMO-0302' })).toMatchObject({ ok: false, code: 'wrong_jurisdiction' });
    expect(await wf.fileComplaint(A.reviewer1, LIGHT_CALL)).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await wf.fileComplaint(A.citizenA, { ...LIGHT_WEB, ward: 'nowhere' })).toMatchObject({ ok: false, code: 'invalid_complaint', errors: ['ward'] });
    expect(store.stats().complaints).toBe(0);
  });
});

describe('review decisions, appeals and notifications', () => {
  it('confirms a link without merging and tells both complainants in their language', async () => {
    const { web, call, pairId } = await linkedPair();
    const claimed = await wf.claimComplaint(A.citizenB, { trackingCode: call.trackingCode });
    expect(claimed).toMatchObject({ ok: true, already: false });
    clock += 60000;
    const done = await wf.decide(A.reviewer1, pairId, { decision: 'confirm', reason: 'Same pole at the market gate, same nights.' });
    expect(done).toMatchObject({ ok: true, pair: { status: 'confirmed', decidedByYou: true } });

    const mineA = await wf.myComplaints(A.citizenA);
    expect(mineA.items[0].links).toEqual([expect.objectContaining({ status: 'confirmed', canAppeal: true })]);
    expect(mineA.items[0].text).toBe(LIGHT_WEB.text);
    const notesA = await wf.notifications(A.citizenA, { lang: 'hi' });
    expect(notesA.items.map((n) => n.code)).toEqual(['linked', 'received']);
    expect(notesA.items[0].message).toBe(notificationText('linked', 'hi', { ref: web.complaint.ref }));
    const notesB = await wf.notifications(A.citizenB, { lang: 'ta' });
    expect(notesB.items.map((n) => n.code)).toEqual(['linked', 'received']);
    expect(notesB.items[0].message).toMatch(/மேல்முறையீடு/);
    expect(notesB.unread).toBe(2);
    expect(await wf.markNotificationRead(A.citizenA, notesB.items[0].id)).toMatchObject({ ok: false, code: 'not_found' });
    expect(await wf.markNotificationRead(A.citizenB, notesB.items[0].id)).toMatchObject({ ok: true });
    expect((await wf.notifications(A.citizenB, {})).unread).toBe(1);

    // Both complaints stay separate records, each with its own text and owner.
    expect((await wf.myComplaints(A.citizenB)).items[0].complaintId).toBe(call.complaint.complaintId);
    const detail = await wf.getPair(A.reviewer2, pairId, { lang: 'bn' });
    expect(detail.pair.explanation[0].text).toMatch(/[ঀ-৿]/);
    expect(detail.groups[web.complaint.complaintId]).toEqual([web.complaint.complaintId, call.complaint.complaintId].sort());
  });

  it('applies the core review rules: reasons, scope, state, stale versions and audited denials', async () => {
    const { pairId } = await linkedPair();
    expect(await wf.decide(A.reviewer1, pairId, { decision: 'confirm', reason: 'no' })).toMatchObject({ ok: false, code: 'invalid_reason' });
    expect(await wf.decide(A.reviewer1, pairId, { decision: 'merge', reason: 'some reason' })).toMatchObject({ ok: false, code: 'invalid_decision' });
    expect(await wf.decide(A.intake, pairId, { decision: 'confirm', reason: 'some reason' })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await wf.decide(A.reviewerWard3, pairId, { decision: 'confirm', reason: 'some reason' })).toMatchObject({ ok: false, code: 'wrong_jurisdiction' });
    expect(await wf.decide(A.reviewer1, pairId, { decision: 'confirm', reason: 'some reason', expectedVersion: 99 })).toMatchObject({ ok: false, code: 'stale_version' });
    expect(await wf.decide(A.reviewer1, pairId, { decision: 'reject', reason: 'Different poles on the same road.' })).toMatchObject({ ok: true, pair: { status: 'rejected' } });
    expect(await wf.decide(A.reviewer2, pairId, { decision: 'confirm', reason: 'some reason' })).toMatchObject({ ok: false, code: 'bad_state' });
    expect(await wf.undo(A.reviewer2, pairId, { reason: 'some reason' })).toMatchObject({ ok: false, code: 'bad_state' });
    const audit = await wf.auditLog(A.auditor);
    expect(audit.verification.ok).toBe(true);
    expect(audit.entries.filter((e) => e.type === 'denied').map((e) => e.permission)).toEqual(expect.arrayContaining(['decide', 'decide_wrong_ward']));
    expect(JSON.stringify(audit.entries)).not.toContain('Different poles');
    expect(JSON.stringify(audit.entries)).not.toContain('market gate');
    expect((await wf.reviewQueue(A.reviewer2, { status: 'rejected' })).items).toHaveLength(1);
  });

  it('lets only a party appeal, and needs a different reviewer to resolve it', async () => {
    const { web, call, pairId } = await linkedPair();
    await wf.decide(A.reviewer1, pairId, { decision: 'confirm', reason: 'Same pole at the market gate.' });
    expect(await wf.appeal(A.citizenB, pairId, { complaintId: web.complaint.complaintId, reason: 'Not my complaint' })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await wf.appeal(A.citizenA, pairId, { complaintId: web.complaint.complaintId, reason: 'no' })).toMatchObject({ ok: false, code: 'invalid_reason' });
    const appeal = await wf.appeal(A.citizenA, pairId, { complaintId: web.complaint.complaintId, reason: 'My light is the second pole, not the first.' });
    expect(appeal).toMatchObject({ ok: true, link: { appeal: { status: 'open', mine: true }, canAppeal: false } });
    expect(await wf.appeal(A.citizenA, pairId, { complaintId: web.complaint.complaintId, reason: 'again please' })).toMatchObject({ ok: false, code: 'bad_state' });
    expect((await wf.listAppeals(A.reviewer2, {})).items).toHaveLength(1);

    expect(await wf.resolveAppeal(A.reviewer1, pairId, { outcome: 'reversed', reason: 'I decided it myself' })).toMatchObject({ ok: false, code: 'forbidden' });
    const resolved = await wf.resolveAppeal(A.reviewer2, pairId, { outcome: 'reversed', reason: 'Two different poles after all.' });
    expect(resolved).toMatchObject({ ok: true, pair: { status: 'undone', appeal: { status: 'reversed' } } });
    expect((await wf.listAppeals(A.reviewer2, {})).items).toEqual([]);
    const codes = (await wf.notifications(A.citizenA, {})).items.map((n) => n.code);
    expect(codes).toEqual(expect.arrayContaining(['appeal_received', 'appeal_reversed', 'unlinked', 'linked']));
    const track = await wf.track(call.trackingCode, { lang: 'en' });
    expect(track.complaint.links).toEqual([expect.objectContaining({ status: 'undone' })]);
    expect(track.complaint.notifications.map((n) => n.code)).toEqual(expect.arrayContaining(['unlinked', 'linked', 'received']));
  });

  it('undoes a wrong link and keeps both complaints', async () => {
    const { web, pairId } = await linkedPair();
    await wf.decide(A.reviewer1, pairId, { decision: 'confirm', reason: 'Same pole at the market gate.' });
    expect(await wf.undo(A.reviewer2, pairId, { reason: 'Confirmed by mistake.' })).toMatchObject({ ok: true, pair: { status: 'undone' } });
    expect((await wf.myComplaints(A.citizenA)).items[0]).toMatchObject({ complaintId: web.complaint.complaintId, text: LIGHT_WEB.text });
    expect((await wf.getPair(A.reviewer2, pairId, {})).groups[web.complaint.complaintId]).toEqual([web.complaint.complaintId]);
  });
});

describe('tracking, claiming and correction', () => {
  it('shows status by tracking code without text and lets the caller add it to an account once', async () => {
    const { call } = await linkedPair();
    const view = await wf.track(call.trackingCode, { lang: 'bn' });
    expect(view.ok).toBe(true);
    expect(JSON.stringify(view)).not.toContain('market gate');
    expect(view.complaint).toMatchObject({ channel: 'call_centre', inAccount: false });
    expect(view.complaint.notifications[0].message).toMatch(/[ঀ-৿]/);
    expect(await wf.track('DG-NOPE', {})).toMatchObject({ ok: false, code: 'invalid_tracking_code' });
    expect(await wf.track('DG-AAAAA-AAAAA-AAAAA-AAAAA', {})).toMatchObject({ ok: false, code: 'not_found' });

    expect(await wf.claimComplaint(A.citizenB, { trackingCode: call.trackingCode })).toMatchObject({ ok: true, already: false });
    expect(await wf.claimComplaint(A.citizenB, { trackingCode: call.trackingCode })).toMatchObject({ ok: true, already: true });
    expect(await wf.claimComplaint(A.citizenA, { trackingCode: call.trackingCode })).toMatchObject({ ok: false, code: 'already_claimed' });
    expect(await wf.claimComplaint(A.intake, { trackingCode: call.trackingCode })).toMatchObject({ ok: false, code: 'forbidden' });
    expect((await wf.myComplaints(A.citizenB)).items[0].trackingCode).toBe(call.trackingCode);
  });

  it('records a correction, runs detection again and flags a pending pair that no longer passes', async () => {
    const { web, pairId } = await linkedPair();
    const id = web.complaint.complaintId;
    expect(await wf.correctComplaint(A.citizenB, id, { category: 'road' })).toMatchObject({ ok: false, code: 'forbidden' });
    expect(await wf.correctComplaint(A.citizenA, id, { category: 'streetlight' })).toMatchObject({ ok: false, code: 'no_change' });
    expect(await wf.correctComplaint(A.citizenA, id, { ward: 'demo-ward-03' })).toMatchObject({ ok: false, code: 'invalid_complaint', errors: ['assetId'] });
    expect(await wf.correctComplaint(A.citizenA, id, { text: 'call 98765 43210' })).toMatchObject({ ok: false, code: 'personal_data_rejected' });
    expect(await wf.correctComplaint(A.citizenA, id, { category: 'road', expectedVersion: 1 })).toMatchObject({ ok: false, code: 'stale_version' });
    clock += 60000;
    const moved = await wf.correctComplaint(A.citizenA, id, { ward: 'demo-ward-03', assetId: null });
    expect(moved).toMatchObject({ ok: true, changed: ['ward', 'assetId'], detectionStatus: 'ok' });
    expect(moved.complaint.revisions).toEqual([{ at: new Date(clock).toISOString(), fields: ['ward', 'assetId'] }]);
    const pair = (await wf.reviewQueue(A.reviewer2, {})).items.find((p) => p.pairId === pairId);
    expect(pair.recheck).toMatchObject({ trigger: 'correction', pass: false, reasons: ['ward_mismatch'] });
    expect(pair.complaints.find((c) => c.complaintId === id)).toMatchObject({ ward: 'demo-ward-03', corrections: 1, lastCorrectedFields: ['ward', 'assetId'] });
    expect((await wf.notifications(A.citizenA, {})).items.map((n) => n.code)).toContain('correction_saved');
  });

  it('lets a reviewer run detection again inside their wards only', async () => {
    const { web } = await linkedPair();
    expect(await wf.recheck(A.reviewer1, web.complaint.complaintId)).toMatchObject({ ok: true, status: 'ok', proposed: [] });
    expect(await wf.recheck(A.reviewerWard3, web.complaint.complaintId)).toMatchObject({ ok: false, code: 'wrong_jurisdiction' });
    expect(await wf.recheck(A.intake, web.complaint.complaintId)).toMatchObject({ ok: false, code: 'forbidden' });
  });
});

describe('retention', () => {
  it('hides expired data on read and removes it in the batch run, holding text under an open appeal', async () => {
    const { web, call, pairId } = await linkedPair();
    const mobile = await wf.fileComplaint(A.citizenB, TAP_MOBILE);
    const mail = await wf.fileComplaint(A.intake, TAP_MAIL);
    const tapPair = mail.detection.candidates[0].pairId;
    await wf.decide(A.reviewer1, pairId, { decision: 'confirm', reason: 'Same pole at the market gate.' });
    await wf.appeal(A.citizenA, pairId, { complaintId: web.complaint.complaintId, reason: 'Different pole, please check.' });

    clock = T0 + 91 * DAY;
    expect((await wf.reviewQueue(A.reviewer2, {})).items.find((p) => p.pairId === tapPair)).toBeUndefined();
    expect((await wf.notifications(A.citizenB, {})).items).toEqual([]);

    clock = T0 + 366 * DAY;
    expect((await wf.myComplaints(A.citizenB)).items[0]).toMatchObject({ complaintId: mobile.complaint.complaintId, text: null, textRemoved: true });
    expect(await wf.runRetention(A.reviewer2)).toMatchObject({ ok: false, code: 'forbidden' });
    const run = await wf.runRetention(A.supervisor);
    expect(run.counts).toMatchObject({ textRemoved: 2, heldForAppeal: 2, pairsDeleted: 1 });
    expect(run.counts.notificationsDeleted).toBeGreaterThan(3);
    expect(await store.getPair(tapPair)).toBeNull();
    expect((await store.getComplaint(mobile.complaint.complaintId)).text).toBeNull();
    expect((await store.getComplaint(web.complaint.complaintId)).text).toBe(LIGHT_WEB.text);
    expect((await store.getComplaint(call.complaint.complaintId)).textPurgeAtMs).toBe(clock + 30 * DAY);
    expect(await store.getPair(pairId)).not.toBeNull();
    const again = await wf.runRetention(A.supervisor);
    expect(again.counts).toEqual({ textRemoved: 0, heldForAppeal: 0, pairsDeleted: 0, notificationsDeleted: 0 });
    const audit = await wf.auditLog(A.supervisor, { limit: 500 });
    expect(audit.entries.filter((e) => e.type === 'retention_run')).toHaveLength(2);
    expect(audit.verification.ok).toBe(true);
  });
});

describe('audit chain', () => {
  it('uses the core hash rule, verifies whatever order a store returns fields in, and detects tampering', async () => {
    await linkedPair();
    const { entries } = await wf.auditLog(A.supervisor, { limit: 500 });
    expect(entries.map((e) => e.type)).toEqual(['complaint_received', 'detection_run', 'complaint_received', 'proposed', 'detection_run']);
    expect(verifyAuditLog(entries).ok).toBe(true);
    const shuffled = entries.map((e) => Object.fromEntries(Object.entries(e).reverse()));
    expect(verifyWorkflowAudit(shuffled).ok).toBe(true);
    const tampered = entries.map((e, i) => (i === 2 ? { ...e, ward: 'demo-ward-02' } : e));
    expect(verifyWorkflowAudit(tampered)).toMatchObject({ ok: false, brokenAt: 2 });
    expect(() => chainAuditEntry(null, { type: 'Bad Type', at: 1 })).toThrow();
    expect(await wf.auditLog(A.reviewer1)).toMatchObject({ ok: false, code: 'forbidden' });
  });
});

describe('translations', () => {
  it('falls back to English, then to the key', () => {
    const hi = createGrievanceTranslator('hi');
    expect(hi('file.heading')).toBe('शिकायत दर्ज करें');
    expect(hi('error.bad_state')).toBe('This cannot be done in the current state.');
    expect(hi('no.such.key')).toBe('no.such.key');
    expect(createGrievanceTranslator('xx')('file.heading')).toBe('File a complaint');
    expect(notificationText('linked', 'ta', { ref: 'GRV-ABC' })).toMatch(/GRV-ABC/);
    expect(notificationText('nope', 'en')).toBeNull();
  });
});
