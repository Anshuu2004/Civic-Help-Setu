import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FirestoreHandwrittenIntakeStore,
  HANDWRITTEN_INTAKE_COLLECTIONS,
  IntakeStoreError,
  createMemoryIntakeStore,
  getProductionHandwrittenIntakeStore,
  resetDevelopmentHandwrittenIntakeStoreForTests,
} from './handwrittenIntakeStore.js';
import { createHandwrittenIntakeWorkflow } from '../../src/services/handwrittenIntakeWorkflow.js';
import { HandwrittenIntakeFirestoreFixture } from '../../tests/helpers/handwrittenIntakeFirestore.js';
import { FIXTURE_NOW, SAMPLE_VALUES, buildVerifiedPayload, newTestIntakeId } from '../../tests/helpers/handwrittenIntakeFixtures.js';

// Storage contract for the handwritten intake API (#2756), run against the in-memory store
// and against the Firestore store on a transactional double (not the emulator). Synthetic data.
const DAY = 24 * 3600 * 1000;
const SOUTH = 'delhi-south-collectorate';
const RTO = 'delhi-rto-sarai-kale-khan';
const staff = { ref: 'stf-store-staff', role: 'counter_staff', officeId: SOUTH };
const rtoStaff = { ref: 'stf-store-rto', role: 'counter_staff', officeId: RTO };
const supervisor = { ref: 'stf-store-super', role: 'supervisor', officeId: SOUTH };
const headOffice = { ref: 'stf-store-admin', role: 'supervisor', officeId: '*' };

const backends = [
  ['memory', () => ({ store: createMemoryIntakeStore(), db: null })],
  ['firestore', () => {
    const db = new HandwrittenIntakeFirestoreFixture();
    return { store: new FirestoreHandwrittenIntakeStore(db), db };
  }],
];

describe.each(backends)('%s store contract', (_name, make) => {
  function setup(retentionDays = 90) {
    let t = FIXTURE_NOW;
    const { store, db } = make();
    const workflow = createHandwrittenIntakeWorkflow({ store, nowMs: () => t, retentionDays });
    return { store, db, workflow, tick: (ms) => { t += ms; } };
  }

  it('stores a record once and keeps a valid audit chain', async () => {
    const { store, workflow } = setup();
    const intakeId = newTestIntakeId();
    const record = buildVerifiedPayload();
    expect((await workflow.submit(staff, { intakeId, record })).duplicate).toBe(false);
    expect((await workflow.submit(staff, { intakeId, record })).duplicate).toBe(true);
    expect((await workflow.submit(staff, { intakeId, record: buildVerifiedPayload({ values: { purpose: 'Other' } }) })).code).toBe('idempotency_conflict');
    expect((await store.getRecord(intakeId)).values.applicantName).toBe(SAMPLE_VALUES.applicantName);
    const log = await workflow.auditLog(headOffice);
    expect(log.chain).toEqual({ ok: true, brokenAt: null });
    expect(log.entries.map((e) => [e.seq, e.type])).toEqual([[1, 'intake_received'], [2, 'intake_duplicate'], [3, 'intake_conflict']]);
  });

  it('two identical submissions at the same time create one record', async () => {
    const { store, workflow } = setup();
    const intakeId = newTestIntakeId();
    const record = buildVerifiedPayload();
    const results = await Promise.all([1, 2, 3].map(() => workflow.submit(staff, { intakeId, record })));
    expect(results.filter((r) => r.ok && !r.duplicate)).toHaveLength(1);
    expect(await store.listRecords()).toHaveLength(1);
  });

  it('lists the newest records first, per office', async () => {
    const { store, workflow, tick } = setup();
    const ids = [];
    for (let i = 0; i < 3; i += 1) {
      const id = newTestIntakeId();
      ids.push(id);
      await workflow.submit(staff, { intakeId: id, record: buildVerifiedPayload() });
      tick(1000);
    }
    await workflow.submit(rtoStaff, { intakeId: newTestIntakeId(), record: buildVerifiedPayload({ formId: 'driving-licence-application' }) });
    expect((await store.listRecords({ officeId: SOUTH, limit: 2 })).map((r) => r.intakeId)).toEqual([ids[2], ids[1]]);
    expect(await store.listRecords({ officeId: null })).toHaveLength(4);
  });

  it('deletes values on request and on retention, keeping value-free tombstones', async () => {
    const { store, workflow, tick } = setup(10);
    const a = newTestIntakeId();
    const b = newTestIntakeId();
    await workflow.submit(staff, { intakeId: a, record: buildVerifiedPayload() });
    await workflow.submit(staff, { intakeId: b, record: buildVerifiedPayload() });
    await workflow.deleteRecord(supervisor, a, { reason: 'applicant_request' });
    tick(10 * DAY);
    expect(await store.listExpired({ officeId: SOUTH, nowMs: FIXTURE_NOW + 10 * DAY })).toHaveLength(1);
    expect(await workflow.runRetention(supervisor)).toEqual({ ok: true, purged: 1 });
    for (const id of [a, b]) {
      const doc = await store.getRecord(id);
      expect(doc).toMatchObject({ status: 'deleted', values: null, engine: null, analytics: null });
      expect(JSON.stringify(doc)).not.toContain('Asha');
    }
    expect((await store.getRecord(a)).deletedReason).toBe('applicant_request');
    expect((await store.getRecord(b)).deletedReason).toBe('retention');
    expect(await workflow.runRetention(supervisor)).toEqual({ ok: true, purged: 0 });
    expect((await workflow.auditLog(headOffice)).chain.ok).toBe(true);
  });
});

