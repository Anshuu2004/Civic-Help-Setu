import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  InMemoryStreetlightOutageStore,
  FirestoreStreetlightOutageStore,
  StreetlightStoreError,
  STREETLIGHT_COLLECTIONS,
  getProductionStreetlightOutageStore,
  resetStreetlightMemoryStoreForTests,
  slotChanges,
} from './streetlightOutageReportStore.js';
import {
  validateCitizenReport,
  assessCitizenReport,
  planIngest,
  verifyOutage,
  updateOutage,
  resolveOutage,
  verifyAuditEntries,
  OUTAGE_ID_RE,
} from '../../src/services/streetlightOutageWorkflow.js';
import { verifyAuditChain } from '../../src/services/streetlightOutageService.js';
import { DEMO_STREETLIGHT_JURISDICTIONS } from '../../src/data/streetlightOutageJurisdictions.js';
import { StreetlightFirestoreFixture } from '../../tests/helpers/streetlightFirestore.js';

// Synthetic fixtures only.
const J = DEMO_STREETLIGHT_JURISDICTIONS[0];
const NOW_MS = Date.parse('2026-12-08T18:30:00Z');
const NOW = new Date(NOW_MS).toISOString();
const later = (h) => new Date(NOW_MS + h * 3600000).toISOString();
const code = (c) => `SL-${c.repeat(4)}-EFGH-JKMN-PQRS`;
const pole = (id) => J.poles.find((p) => p.id === id);
const staff = { role: 'operator', actorRef: 'p-op000000000000000000000' };

function submit(store, { reportId = code('A'), poleId = 'DC-W1-001', bucket = 'p-r1', nowIso = NOW, payloadHash } = {}) {
  const loc = poleId ? { lat: pole(poleId).lat, lon: pole(poleId).lon } : { lat: 30.705, lon: 76.705 };
  const v = validateCitizenReport(
    { reportId, jurisdiction: 'demo-city', location: loc, observedAt: '2026-12-08T17:00:00Z', poleCode: poleId || undefined, declaredState: 'off' },
    { jurisdictions: [J], nowMs: NOW_MS },
  );
  const report = { ...v.report, reporterBucket: bucket };
  const assessment = assessCitizenReport(report, J);
  return store.ingestReport({
    jurisdiction: 'demo-city', reportId, payloadHash: payloadHash || `hash-${reportId}`, poleId: assessment.match.poleId || null, nowIso,
    plan: (candidates, id) => planIngest(candidates, { id, jurisdiction: J, report, assessment, nowIso, actorRef: bucket }),
  });
}
const act = (fn, input, nowIso = NOW) => (current) => fn(current, input, { ...staff, nowIso, poles: J.poles });

const makers = [
  ['in-memory', () => ({ store: new InMemoryStreetlightOutageStore(), db: null })],
  ['firestore', () => { const db = new StreetlightFirestoreFixture(); return { store: new FirestoreStreetlightOutageStore(db), db }; }],
];

