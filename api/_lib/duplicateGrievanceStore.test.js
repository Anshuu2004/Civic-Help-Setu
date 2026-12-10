import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  DUPLICATE_GRIEVANCE_COLLECTIONS,
  DuplicateGrievanceStoreError,
  FirestoreDuplicateGrievanceStore,
  createMemoryDuplicateGrievanceStore,
  getProductionDuplicateGrievanceStore,
  resetDevelopmentDuplicateGrievanceStoreForTests,
} from './duplicateGrievanceStore.js';
import { createDuplicateGrievanceWorkflow, pseudonymousRef, verifyWorkflowAudit } from '../../src/services/duplicateGrievanceWorkflow.js';
import { GrievanceFirestoreFixture } from '../../tests/helpers/duplicateGrievanceFirestore.js';

// SYNTHETIC records only.
const SALT = 'synthetic-store-test-salt-0001';
const T0 = Date.parse('2026-12-09T10:00:00Z');
const H = 3600000;
const complaint = (id, over = {}) => ({
  complaintId: id, ward: 'demo-ward-01', assetId: null, assetKey: 'none', ownerRef: null, trackingKey: `key-${id}`,
  createdAtMs: T0, textPurged: false, textPurgeAtMs: T0 + 365 * 24 * H, text: 'synthetic', version: 1, ...over,
});
const pair = (id, over = {}) => ({ pairId: id, complaintIds: ['a', 'b'], ward: 'demo-ward-01', status: 'pending', appealStatus: null, score: 0.7, updatedAtMs: T0, deleteAtMs: null, ...over });
const note = (id, complaintId, createdAtMs, over = {}) => ({ id, complaintId, code: 'received', createdAtMs, deleteAtMs: createdAtMs + 90 * 24 * H, readAtMs: null, ...over });

const STORES = {
  memory: () => ({ store: createMemoryDuplicateGrievanceStore(), db: null }),
  firestore: () => {
    const db = new GrievanceFirestoreFixture();
    return { store: new FirestoreDuplicateGrievanceStore(db), db };
  },
};