describe('Firestore store specifics', () => {
  it('writes nothing when the transaction fails, and works again afterwards', async () => {
    const db = new HandwrittenIntakeFirestoreFixture();
    const store = new FirestoreHandwrittenIntakeStore(db);
    const workflow = createHandwrittenIntakeWorkflow({ store, nowMs: () => FIXTURE_NOW });
    const intakeId = newTestIntakeId();
    const record = buildVerifiedPayload();
    db.failNext = true;
    await expect(workflow.submit(staff, { intakeId, record })).rejects.toThrow('injected storage failure');
    expect(await store.getRecord(intakeId)).toBeNull();
    expect(await store.listAudit()).toEqual([]);
    expect((await workflow.submit(staff, { intakeId, record })).duplicate).toBe(false);
    expect((await store.listAudit()).map((e) => e.seq)).toEqual([1]);
  });

  it('uses the documented collection names and keeps the audit head in step', async () => {
    const db = new HandwrittenIntakeFirestoreFixture();
    const store = new FirestoreHandwrittenIntakeStore(db);
    const workflow = createHandwrittenIntakeWorkflow({ store, nowMs: () => FIXTURE_NOW });
    await workflow.submit(staff, { intakeId: newTestIntakeId(), record: buildVerifiedPayload() });
    await workflow.submit(rtoStaff, { intakeId: newTestIntakeId(), record: buildVerifiedPayload() });
    expect([...db.collections.keys()].sort()).toEqual(Object.values(HANDWRITTEN_INTAKE_COLLECTIONS).sort());
    const head = db.rows(HANDWRITTEN_INTAKE_COLLECTIONS.meta).get('auditHead');
    const audit = [...db.rows(HANDWRITTEN_INTAKE_COLLECTIONS.audit).values()];
    expect(head.seq).toBe(2);
    expect(head.hash).toBe(audit.find((e) => e.seq === 2).hash);
    expect([...db.rows(HANDWRITTEN_INTAKE_COLLECTIONS.audit).keys()]).toEqual(['000000000001', '000000000002']);
    // Audit entries and the head never hold typed values.
    expect(JSON.stringify([head, audit])).not.toMatch(/Asha|Demo Nagar|9800012345/);
  });

  it('every query has the composite index it needs in firebase/firestore.indexes.json', async () => {
    const db = new HandwrittenIntakeFirestoreFixture();
    const store = new FirestoreHandwrittenIntakeStore(db);
    await store.listRecords({ officeId: SOUTH });
    await store.listRecords({ officeId: null });
    await store.listExpired({ officeId: SOUTH, nowMs: FIXTURE_NOW });
    await store.listExpired({ officeId: null, nowMs: FIXTURE_NOW });
    await store.listAudit({ limit: 5 });
    const config = JSON.parse(readFileSync(new URL('../../firebase/firestore.indexes.json', import.meta.url), 'utf8'));
    const dir = (d) => (d === 'desc' ? 'DESCENDING' : 'ASCENDING');
    let composite = 0;
    for (const q of db.queries) {
      const fields = [...q.filters.filter((f) => f.op === '==').map((f) => f.field), ...q.orders.map((o) => o.field)];
      if (new Set(fields).size < 2) continue; // single-field indexes are automatic
      composite += 1;
      const equality = q.filters.filter((f) => f.op === '==').map((f) => f.field);
      const tail = q.orders.map((o) => ({ fieldPath: o.field, order: dir(o.dir) }));
      const found = config.indexes.some((idx) => idx.collectionGroup === q.collection && idx.queryScope === 'COLLECTION' &&
        idx.fields.length === equality.length + tail.length &&
        equality.every((f) => idx.fields.slice(0, equality.length).some((x) => x.fieldPath === f)) &&
        tail.every((t, i) => idx.fields[equality.length + i].fieldPath === t.fieldPath && idx.fields[equality.length + i].order === t.order));
      expect(found, JSON.stringify(q)).toBe(true);
    }
    expect(composite).toBe(3);
    expect(config.fieldOverrides.some((o) => o.collectionGroup === HANDWRITTEN_INTAKE_COLLECTIONS.records && o.fieldPath === 'expireAt' && o.ttl === true)).toBe(true);
  });

  it('refuses undefined values, like Firestore does', async () => {
    const db = new HandwrittenIntakeFirestoreFixture();
    const store = new FirestoreHandwrittenIntakeStore(db);
    await expect(store.runInTransaction(async (tx) => tx.putRecord({ intakeId: 'hci-x', note: undefined }))).rejects.toThrow(/undefined/);
  });
});

