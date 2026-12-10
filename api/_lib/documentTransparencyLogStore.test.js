// @vitest-environment node
/**
 * Document transparency log store (#2757): one contract for the memory store and the
 * Firestore store (against a transactional fake), Firestore specifics, index coverage and
 * store selection. Records are SYNTHETIC.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  DOCUMENT_LOG_COLLECTIONS,
  FirestoreDocumentLogStore,
  LogStoreError,
  createMemoryDocumentLogStore,
  getProductionDocumentLogStore,
  resetDevelopmentDocumentLogStoreForTests,
} from './documentTransparencyLogStore.js';
import { DocumentLogFirestoreFixture } from '../../tests/helpers/documentLogFirestore.js';

const record = (seq, issuerId = 'demo-municipal-office-a') => ({
  seq,
  entry: { type: 'issue', docHash: seq.toString(16).padStart(64, '0'), issuer: issuerId, issuedAt: 1000 + seq },
  by: 'act-000000000000000000000001',
  loggedAt: 2000 + seq,
  leafHash: `leaf${seq}`.padEnd(64, '0'),
  issuerId,
});
const checkpoint = (size, at, rootHash = 'a'.repeat(64)) => ({ head: { logId: 'civic-doc-log-dev', size, rootHash, at, keyId: 'synthetic-key-1' }, signature: 'ab'.repeat(64) });

const makers = {
  memory: () => ({ store: createMemoryDocumentLogStore(), db: null }),
  firestore: () => {
    const db = new DocumentLogFirestoreFixture();
    return { store: new FirestoreDocumentLogStore(db), db };
  },
};

for (const [name, make] of Object.entries(makers)) {
  describe(`document log store contract (${name})`, () => {
    let store;
    beforeEach(() => {
      ({ store } = make());
    });

    it('appends only at the next sequence number', async () => {
      expect(await store.getMeta()).toEqual({ size: 0, checkpointCount: 0 });
      await store.appendRecord(record(0));
      await store.appendRecord(record(1, 'demo-revenue-office-b'));
      await expect(store.appendRecord(record(1))).rejects.toMatchObject({ code: 'conflict' });
      await expect(store.appendRecord(record(5))).rejects.toMatchObject({ code: 'conflict' });
      await expect(store.appendRecord({ ...record(2), issuerId: undefined })).rejects.toMatchObject({ code: 'bad_record' });
      expect(await store.getMeta()).toEqual({ size: 2, checkpointCount: 0 });
      expect((await store.readRecords(0, 10)).map((r) => r.seq)).toEqual([0, 1]);
      expect((await store.readRecords(1, 10)).map((r) => r.seq)).toEqual([1]);
    });

    it('lists newest first, by issuer and before a sequence number', async () => {
      for (let i = 0; i < 5; i += 1) await store.appendRecord(record(i, i % 2 ? 'demo-revenue-office-b' : 'demo-municipal-office-a'));
      expect((await store.listRecords({ limit: 3 })).map((r) => r.seq)).toEqual([4, 3, 2]);
      expect((await store.listRecords({ issuerId: 'demo-revenue-office-b' })).map((r) => r.seq)).toEqual([3, 1]);
      expect((await store.listRecords({ issuerId: 'demo-municipal-office-a', before: 4 })).map((r) => r.seq)).toEqual([2, 0]);
    });

    it('keeps signed heads in order and refuses one that goes back in size or time', async () => {
      expect(await store.latestCheckpoint()).toBeNull();
      expect(await store.appendCheckpoint(checkpoint(2, 100))).toEqual({ stored: true, index: 0 });
      expect(await store.appendCheckpoint(checkpoint(3, 200))).toEqual({ stored: true, index: 1 });
      const back = await store.appendCheckpoint(checkpoint(1, 300));
      expect(back.stored).toBe(false);
      expect(back.latest.head.size).toBe(3);
      expect((await store.appendCheckpoint(checkpoint(3, 150))).stored).toBe(false);
      await expect(store.appendCheckpoint({ head: { size: 1 } })).rejects.toMatchObject({ code: 'bad_checkpoint' });
      expect((await store.latestCheckpoint()).head).toMatchObject({ size: 3, at: 200 });
      expect((await store.listCheckpoints(1, 10)).map((c) => c.index)).toEqual([1]);
      expect((await store.getMeta()).checkpointCount).toBe(2);
    });

    it('keeps the audit trail newest first', async () => {
      for (let i = 0; i < 3; i += 1) await store.appendAudit({ id: `aud-${i}`, at: 10 + i, actorRef: null, role: 'issuer', action: 'issue', outcome: 'ok', code: null, seq: i });
      expect((await store.listAudit({ limit: 2 })).map((a) => a.id)).toEqual(['aud-2', 'aud-1']);
    });
  });
}

describe('Firestore specifics', () => {
  it('writes nothing when a transaction fails, and a retry succeeds', async () => {
    const { store, db } = makers.firestore();
    db.failNext = true;
    await expect(store.appendRecord(record(0))).rejects.toThrow('injected storage failure');
    expect(db.rows(DOCUMENT_LOG_COLLECTIONS.entries)).toEqual([]);
    await store.appendRecord(record(0));
    expect(db.rows(DOCUMENT_LOG_COLLECTIONS.entries)).toHaveLength(1);
  });

  it('lets exactly one of two concurrent writers take a sequence number', async () => {
    const { db } = makers.firestore();
    const a = new FirestoreDocumentLogStore(db);
    const b = new FirestoreDocumentLogStore(db);
    const results = await Promise.allSettled([a.appendRecord(record(0)), b.appendRecord({ ...record(0), by: 'act-000000000000000000000002' })]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected').reason).toBeInstanceOf(LogStoreError);
    expect(db.rows(DOCUMENT_LOG_COLLECTIONS.entries)).toHaveLength(1);
  });

  it('runs only queries that have an index (composite ones listed in firestore.indexes.json)', async () => {
    const { store, db } = makers.firestore();
    for (let i = 0; i < 3; i += 1) await store.appendRecord(record(i));
    await store.readRecords(0, 10);
    await store.listRecords({});
    await store.listRecords({ issuerId: 'demo-municipal-office-a', before: 2 });
    await store.listCheckpoints(0, 10);
    await store.listAudit({});
    const composite = db.queries.filter((q) => q.filters.some((f) => f.endsWith('==')));
    expect(composite.map((q) => `${q.collection}|${q.filters.join(',')}|${q.order}`)).toEqual(['documentLogEntries|issuerId==,seq<|seq:desc']);
    const indexes = JSON.parse(readFileSync(new URL('../../firebase/firestore.indexes.json', import.meta.url), 'utf8')).indexes;
    const entryIndex = indexes.find((ix) => ix.collectionGroup === 'documentLogEntries');
    expect(entryIndex.fields).toEqual([{ fieldPath: 'issuerId', order: 'ASCENDING' }, { fieldPath: 'seq', order: 'DESCENDING' }]);
  });

  it('keeps the collections server-only in the rules', () => {
    const rules = readFileSync(new URL('../../firebase/firestore.rules', import.meta.url), 'utf8');
    for (const name of Object.values(DOCUMENT_LOG_COLLECTIONS)) {
      expect(rules).toMatch(new RegExp(`match /${name}/\\{\\w+\\} \\{\\s*allow read, write: if false;`));
    }
  });
});

describe('store selection', () => {
  beforeEach(() => resetDevelopmentDocumentLogStoreForTests());

  it('uses Firestore when configured, refuses to fall back to memory when deployed, and shares one memory store in development', async () => {
    const db = new DocumentLogFirestoreFixture();
    expect((await getProductionDocumentLogStore({ env: { NODE_ENV: 'production' }, getDb: async () => db })).mode).toBe('firestore');
    for (const env of [{ NODE_ENV: 'production' }, { VERCEL_ENV: 'preview' }, { VERCEL_ENV: 'production' }]) {
      await expect(getProductionDocumentLogStore({ env, getDb: async () => null })).rejects.toMatchObject({ code: 'storage_unavailable' });
    }
    await expect(getProductionDocumentLogStore({ env: { NODE_ENV: 'production' }, getDb: async () => { throw new Error('bad credentials'); } })).rejects.toMatchObject({ code: 'storage_unavailable' });
    const dev = await getProductionDocumentLogStore({ env: { NODE_ENV: 'development' }, getDb: async () => null });
    expect(dev.mode).toBe('memory');
    expect(await getProductionDocumentLogStore({ env: {}, getDb: async () => null })).toBe(dev);
  });
});