describe.each(Object.keys(STORES))('store contract (%s)', (kind) => {
  let store;
  beforeEach(() => {
    ({ store } = STORES[kind]());
  });

  it('writes a transaction together, reads its own staged writes and keeps one audit chain', async () => {
    const result = await store.runInTransaction(async (tx) => {
      tx.putComplaint(complaint('c1'));
      tx.putPair(pair('p1'));
      tx.addNotification(note('n1', 'c1', T0));
      tx.appendAudit({ type: 'complaint_received', at: T0, complaintId: 'c1' });
      expect((await tx.getComplaint('c1')).complaintId).toBe('c1');
      tx.deletePair('p1');
      expect(await tx.getPair('p1')).toBeNull();
      return 'done';
    });
    expect(result).toBe('done');
    expect((await store.getComplaint('c1')).ward).toBe('demo-ward-01');
    expect(await store.getPair('p1')).toBeNull();
    expect((await store.getNotification('n1')).code).toBe('received');
    await store.runInTransaction(async (tx) => { tx.appendAudit({ type: 'detection_run', at: T0 + 1, complaintId: 'c1' }); });
    const audit = await store.listAudit({ limit: 10 });
    expect(audit.map((e) => e.seq)).toEqual([1, 2]);
    expect(audit[1].prevHash).toBe(audit[0].hash);
    expect(verifyWorkflowAudit(audit).ok).toBe(true);
  });

  it('saves nothing when the work fails', async () => {
    await expect(store.runInTransaction(async (tx) => {
      tx.putComplaint(complaint('c1'));
      tx.appendAudit({ type: 'complaint_received', at: T0 });
      throw new Error('boom');
    })).rejects.toThrow('boom');
    await expect(store.runInTransaction(async (tx) => {
      tx.putComplaint(complaint('c2'));
      tx.appendAudit({ type: 'Not A Valid Type', at: T0 });
    })).rejects.toThrow();
    expect(await store.getComplaint('c1')).toBeNull();
    expect(await store.getComplaint('c2')).toBeNull();
    expect(await store.listAudit({ limit: 10 })).toEqual([]);
  });

  it('retrieves candidates by ward, asset and time window, newest first and limited', async () => {
    await store.runInTransaction(async (tx) => {
      tx.putComplaint(complaint('in-1', { createdAtMs: T0 - 2 * H }));
      tx.putComplaint(complaint('in-2', { createdAtMs: T0 + H, assetId: 'SL-1', assetKey: 'SL-1' }));
      tx.putComplaint(complaint('in-3', { createdAtMs: T0 + 3 * H, assetId: 'SL-2', assetKey: 'SL-2' }));
      tx.putComplaint(complaint('old', { createdAtMs: T0 - 200 * H }));
      tx.putComplaint(complaint('late', { createdAtMs: T0 + 200 * H }));
      tx.putComplaint(complaint('other-ward', { ward: 'demo-ward-02' }));
    });
    const range = { ward: 'demo-ward-01', fromMs: T0 - 168 * H, toMs: T0 + 168 * H, limit: 10 };
    expect((await store.listCandidateComplaints(range)).map((c) => c.complaintId)).toEqual(['in-3', 'in-2', 'in-1']);
    expect((await store.listCandidateComplaints({ ...range, assetKey: 'SL-1' })).map((c) => c.complaintId)).toEqual(['in-2']);
    expect((await store.listCandidateComplaints({ ...range, assetKey: 'none' })).map((c) => c.complaintId)).toEqual(['in-1']);
    expect((await store.listCandidateComplaints({ ...range, limit: 2 })).map((c) => c.complaintId)).toEqual(['in-3', 'in-2']);
    expect((await store.listCandidateComplaints({ ...range, fromMs: T0, toMs: T0 })).map((c) => c.complaintId)).toEqual([]);
  });

  it('lists complaints, pairs and notifications with the documented order', async () => {
    const many = Array.from({ length: 35 }, (_, i) => `c${String(i).padStart(2, '0')}`);
    await store.runInTransaction(async (tx) => {
      tx.putComplaint(complaint('mine-1', { ownerRef: 'usr-a', createdAtMs: T0 }));
      tx.putComplaint(complaint('mine-2', { ownerRef: 'usr-a', createdAtMs: T0 + H, ward: 'demo-ward-02' }));
      tx.putPair(pair('p-low', { score: 0.61 }));
      tx.putPair(pair('p-high', { score: 0.93, complaintIds: ['a', 'c'] }));
      tx.putPair(pair('p-ok', { status: 'confirmed', updatedAtMs: T0 + 5, appealStatus: 'open', ward: 'demo-ward-02' }));
      tx.putPair(pair('p-old', { status: 'confirmed', updatedAtMs: T0 + 1 }));
      many.forEach((id, i) => tx.addNotification(note(`n-${id}`, id, T0 + i)));
    });
    expect(await store.findComplaintByTrackingKey('key-mine-2')).toMatchObject({ complaintId: 'mine-2' });
    expect(await store.findComplaintByTrackingKey('missing')).toBeNull();
    expect((await store.listComplaints({ ownerRef: 'usr-a' })).map((c) => c.complaintId)).toEqual(['mine-2', 'mine-1']);
    expect((await store.listComplaints({ ward: 'demo-ward-02' })).map((c) => c.complaintId)).toEqual(['mine-2']);
    expect((await store.listPairs({ status: 'pending' })).map((p) => p.pairId)).toEqual(['p-high', 'p-low']);
    expect((await store.listPairs({ status: 'confirmed' })).map((p) => p.pairId)).toEqual(['p-ok', 'p-old']);
    expect((await store.listPairs({ ward: 'demo-ward-01', status: 'confirmed' })).map((p) => p.pairId)).toEqual(['p-old']);
    expect((await store.listPairs({ appealStatus: 'open' })).map((p) => p.pairId)).toEqual(['p-ok']);
    expect((await store.listPairsForComplaint('c')).map((p) => p.pairId)).toEqual(['p-high']);
    const notes = await store.listNotifications({ complaintIds: many, limit: 40 });
    expect(notes).toHaveLength(35);
    expect(notes[0].complaintId).toBe('c34');
  });

  it('lists only records that are due for retention', async () => {
    await store.runInTransaction(async (tx) => {
      tx.putComplaint(complaint('due', { textPurgeAtMs: T0 - 1 }));
      tx.putComplaint(complaint('done', { textPurgeAtMs: T0 - 1, textPurged: true }));
      tx.putComplaint(complaint('later', { textPurgeAtMs: T0 + 1 }));
      tx.putPair(pair('p-due', { deleteAtMs: T0 - 1 }));
      tx.putPair(pair('p-kept', { deleteAtMs: null, status: 'confirmed' }));
      tx.addNotification(note('n-due', 'x', T0 - 100 * 24 * H));
      tx.addNotification(note('n-new', 'x', T0));
    });
    expect((await store.listComplaintsDueForTextRemoval({ nowMs: T0 })).map((c) => c.complaintId)).toEqual(['due']);
    expect((await store.listPairsDueForDeletion({ nowMs: T0 })).map((p) => p.pairId)).toEqual(['p-due']);
    expect((await store.listNotificationsDueForDeletion({ nowMs: T0 })).map((n) => n.id)).toEqual(['n-due']);
    await store.runInTransaction(async (tx) => {
      tx.deletePair('p-due');
      tx.deleteNotification('n-due');
    });
    expect(await store.getPair('p-due')).toBeNull();
    expect(await store.getNotification('n-due')).toBeNull();
  });
});

