import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  FirestoreToiletInspectionStore,
  TOILET_INSPECTION_COLLECTIONS,
  ToiletStoreError,
  createMemoryInspectionStore,
  getProductionToiletInspectionStore,
  resetDevelopmentToiletInspectionStoreForTests,
} from './toiletInspectionStore.js';
import { createToiletInspectionWorkflow, verifyAuditWindow } from '../../src/services/toiletInspectionWorkflow.js';
import { verifyAuditChain } from '../../src/services/toiletInspectionService.js';
import { InspectionFirestoreFixture } from '../../tests/helpers/toiletInspectionFirestore.js';

// SYNTHETIC records only.
const NOW_MS = Date.parse('2026-12-09T12:00:00Z');
const GOOD = { water_availability: 'available', fixtures: 'intact', cleanliness: 'clean', accessibility: 'accessible', lighting: 'good' };
const BAD = { ...GOOD, cleanliness: 'dirty', lighting: 'none' };
const insp = { ref: 'stf-inspector', role: 'inspector', jurisdiction: 'demo-ward-a' };
const sup = { ref: 'stf-supervisor', role: 'supervisor', jurisdiction: 'demo-ward-a' };
const mnt = { ref: 'stf-maintenance', role: 'maintenance', jurisdiction: 'demo-ward-a' };
const aud = { ref: 'stf-auditor', role: 'auditor', jurisdiction: '*' };
const body = (id, states = GOOD, facilityId = 'TF-DEMO-A1') => ({ inspectionId: id, facilityId, startedAt: '2026-12-09T11:00:00Z', states });
const workflowFor = (store) => {
  let n = 0;
  return createToiletInspectionWorkflow({ store, now: () => new Date(NOW_MS + n * 1000).toISOString(), nowMs: () => NOW_MS + (n++) * 1000 });
};

const stores = {
  memory: () => ({ store: createMemoryInspectionStore(), db: null }),
  firestore: () => {
    const db = new InspectionFirestoreFixture();
    return { store: new FirestoreToiletInspectionStore(db), db };
  },
};