describe('store selection', () => {
  it('uses Firestore when it is configured', async () => {
    const db = new HandwrittenIntakeFirestoreFixture();
    const store = await getProductionHandwrittenIntakeStore({ env: { NODE_ENV: 'production' }, getDb: () => db });
    expect(store).toBeInstanceOf(FirestoreHandwrittenIntakeStore);
  });

  it('never falls back to memory in production or preview', async () => {
    for (const env of [{ NODE_ENV: 'production' }, { VERCEL_ENV: 'production' }, { VERCEL_ENV: 'preview' }]) {
      await expect(getProductionHandwrittenIntakeStore({ env, getDb: () => null })).rejects.toBeInstanceOf(IntakeStoreError);
      await expect(getProductionHandwrittenIntakeStore({ env, getDb: () => { throw new Error('bad credentials'); } })).rejects.toMatchObject({ code: 'storage_unavailable' });
    }
  });

  it('uses one in-memory store per process in development', async () => {
    resetDevelopmentHandwrittenIntakeStoreForTests();
    const a = await getProductionHandwrittenIntakeStore({ env: { NODE_ENV: 'development' }, getDb: () => null });
    const b = await getProductionHandwrittenIntakeStore({ env: {}, getDb: async () => null });
    expect(a.mode).toBe('memory');
    expect(b).toBe(a);
    resetDevelopmentHandwrittenIntakeStoreForTests();
    expect(await getProductionHandwrittenIntakeStore({ env: {}, getDb: () => null })).not.toBe(a);
    resetDevelopmentHandwrittenIntakeStoreForTests();
  });
});