describe('FirestoreDuplicateGrievanceStore specifics', () => {
  it('runs the whole workflow without reads after writes, and a failed commit can be retried', async () => {
    const db = new GrievanceFirestoreFixture();
    const store = new FirestoreDuplicateGrievanceStore(db);
    let clock = T0;
    const wf = createDuplicateGrievanceWorkflow({ store, salt: SALT, nowMs: () => clock });
    const citizen = { ref: pseudonymousRef('user_c', SALT), role: 'citizen', jurisdiction: [] };
    const intake = { ref: pseudonymousRef('user_i', SALT), role: 'intake', jurisdiction: '*' };
    const reviewer = { ref: pseudonymousRef('user_r', SALT), role: 'reviewer', jurisdiction: '*' };
    const body = { clientRequestId: 'req-fs-web-0001', channel: 'web', ward: 'demo-ward-01', assetId: 'SL-DEMO-0101', category: 'streetlight', language: 'en', text: 'The streetlight at the market gate is off every night this week.' };

    db.failNext = true;
    await expect(wf.fileComplaint(citizen, body)).rejects.toThrow('injected storage failure');
    expect(db.rows(DUPLICATE_GRIEVANCE_COLLECTIONS.complaints)).toEqual([]);
    const web = await wf.fileComplaint(citizen, body);
    expect(web).toMatchObject({ ok: true, duplicate: false });
    clock += H;
    const call = await wf.fileComplaint(intake, { ...body, clientRequestId: 'req-fs-call-0001', channel: 'call_centre', text: 'Caller says the streetlight at the market gate is off every night this week.' });
    const pairId = call.detection.candidates[0].pairId;
    clock += H;
    expect(await wf.decide(reviewer, pairId, { decision: 'confirm', reason: 'Same pole, same week.' })).toMatchObject({ ok: true });
    await wf.appeal(citizen, pairId, { complaintId: web.complaint.complaintId, reason: 'Different pole, please check.' });
    expect(db.rows(DUPLICATE_GRIEVANCE_COLLECTIONS.pairs)[0]).toMatchObject({ status: 'confirmed', appealStatus: 'open' });
    const audit = await store.listAudit({ limit: 100 });
    expect(verifyWorkflowAudit(audit).ok).toBe(true);
    expect(db.rows(DUPLICATE_GRIEVANCE_COLLECTIONS.meta)[0].seq).toBe(audit.length);
  });

  it('serialises concurrent identical submissions into one complaint', async () => {
    const db = new GrievanceFirestoreFixture();
    const wf = createDuplicateGrievanceWorkflow({ store: new FirestoreDuplicateGrievanceStore(db), salt: SALT, nowMs: () => T0 });
    const citizen = { ref: pseudonymousRef('user_c', SALT), role: 'citizen', jurisdiction: [] };
    const body = { clientRequestId: 'req-fs-race-0001', channel: 'mobile', ward: 'demo-ward-02', category: 'road', language: 'en', text: 'Big pothole on the river road near the ghat.' };
    const results = await Promise.all([wf.fileComplaint(citizen, body), wf.fileComplaint(citizen, body)]);
    expect(results.map((r) => r.duplicate).sort()).toEqual([false, true]);
    expect(db.rows(DUPLICATE_GRIEVANCE_COLLECTIONS.complaints)).toHaveLength(1);
  });
});