describe.each(makers)('%s streetlight outage store', (_name, make) => {
  let store;
  beforeEach(() => { ({ store } = make()); });

  it('creates an outage, replays the same tracking code and refuses a reused code with another payload', async () => {
    const first = await submit(store);
    expect(first).toMatchObject({ ok: true, replay: false, merged: false });
    expect(first.outage.id).toMatch(OUTAGE_ID_RE);
    expect(first.outage).toMatchObject({ status: 'open_unconfirmed', poleId: 'DC-W1-001', stateKey: 'demo-city|open', version: 1 });
    const again = await submit(store);
    expect(again).toMatchObject({ ok: true, replay: true });
    expect(again.outage.id).toBe(first.outage.id);
    expect(await submit(store, { payloadHash: 'other' })).toEqual({ ok: false, code: 'idempotency_conflict' });
    expect(await store.getReceipt(code('A'))).toMatchObject({ outageId: first.outage.id, merged: false });
    expect(await store.getReceipt(code('Z'))).toBeNull();
  });

  it('merges a later report on the same pole into the open outage', async () => {
    const first = await submit(store);
    const second = await submit(store, { reportId: code('B'), bucket: 'p-r2', nowIso: later(30) });
    expect(second).toMatchObject({ ok: true, merged: true });
    expect(second.outage.id).toBe(first.outage.id);
    expect(second.outage.distinctReports).toBe(2);
    expect((await store.getReceipt(code('B'))).outageId).toBe(first.outage.id);
    expect(await store.listOutages({ jurisdiction: 'demo-city' })).toHaveLength(1);
  });

  it('frees the pole when the outage closes, so the next report opens a new outage', async () => {
    const first = await submit(store);
    expect((await store.mutateOutage(first.outage.id, act(verifyOutage, { decision: 'confirmed' }), { nowIso: NOW })).ok).toBe(true);
    const resolved = await store.mutateOutage(first.outage.id, act(resolveOutage, { note: 'Lamp replaced' }, later(2)), { nowIso: later(2) });
    expect(resolved.outage).toMatchObject({ status: 'resolved', stateKey: 'demo-city|closed', version: 3 });
    const next = await submit(store, { reportId: code('C'), nowIso: later(5) });
    expect(next.merged).toBe(false);
    expect(next.outage.id).not.toBe(first.outage.id);
  });

  it('refuses moving an outage onto a pole that already has an open outage', async () => {
    const a = await submit(store);
    const b = await submit(store, { reportId: code('B'), poleId: 'DC-W1-002' });
    const res = await store.mutateOutage(b.outage.id, act(updateOutage, { poleId: 'DC-W1-001' }), { nowIso: NOW });
    expect(res).toEqual({ ok: false, code: 'pole_has_open_outage' });
    expect((await store.getOutage(b.outage.id)).version).toBe(1);
    await store.mutateOutage(a.outage.id, act(verifyOutage, { decision: 'dismissed', note: 'Duplicate' }), { nowIso: NOW });
    const moved = await store.mutateOutage(b.outage.id, act(updateOutage, { poleId: 'DC-W1-001' }), { nowIso: NOW });
    expect(moved.outage.poleId).toBe('DC-W1-001');
    // DC-W1-002 is free again: a new report there opens a new outage.
    expect((await submit(store, { reportId: code('D'), poleId: 'DC-W1-002' })).merged).toBe(false);
    // And a report on DC-W1-001 now merges into the moved outage.
    expect((await submit(store, { reportId: code('E') })).outage.id).toBe(b.outage.id);
  });

  it('merges unmatched reports by distance and lists open and closed outages', async () => {
    const a = await submit(store, { poleId: null });
    expect(a.outage.openKey).toBe('demo-city|nopole');
    expect((await submit(store, { reportId: code('B'), poleId: null, bucket: 'p-r2' })).outage.id).toBe(a.outage.id);
    const b = await submit(store, { reportId: code('C'), poleId: 'DC-W2-001' });
    await store.mutateOutage(b.outage.id, act(verifyOutage, { decision: 'dismissed', note: 'Light was working' }), { nowIso: later(1) });
    expect((await store.listOutages({ jurisdiction: 'demo-city', state: 'open' })).map((o) => o.id)).toEqual([a.outage.id]);
    expect((await store.listOutages({ jurisdiction: 'demo-city', state: 'closed' })).map((o) => o.id)).toEqual([b.outage.id]);
    expect(await store.listOutages({ jurisdiction: 'other-city' })).toEqual([]);
  });

  it('returns rule errors without writing anything', async () => {
    const a = await submit(store);
    expect(await store.mutateOutage(a.outage.id, act(resolveOutage, {}), { nowIso: NOW })).toEqual({ ok: false, code: 'bad_state' });
    expect(await store.mutateOutage('slo-missing0-00000000', act(resolveOutage, {}), { nowIso: NOW })).toEqual({ ok: false, code: 'not_found' });
    expect((await store.getOutage(a.outage.id)).version).toBe(1);
    expect(await store.listAudit({ jurisdiction: 'demo-city' })).toHaveLength(1);
  });

  it('writes a hash-chained audit entry with each change, verifiable with the core service', async () => {
    const a = await submit(store);
    await submit(store, { reportId: code('B'), bucket: 'p-r2' });
    await store.mutateOutage(a.outage.id, act(verifyOutage, { decision: 'confirmed' }), { nowIso: NOW });
    const entries = await store.listAudit({ jurisdiction: 'demo-city', limit: 10 });
    expect(entries.map((e) => e.type)).toEqual(['outage.created', 'outage.report_merged', 'outage.verified']);
    expect(verifyAuditChain(entries).ok).toBe(true);
    expect(verifyAuditEntries((await store.listAudit({ jurisdiction: 'demo-city', limit: 2 })))).toMatchObject({ ok: true, complete: false });
    expect(entries.every((e) => /^p-/.test(e.actorId))).toBe(true);
    expect(JSON.stringify(entries)).not.toMatch(/note|Lamp/);
  });
});

