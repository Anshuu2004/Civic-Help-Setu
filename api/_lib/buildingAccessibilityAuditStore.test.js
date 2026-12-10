import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  BUILDING_AUDIT_COLLECTIONS,
  BuildingAuditStoreError,
  FirestoreBuildingAuditStore,
  createMemoryAuditStore,
  getProductionBuildingAuditStore,
  resetDevelopmentBuildingAuditStoreForTests,
  sha256Hex,
} from './buildingAccessibilityAuditStore.js';
import { createBuildingAccessibilityAuditWorkflow, verifyAuditWindow } from '../../src/services/buildingAccessibilityAuditWorkflow.js';
import { AuditFirestoreFixture } from '../../tests/helpers/buildingAccessibilityAuditFirestore.js';

// SYNTHETIC staff refs, buildings and measurements only.
const NOW_MS = Date.parse('2026-12-09T12:00:00Z');
const SYN_KEY = 'SYNTHETIC-TEST-PACK@1.0.0';
const surveyor = { ref: 'stf-surveyor', role: 'surveyor', jurisdiction: 'demo-ward-a' };
const auditor = { ref: 'stf-auditor', role: 'auditor', jurisdiction: 'demo-ward-a', credentialRef: 'REG-SYN-1' };
const coordinator = { ref: 'stf-coordinator', role: 'coordinator', jurisdiction: '*' };
const auditorAll = { ref: 'stf-auditor-all', role: 'auditor', jurisdiction: '*', credentialRef: 'REG-SYN-2' };
const workflowFor = (store) => {
  let n = 0;
  return createBuildingAccessibilityAuditWorkflow({
    store, allowSynthetic: true, now: () => new Date(NOW_MS + n * 1000).toISOString(), nowMs: () => NOW_MS + (n++) * 1000,
  });
};
const answers = [
  { checkId: 'ent.door_width', value: 85, unit: 'cm', source: 'tape', uncertainty: 1 },
  { checkId: 'ent.step_free', value: true },
];

async function signedAudit(wf, id = 'aud-store') {
  await wf.createAudit(surveyor, { auditId: id, buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY });
  await wf.saveAnswers(surveyor, id, { answers });
  await wf.addObservation(surveyor, id, { observationId: `obs-${id}`, element: 'entrance', kind: 'signage_missing', note: 'No sign to the step-free door' });
  await wf.resolveObservation(auditor, id, `obs-${id}`, { decision: 'reject', note: 'Sign found at the gate' });
  await wf.submit(surveyor, id, {});
  return wf.signOff(auditor, id, { statement: 'Reviewed every answer on site.' });
}

const stores = {
  memory: () => ({ store: createMemoryAuditStore(), db: null }),
  firestore: () => {
    const db = new AuditFirestoreFixture();
    return { store: new FirestoreBuildingAuditStore(db), db };
  },
};