describe('Firestore composite indexes', () => {
  const INDEXES = JSON.parse(readFileSync(new URL('../../firebase/firestore.indexes.json', import.meta.url), 'utf8')).indexes;
  const EQ = ['==', 'in', 'array-contains'];
  /** A query is served by an automatic single-field index or by one composite index in the file. */
  function covered(q) {
    const eq = q.filters.filter(([, op]) => EQ.includes(op)).map(([f]) => f);
    const range = [...new Set(q.filters.filter(([, op]) => !EQ.includes(op)).map(([f]) => f))];
    if (range.length > 1) return false;
    const orderField = q.order ? q.order[0] : range[0] || null;
    if (range.length && range[0] !== orderField) return false;
    const used = new Set([...eq, ...(orderField ? [orderField] : [])]);
    if (used.size <= 1) return true;
    const dir = q.order && q.order[1] === 'desc' ? 'DESCENDING' : 'ASCENDING';
    return INDEXES.some((i) => i.collectionGroup === q.collection
      && i.fields.length === eq.length + 1
      && eq.every((f) => i.fields.slice(0, -1).some((x) => x.fieldPath === f))
      && i.fields[i.fields.length - 1].fieldPath === orderField
      && i.fields[i.fields.length - 1].order === dir);
  }

  it('covers every query the workflow makes for each role', async () => {
    const db = new GrievanceFirestoreFixture();
    const store = new FirestoreDuplicateGrievanceStore(db);
    let clock = T0;
    const wf = createDuplicateGrievanceWorkflow({ store, salt: SALT, nowMs: () => clock });
    const P = {
      citizen: { ref: pseudonymousRef('user_c', SALT), role: 'citizen', jurisdiction: [] },
      intake: { ref: pseudonymousRef('user_i', SALT), role: 'intake', jurisdiction: ['demo-ward-01'] },
      reviewer: { ref: pseudonymousRef('user_r', SALT), role: 'reviewer', jurisdiction: ['demo-ward-01', 'demo-ward-02'] },
      reviewerAll: { ref: pseudonymousRef('user_r2', SALT), role: 'reviewer', jurisdiction: '*' },
      supervisor: { ref: pseudonymousRef('user_s', SALT), role: 'supervisor', jurisdiction: '*' },
      auditor: { ref: pseudonymousRef('user_a', SALT), role: 'auditor', jurisdiction: '*' },
    };
    const base = { ward: 'demo-ward-01', category: 'streetlight', language: 'en' };
    const web = await wf.fileComplaint(P.citizen, { ...base, clientRequestId: 'req-ix-web-0001', channel: 'web', assetId: 'SL-DEMO-0101', text: 'Streetlight at the market gate is off at night.' });
    await wf.fileComplaint(P.citizen, { ...base, clientRequestId: 'req-ix-web-0002', channel: 'mobile', text: 'Market road is dark at night near the gate.' });
    const call = await wf.fileComplaint(P.intake, { ...base, clientRequestId: 'req-ix-call-0001', channel: 'call_centre', assetId: 'SL-DEMO-0101', text: 'Caller says streetlight at the market gate is off at night.' });
    const pairId = call.detection.candidates[0].pairId;
    await wf.claimComplaint(P.citizen, { trackingCode: call.trackingCode });
    await wf.decide(P.reviewer, pairId, { decision: 'confirm', reason: 'Same pole at the gate.' });
    await wf.appeal(P.citizen, pairId, { complaintId: web.complaint.complaintId, reason: 'Different pole, please check.' });
    await wf.correctComplaint(P.citizen, web.complaint.complaintId, { category: 'road' });
    await wf.track(call.trackingCode, { lang: 'hi' });
    for (const actor of Object.values(P)) {
      await wf.myComplaints(actor);
      await wf.notifications(actor, {});
      await wf.listComplaints(actor, {});
      await wf.listComplaints(actor, { ward: 'demo-ward-01' });
      await wf.reviewQueue(actor, {});
      await wf.reviewQueue(actor, { status: 'confirmed' });
      await wf.reviewQueue(actor, { ward: 'demo-ward-01', status: 'rejected' });
      await wf.listAppeals(actor, {});
      await wf.listAppeals(actor, { ward: 'demo-ward-01' });
      await wf.getPair(actor, pairId, {});
      await wf.auditLog(actor, {});
    }
    clock = T0 + 400 * 24 * H;
    await wf.runRetention(P.supervisor);
    const missing = db.queries.filter((q) => !covered(q));
    expect(db.queries.length).toBeGreaterThan(40);
    expect(missing).toEqual([]);
    expect(new Set(db.queries.map((q) => q.collection))).toEqual(new Set([
      DUPLICATE_GRIEVANCE_COLLECTIONS.complaints, DUPLICATE_GRIEVANCE_COLLECTIONS.pairs,
      DUPLICATE_GRIEVANCE_COLLECTIONS.notifications, DUPLICATE_GRIEVANCE_COLLECTIONS.audit,
    ]));
  });
});