describe('Firestore specifics', () => {
  it('keeps nothing when the transaction fails and data survives a new store instance', async () => {
    const db = new StreetlightFirestoreFixture();
    db.failNext = true;
    await expect(submit(new FirestoreStreetlightOutageStore(db))).rejects.toThrow(/injected/);
    expect(db.docs.size).toBe(0);
    const created = await submit(new FirestoreStreetlightOutageStore(db));
    const reopened = new FirestoreStreetlightOutageStore(db);
    expect((await reopened.getOutage(created.outage.id)).poleId).toBe('DC-W1-001');
    expect(db.count(STREETLIGHT_COLLECTIONS.outages)).toBe(1);
    expect(db.count(STREETLIGHT_COLLECTIONS.receipts)).toBe(1);
    expect(db.count(STREETLIGHT_COLLECTIONS.slots)).toBe(1);
  });

  it('serialises concurrent reports on one pole into a single outage', async () => {
    const db = new StreetlightFirestoreFixture();
    const [a, b] = await Promise.all([
      submit(new FirestoreStreetlightOutageStore(db)),
      submit(new FirestoreStreetlightOutageStore(db), { reportId: code('B'), bucket: 'p-r2' }),
    ]);
    expect(b.outage.id).toBe(a.outage.id);
    expect(db.count(STREETLIGHT_COLLECTIONS.outages)).toBe(1);
  });

  it('uses only the declared composite index for list queries', async () => {
    const db = new StreetlightFirestoreFixture();
    const store = new FirestoreStreetlightOutageStore(db);
    await store.listOutages({ jurisdiction: 'demo-city', state: 'open' });
    await store.listOutages({ jurisdiction: 'demo-city', state: 'closed' });
    expect(db.queryLog).toEqual([
      { path: 'streetlightOutages', filters: ['stateKey'], order: null },
      { path: 'streetlightOutages', filters: ['stateKey'], order: 'closedAtMs' },
    ]);
    const indexes = JSON.parse(readFileSync(new URL('../../firebase/firestore.indexes.json', import.meta.url), 'utf8')).indexes;
    expect(indexes).toContainEqual({
      collectionGroup: 'streetlightOutages',
      queryScope: 'COLLECTION',
      fields: [{ fieldPath: 'stateKey', order: 'ASCENDING' }, { fieldPath: 'closedAtMs', order: 'DESCENDING' }],
    });
  });
});

describe('store selection and slot rules', () => {
  beforeEach(() => resetStreetlightMemoryStoreForTests());

  it('uses Firestore when configured and fails closed otherwise unless memory is allowed', async () => {
    const db = new StreetlightFirestoreFixture();
    expect(await getProductionStreetlightOutageStore({ env: {}, getDb: async () => db })).toBeInstanceOf(FirestoreStreetlightOutageStore);
    await expect(getProductionStreetlightOutageStore({ env: {}, getDb: async () => null })).rejects.toBeInstanceOf(StreetlightStoreError);
    const mem = await getProductionStreetlightOutageStore({ env: { STREETLIGHT_ALLOW_MEMORY_STORE: 'true' }, getDb: async () => null });
    expect(mem).toBeInstanceOf(InMemoryStreetlightOutageStore);
    expect(mem.persistent).toBe(false);
    expect(await getProductionStreetlightOutageStore({ env: { STREETLIGHT_ALLOW_MEMORY_STORE: 'true' }, getDb: async () => null })).toBe(mem);
  });

  it('computes pole slot changes from status and pole', () => {
    const open = { jurisdiction: 'demo-city', poleId: 'P1', status: 'confirmed' };
    expect(slotChanges(open, { ...open, status: 'resolved' })).toEqual({ remove: 'demo-city|P1', add: null });
    expect(slotChanges(open, { ...open, poleId: 'P2' })).toEqual({ remove: 'demo-city|P1', add: 'demo-city|P2' });
    expect(slotChanges({ ...open, poleId: null }, open)).toEqual({ remove: null, add: 'demo-city|P1' });
    expect(slotChanges(open, open)).toEqual({ remove: null, add: null });
  });
});