describe.each(Object.keys(stores))('%s store contract', (kind) => {
  let store; let db;
  beforeEach(() => { ({ store, db } = stores[kind]()); });

  it('reports its mode', () => {
    expect(store.mode).toBe(kind);
  });

  it('commits inspection, tickets, notifications and audit together', async () => {
    const wf = workflowFor(store);
    await wf.submit(insp, body('insp-a', BAD));
    const r = await wf.review(sup, 'insp-a', { decision: 'confirm', finalStates: BAD });
    expect(r.tickets.map((t) => t.itemId)).toEqual(['cleanliness', 'lighting']);
    expect((await store.getInspection('insp-a')).status).toBe('confirmed');
    expect(await store.getTicket(r.tickets[0].ticketId)).toMatchObject({ status: 'open', facilityId: 'TF-DEMO-A1' });
    expect(await store.getInspection('nope')).toBeNull();
    const audit = await store.listAudit();
    expect(audit.map((e) => e.type)).toEqual(['inspection.submitted', 'inspection.confirmed', 'ticket.created', 'ticket.created']);
    expect(verifyAuditChain(audit).ok).toBe(true);
    if (db) {
      expect(db.rows(TOILET_INSPECTION_COLLECTIONS.inspections)).toHaveLength(1);
      expect(db.rows(TOILET_INSPECTION_COLLECTIONS.tickets)).toHaveLength(2);
      expect(db.rows(TOILET_INSPECTION_COLLECTIONS.meta)[0]).toEqual({ seq: 4, hash: audit[3].hash });
    }
  });

  it('writes nothing when the work fails', async () => {
    await expect(store.runInTransaction(async (tx) => {
      tx.putInspection({ inspectionId: 'x', submittedAtMs: 1, jurisdictionKey: 'k', status: 'submitted' });
      tx.addNotification({ id: 'ntf-x', createdAtMs: 1 });
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect(await store.getInspection('x')).toBeNull();
    expect(await store.listNotifications({ role: 'supervisor' })).toEqual([]);
    expect(await store.listAudit()).toEqual([]);
  });

  it('lists newest first with equality filters and a limit', async () => {
    const wf = workflowFor(store);
    await wf.submit(insp, body('insp-1'));
    await wf.submit(insp, body('insp-2', GOOD, 'TF-DEMO-A2'));
    await wf.submit(sup, body('insp-3', BAD));
    expect((await store.listInspections({ jurisdictionKey: 'demo-ward-a' })).map((r) => r.inspectionId)).toEqual(['insp-3', 'insp-2', 'insp-1']);
    expect((await store.listInspections({ inspectorRef: 'stf-inspector', limit: 1 })).map((r) => r.inspectionId)).toEqual(['insp-2']);
    expect((await store.listInspections({ facilityId: 'TF-DEMO-A2' })).map((r) => r.inspectionId)).toEqual(['insp-2']);
    expect(await store.listInspections({ jurisdictionKey: 'demo-ward-b' })).toEqual([]);
    expect(await store.listInspections({ status: 'confirmed' })).toEqual([]);
  });

  it('routes notifications by role and jurisdiction, or to one staff reference', async () => {
    const wf = workflowFor(store);
    await wf.submit(insp, body('insp-n', BAD));
    await wf.review(sup, 'insp-n', { decision: 'confirm', finalStates: BAD });
    expect((await store.listNotifications({ role: 'supervisor', jurisdictionKey: 'demo-ward-a' })).map((n) => n.type)).toEqual(['inspection_submitted']);
    expect(await store.listNotifications({ role: 'supervisor', jurisdictionKey: 'demo-ward-b' })).toEqual([]);
    expect((await store.listNotifications({ role: 'maintenance', jurisdictionKey: 'demo-ward-a' })).map((n) => n.type)).toEqual(['ticket_created', 'ticket_created']);
    expect((await store.listNotifications({ actorRef: 'stf-inspector', role: 'inspector' })).map((n) => n.type)).toEqual(['inspection_confirmed']);
    expect(await store.listNotifications({ role: 'maintenance', limit: 1 })).toHaveLength(1);
  });

  it('keeps one audit chain across store instances and returns the latest window', async () => {
    const wf = workflowFor(store);
    await wf.submit(insp, body('insp-c1'));
    await wf.submit(insp, body('insp-c2'));
    const second = db ? new FirestoreToiletInspectionStore(db) : store;
    await workflowFor(second).submit(insp, body('insp-c3'));
    const all = await second.listAudit();
    expect(all.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(verifyAuditChain(all).ok).toBe(true);
    const window = await second.listAudit({ limit: 2 });
    expect(window.map((e) => e.seq)).toEqual([2, 3]);
    expect(verifyAuditWindow(window)).toMatchObject({ ok: true, fromSeq: 2, toSeq: 3 });
    const log = await workflowFor(second).auditLog(aud, { limit: '2' });
    expect(log.verify.ok).toBe(true);
  });

  it('ticket updates are stored with history', async () => {
    const wf = workflowFor(store);
    await wf.submit(insp, body('insp-t', BAD));
    const { tickets } = await wf.review(sup, 'insp-t', { decision: 'confirm', finalStates: BAD });
    await wf.updateTicket(mnt, tickets[0].ticketId, { status: 'in_progress' });
    const stored = await store.getTicket(tickets[0].ticketId);
    expect(stored.history.map((h) => h.status)).toEqual(['open', 'in_progress']);
    expect((await store.listTickets({ status: 'in_progress' })).map((t) => t.ticketId)).toEqual([tickets[0].ticketId]);
    expect(await store.listTickets({ jurisdictionKey: 'demo-ward-b' })).toEqual([]);
  });
});

describe('Firestore store specifics', () => {
  it('a failed commit leaves no inspection and the retry succeeds', async () => {
    const db = new InspectionFirestoreFixture();
    const store = new FirestoreToiletInspectionStore(db);
    db.failNext = true;
    await expect(workflowFor(store).submit(insp, body('insp-f'))).rejects.toThrow('injected storage failure');
    expect(await store.getInspection('insp-f')).toBeNull();
    expect((await workflowFor(store).submit(insp, body('insp-f'))).ok).toBe(true);
  });

  it('concurrent identical submissions create one record', async () => {
    const db = new InspectionFirestoreFixture();
    const [a, b] = await Promise.all([
      workflowFor(new FirestoreToiletInspectionStore(db)).submit(insp, body('insp-race')),
      workflowFor(new FirestoreToiletInspectionStore(db)).submit(insp, body('insp-race')),
    ]);
    expect([a.duplicate, b.duplicate].sort()).toEqual([false, true]);
    expect(db.rows(TOILET_INSPECTION_COLLECTIONS.inspections)).toHaveLength(1);
  });

  it('queries use equality filters ordered by time (indexes listed in the docs)', async () => {
    const db = new InspectionFirestoreFixture();
    const store = new FirestoreToiletInspectionStore(db);
    await store.listInspections({ jurisdictionKey: 'demo-ward-a', status: 'submitted' });
    await store.listTickets({ jurisdictionKey: 'demo-ward-a' });
    expect(db.queries).toEqual([
      { collection: 'toiletInspections', filters: ['jurisdictionKey', 'status'], order: 'submittedAtMs' },
      { collection: 'toiletMaintenanceTickets', filters: ['jurisdictionKey'], order: 'createdAtMs' },
    ]);
  });
});

describe('Firestore composite indexes', () => {
  const INDEXES = JSON.parse(readFileSync(new URL('../../firebase/firestore.indexes.json', import.meta.url), 'utf8')).indexes;
  const hasIndex = (q) => q.filters.length === 0 || INDEXES.some((i) => i.collectionGroup === q.collection
    && i.fields.length === q.filters.length + 1
    && q.filters.every((f, n) => i.fields[n].fieldPath === f)
    && i.fields[i.fields.length - 1].fieldPath === q.order && i.fields[i.fields.length - 1].order === 'DESCENDING');

  it('every query the workspace makes for each role has an index in firebase/firestore.indexes.json', async () => {
    const db = new InspectionFirestoreFixture();
    const wf = workflowFor(new FirestoreToiletInspectionStore(db));
    await wf.submit(insp, body('insp-ix', BAD));
    await wf.review(sup, 'insp-ix', { decision: 'confirm', finalStates: BAD });
    for (const actor of [insp, sup, mnt, aud, { ...insp, jurisdiction: '*' }]) {
      await wf.listFacilities(actor);
      await wf.listInspections(actor, { limit: 50 });
      await wf.listInspections(actor, { status: 'submitted' });
      await wf.listInspections(actor, { facilityId: 'TF-DEMO-A1' });
      await wf.listTickets(actor, {});
      await wf.listTickets(actor, { status: 'open' });
      await wf.listNotifications(actor);
      await wf.facilityHistory(actor, 'TF-DEMO-A1');
    }
    const missing = db.queries.filter((q) => !hasIndex(q));
    expect(db.queries.length).toBeGreaterThan(20);
    expect(missing).toEqual([]);
  });
});

describe('getProductionToiletInspectionStore', () => {
  beforeEach(() => resetDevelopmentToiletInspectionStoreForTests());

  it('uses Firestore when it is configured', async () => {
    const store = await getProductionToiletInspectionStore({ env: { NODE_ENV: 'production' }, getDb: async () => new InspectionFirestoreFixture() });
    expect(store.mode).toBe('firestore');
  });

  it('refuses to fall back to memory in production or preview', async () => {
    for (const env of [{ NODE_ENV: 'production' }, { VERCEL_ENV: 'production' }, { VERCEL_ENV: 'preview' }]) {
      await expect(getProductionToiletInspectionStore({ env, getDb: async () => null })).rejects.toMatchObject({ code: 'storage_unavailable' });
    }
    await expect(getProductionToiletInspectionStore({ env: { NODE_ENV: 'production' }, getDb: async () => { throw new Error('x'); } })).rejects.toBeInstanceOf(ToiletStoreError);
  });

  it('uses one in-memory store per process in development', async () => {
    const a = await getProductionToiletInspectionStore({ env: { NODE_ENV: 'development' }, getDb: async () => null });
    const b = await getProductionToiletInspectionStore({ env: {}, getDb: async () => null });
    expect(a.mode).toBe('memory');
    expect(a).toBe(b);
  });
});