describe('getProductionDuplicateGrievanceStore', () => {
  beforeEach(() => resetDevelopmentDuplicateGrievanceStoreForTests());

  it('uses Firestore when it is configured', async () => {
    const store = await getProductionDuplicateGrievanceStore({ env: { NODE_ENV: 'production' }, getDb: async () => new GrievanceFirestoreFixture() });
    expect(store.mode).toBe('firestore');
  });

  it('refuses to fall back to memory in production or preview', async () => {
    for (const env of [{ NODE_ENV: 'production' }, { VERCEL_ENV: 'production' }, { VERCEL_ENV: 'preview' }]) {
      await expect(getProductionDuplicateGrievanceStore({ env, getDb: async () => null })).rejects.toMatchObject({ code: 'storage_unavailable' });
    }
    await expect(getProductionDuplicateGrievanceStore({ env: { NODE_ENV: 'production' }, getDb: async () => { throw new Error('x'); } })).rejects.toBeInstanceOf(DuplicateGrievanceStoreError);
  });

  it('uses one in-memory store per process in development', async () => {
    const a = await getProductionDuplicateGrievanceStore({ env: { NODE_ENV: 'development' }, getDb: async () => null });
    const b = await getProductionDuplicateGrievanceStore({ env: {}, getDb: async () => null });
    expect(a.mode).toBe('memory');
    expect(a).toBe(b);
  });
});