describe.each(Object.keys(stores))('%s store contract', (kind) => {
  let store; let db;
  beforeEach(() => { ({ store, db } = stores[kind]()); });

  it('reports its mode and keeps the audit, notifications and the log together', async () => {
    expect(store.mode).toBe(kind);
    const wf = workflowFor(store);
    const signed = await signedAudit(wf);
    expect(signed.ok).toBe(true);
    const record = await store.getAudit('aud-store');
    expect(record).toMatchObject({ status: 'signed_off', jurisdictionKey: 'demo-ward-a' });
    expect(await store.getAudit('nope')).toBeNull();
    expect((await wf.getAudit(auditor, 'aud-store')).integrity).toBe('verified');
    const log = await store.listAuditLog();
    expect(log.map((e) => e.type)).toEqual([
      'audit.created', 'audit.answers_saved', 'observation.recorded', 'observation.resolved', 'audit.submitted', 'audit.signed_off',
    ]);
    expect(verifyAuditWindow(log, store.auditSign).ok).toBe(true);
    expect((await wf.auditLog(coordinator)).verify.ok).toBe(true);
    const notes = await store.listNotifications({ actorRef: surveyor.ref });
    expect(notes.map((n) => n.type)).toEqual(['audit_signed_off', 'observation_resolved']);
    if (db) {
      expect(db.rows(BUILDING_AUDIT_COLLECTIONS.audits)).toHaveLength(1);
      expect(db.rows(BUILDING_AUDIT_COLLECTIONS.log)).toHaveLength(6);
      expect(db.rows(BUILDING_AUDIT_COLLECTIONS.meta)[0]).toEqual({ seq: 6, hash: log[5].hash });
      expect(log[0].hash).toBe(sha256Hex(JSON.stringify({ ...log[0], hash: undefined })));
    }
  });

  it('writes nothing when the work fails', async () => {
    const wf = workflowFor(store);
    await wf.createAudit(surveyor, { auditId: 'aud-fail', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY });
    await expect(store.runInTransaction(async (tx) => {
      const r = await tx.getAudit('aud-fail');
      tx.putAudit({ ...r, status: 'submitted' });
      tx.addNotification({ id: 'ntf-x', audienceRole: 'auditor', jurisdictionKey: 'demo-ward-a', createdAtMs: 1 });
      tx.appendAudit({ type: 'audit.submitted', actorId: 'stf-x', subjectId: 'aud-fail', at: new Date(NOW_MS).toISOString() });
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect((await store.getAudit('aud-fail')).status).toBe('draft');
    expect(await store.listNotifications({ role: 'auditor' })).toEqual([]);
    expect((await store.listAuditLog()).map((e) => e.type)).toEqual(['audit.created']);
  });

  it('reads its own staged write inside a transaction', async () => {
    await store.runInTransaction(async (tx) => {
      tx.putAudit({ auditId: 'aud-stage', status: 'draft', updatedAtMs: 1, jurisdictionKey: 'x' });
      expect((await tx.getAudit('aud-stage')).status).toBe('draft');
    });
    expect((await store.listAudits({ jurisdictionKey: 'x' })).map((a) => a.auditId)).toEqual(['aud-stage']);
  });
});

describe('Firestore specifics', () => {
  it('a failed commit can be retried and concurrent identical creates make one record', async () => {
    const db = new AuditFirestoreFixture();
    const wf = workflowFor(new FirestoreBuildingAuditStore(db));
    db.failNext = true;
    await expect(wf.createAudit(surveyor, { auditId: 'aud-retry', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY })).rejects.toThrow('injected');
    expect(db.rows(BUILDING_AUDIT_COLLECTIONS.audits)).toHaveLength(0);
    const [a, b] = await Promise.all([
      wf.createAudit(surveyor, { auditId: 'aud-retry', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY }),
      wf.createAudit(surveyor, { auditId: 'aud-retry', buildingId: 'BLD-DEMO-A1', standardKey: SYN_KEY }),
    ]);
    expect([a.duplicate, b.duplicate].sort()).toEqual([false, true]);
    expect(db.rows(BUILDING_AUDIT_COLLECTIONS.audits)).toHaveLength(1);
  });

  it('queries use equality filters in a fixed order, newest first', async () => {
    const db = new AuditFirestoreFixture();
    const store = new FirestoreBuildingAuditStore(db);
    await store.listAudits({ jurisdictionKey: 'demo-ward-a', status: 'submitted', surveyorRef: 'stf-x' });
    await store.listNotifications({ role: 'auditor', jurisdictionKey: 'demo-ward-a', actorRef: 'stf-x' });
    await store.listAuditLog();
    expect(db.queries).toEqual([
      { collection: 'buildingAccessibilityAudits', filters: ['jurisdictionKey', 'status', 'surveyorRef'], order: 'updatedAtMs', direction: 'desc' },
      { collection: 'buildingAccessibilityAuditNotifications', filters: ['audienceActorRef'], order: 'createdAtMs', direction: 'desc' },
      { collection: 'buildingAccessibilityAuditNotifications', filters: ['audienceRole', 'jurisdictionKey'], order: 'createdAtMs', direction: 'desc' },
      { collection: 'buildingAccessibilityAuditLog', filters: [], order: 'seq', direction: 'desc' },
    ]);
  });
});

describe('Firestore composite indexes', () => {
  const INDEXES = JSON.parse(readFileSync(new URL('../../firebase/firestore.indexes.json', import.meta.url), 'utf8')).indexes;
  const hasIndex = (q) => q.filters.length === 0 || INDEXES.some((i) => i.collectionGroup === q.collection
    && i.fields.length === q.filters.length + 1
    && q.filters.every((f, n) => i.fields[n].fieldPath === f && i.fields[n].order === 'ASCENDING')
    && i.fields[i.fields.length - 1].fieldPath === q.order && i.fields[i.fields.length - 1].order === 'DESCENDING');

  it('every query each role makes has an index in firebase/firestore.indexes.json', async () => {
    const db = new AuditFirestoreFixture();
    const wf = workflowFor(new FirestoreBuildingAuditStore(db));
    await signedAudit(wf, 'aud-ix');
    for (const actor of [surveyor, auditor, coordinator, auditorAll, { ...surveyor, jurisdiction: '*' }]) {
      await wf.listBuildings(actor);
      await wf.buildingHistory(actor, 'BLD-DEMO-A1');
      await wf.listAudits(actor, {});
      for (const status of ['draft', 'submitted', 'signed_off']) await wf.listAudits(actor, { status });
      await wf.listAudits(actor, { buildingId: 'BLD-DEMO-A1' });
      await wf.listAudits(actor, { buildingId: 'BLD-DEMO-A1', status: 'draft' });
      await wf.listNotifications(actor);
      await wf.auditLog(actor);
    }
    const missing = db.queries.filter((q) => !hasIndex(q));
    expect(db.queries.length).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });
});

describe('getProductionBuildingAuditStore', () => {
  beforeEach(() => resetDevelopmentBuildingAuditStoreForTests());

  it('uses Firestore when it is configured', async () => {
    const store = await getProductionBuildingAuditStore({ env: { NODE_ENV: 'production' }, getDb: async () => new AuditFirestoreFixture() });
    expect(store.mode).toBe('firestore');
  });

  it('refuses to fall back to memory in production or preview', async () => {
    for (const env of [{ NODE_ENV: 'production' }, { VERCEL_ENV: 'production' }, { VERCEL_ENV: 'preview' }]) {
      await expect(getProductionBuildingAuditStore({ env, getDb: async () => null })).rejects.toMatchObject({ code: 'storage_unavailable' });
    }
    await expect(getProductionBuildingAuditStore({ env: { NODE_ENV: 'production' }, getDb: async () => { throw new Error('x'); } })).rejects.toBeInstanceOf(BuildingAuditStoreError);
  });

  it('uses one in-memory store per process in development', async () => {
    const a = await getProductionBuildingAuditStore({ env: { NODE_ENV: 'development' }, getDb: async () => null });
    const b = await getProductionBuildingAuditStore({ env: {}, getDb: async () => null });
    expect(a.mode).toBe('memory');
    expect(a).toBe(b);
  });
});
