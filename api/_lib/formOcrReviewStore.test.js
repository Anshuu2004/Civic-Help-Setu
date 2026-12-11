/**
 * Store contract tests for the government-form OCR review workflow (#2755). The same
 * contract runs on the in-memory store and on FirestoreFormOcrReviewStore over a
 * transactional Firestore double (tests/helpers/formOcrReviewFirestore.js). Also checks that
 * every query has an index and that production never falls back to memory. SYNTHETIC data.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FORM_OCR_REVIEW_COLLECTIONS,
  FirestoreFormOcrReviewStore,
  createMemoryFormOcrReviewStore,
  getProductionFormOcrReviewStore,
  resetDevelopmentFormOcrReviewStoreForTests,
} from './formOcrReviewStore.js';
import { verifyAuditEntries } from '../../src/services/formOcrReviewWorkflow.js';
import { FormReviewFirestoreFixture } from '../../tests/helpers/formOcrReviewFirestore.js';

const record = (id, over = {}) => ({
  submissionId: id,
  formId: 'certificate-application',
  status: 'submitted',
  jurisdictionKey: 'in-dl',
  ownerRef: 'act-owner-a',
  receiptHash: null,
  sealed: { alg: 'test', data: '{}' },
  submittedAtMs: 1000,
  updatedAtMs: 1000,
  expiresAtMs: 50000,
  history: [],
  ...over,
});

const stores = {
  memory: () => ({ store: createMemoryFormOcrReviewStore() }),
  firestore: () => {
    const db = new FormReviewFirestoreFixture();
    return { store: new FirestoreFormOcrReviewStore(db), db };
  },
};

for (const [name, make] of Object.entries(stores)) {
  describe(`form OCR review store contract: ${name}`, () => {
    it('writes a submission and its audit entry together, and reads it back unchanged', async () => {
      const { store } = make();
      await store.runInTransaction(async (tx) => {
        expect(await tx.getSubmission('fsr-a')).toBeNull();
        tx.putSubmission(record('fsr-a'));
        expect((await tx.getSubmission('fsr-a')).status).toBe('submitted');
        tx.appendAudit({ type: 'submitted', submissionId: 'fsr-a', atMs: 1000 });
      });
      expect(await store.getSubmission('fsr-a')).toEqual(record('fsr-a'));
      const audit = await store.listAudit();
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ seq: 1, type: 'submitted', prevHash: '0'.repeat(64) });
    });

    it('commits nothing when the work fails or the audit entry is refused', async () => {
      const { store } = make();
      await expect(store.runInTransaction(async (tx) => {
        tx.putSubmission(record('fsr-b'));
        throw new Error('boom');
      })).rejects.toThrow('boom');
      await expect(store.runInTransaction(async (tx) => {
        tx.putSubmission(record('fsr-b'));
        tx.appendAudit({ type: 'submitted', applicantName: 'not allowed' });
      })).rejects.toThrow(/not allowed/);
      expect(await store.getSubmission('fsr-b')).toBeNull();
      expect(await store.listAudit()).toEqual([]);
    });

    it('deletes a submission in a transaction and keeps one audit chain', async () => {
      const { store } = make();
      await store.runInTransaction(async (tx) => {
        tx.putSubmission(record('fsr-c'));
        tx.appendAudit({ type: 'submitted', submissionId: 'fsr-c' });
      });
      await store.runInTransaction(async (tx) => {
        await tx.getSubmission('fsr-c');
        tx.deleteSubmission('fsr-c');
        tx.appendAudit({ type: 'deleted_by_applicant', submissionId: 'fsr-c' });
      });
      expect(await store.getSubmission('fsr-c')).toBeNull();
      const audit = await store.listAudit();
      expect(audit.map((e) => e.seq)).toEqual([1, 2]);
      expect(verifyAuditEntries(audit).ok).toBe(true);
    });

    it('lists by owner, by queue filters, by receipt hash and by expiry', async () => {
      const { store } = make();
      await store.runInTransaction(async (tx) => {
        tx.putSubmission(record('fsr-1', { submittedAtMs: 1, updatedAtMs: 5, expiresAtMs: 300 }));
        tx.putSubmission(record('fsr-2', { submittedAtMs: 2, updatedAtMs: 4, status: 'in_review', expiresAtMs: 100 }));
        tx.putSubmission(record('fsr-3', { submittedAtMs: 3, updatedAtMs: 3, jurisdictionKey: 'in-ka', ownerRef: null, receiptHash: 'h-3', expiresAtMs: 200 }));
      });
      expect((await store.listByOwner('act-owner-a')).map((r) => r.submissionId)).toEqual(['fsr-2', 'fsr-1']);
      expect((await store.listQueue({ jurisdictionKey: 'in-dl' })).map((r) => r.submissionId)).toEqual(['fsr-1', 'fsr-2']);
      expect((await store.listQueue({ jurisdictionKey: 'in-dl', status: 'in_review' })).map((r) => r.submissionId)).toEqual(['fsr-2']);
      expect((await store.listQueue({ status: 'submitted' })).map((r) => r.submissionId)).toEqual(['fsr-1', 'fsr-3']);
      expect((await store.listQueue({})).length).toBe(3);
      expect((await store.findByReceiptHash('h-3')).submissionId).toBe('fsr-3');
      expect(await store.findByReceiptHash('nope')).toBeNull();
      expect(await store.findByReceiptHash(null)).toBeNull();
      expect((await store.listExpired(250)).map((r) => r.submissionId)).toEqual(['fsr-2', 'fsr-3']);
      expect((await store.listExpired(250, { limit: 1 })).map((r) => r.submissionId)).toEqual(['fsr-2']);
    });
  });
}

describe('Firestore specifics', () => {
  it('stores a TTL timestamp for the Firestore TTL policy and drops it on read', async () => {
    const { store, db } = stores.firestore();
    await store.runInTransaction(async (tx) => { tx.putSubmission(record('fsr-t', { expiresAtMs: 86400000 })); });
    const raw = db.rows(FORM_OCR_REVIEW_COLLECTIONS.submissions)[0];
    expect(raw.expiresAt).toBeInstanceOf(Date);
    expect(raw.expiresAt.getTime()).toBe(86400000);
    expect((await store.getSubmission('fsr-t')).expiresAt).toBeUndefined();
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.meta)).toEqual([]);
  });

  it('a failed commit writes nothing and can be retried', async () => {
    const { store, db } = stores.firestore();
    db.failNext = true;
    const work = async (tx) => {
      tx.putSubmission(record('fsr-r'));
      tx.appendAudit({ type: 'submitted', submissionId: 'fsr-r' });
    };
    await expect(store.runInTransaction(work)).rejects.toThrow('injected');
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.submissions)).toEqual([]);
    await store.runInTransaction(work);
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.audit)).toHaveLength(1);
    expect(db.rows(FORM_OCR_REVIEW_COLLECTIONS.meta)[0].seq).toBe(1);
  });

  it('has a composite index for every query the store runs', async () => {
    const { store, db } = stores.firestore();
    await store.listByOwner('act-x');
    await store.listQueue({ jurisdictionKey: 'in-dl' });
    await store.listQueue({ jurisdictionKey: 'in-dl', status: 'submitted' });
    await store.listQueue({ status: 'submitted' });
    await store.listQueue({});
    await store.listExpired(1);
    await store.findByReceiptHash('h');
    await store.listAudit();
    const indexes = JSON.parse(readFileSync(new URL('../../firebase/firestore.indexes.json', import.meta.url), 'utf8'));
    for (const q of db.queries) {
      const equality = q.filters.filter((f) => f.endsWith('==')).map((f) => f.slice(0, -2));
      const needsComposite = equality.length > 0 && q.order && !equality.includes(q.order);
      if (!needsComposite) continue; // single-field indexes are automatic
      const found = indexes.indexes.some((ix) => ix.collectionGroup === q.collection
        && ix.fields.length === equality.length + 1
        && equality.every((f, i) => ix.fields[i].fieldPath === f && ix.fields[i].order === 'ASCENDING')
        && ix.fields[equality.length].fieldPath === q.order
        && ix.fields[equality.length].order === (q.direction === 'desc' ? 'DESCENDING' : 'ASCENDING'));
      expect(found, `index for ${q.collection} ${equality.join(',')} by ${q.order}`).toBe(true);
    }
    const ttl = indexes.fieldOverrides.find((o) => o.collectionGroup === FORM_OCR_REVIEW_COLLECTIONS.submissions);
    expect(ttl).toMatchObject({ fieldPath: 'expiresAt', ttl: true });
  });
});

describe('store selection', () => {
  it('uses Firestore when configured, refuses memory in production and preview, and uses memory in development', async () => {
    resetDevelopmentFormOcrReviewStoreForTests();
    const db = new FormReviewFirestoreFixture();
    expect((await getProductionFormOcrReviewStore({ env: { NODE_ENV: 'production' }, getDb: async () => db })).mode).toBe('firestore');
    await expect(getProductionFormOcrReviewStore({ env: { NODE_ENV: 'production' }, getDb: async () => null })).rejects.toMatchObject({ code: 'storage_unavailable' });
    await expect(getProductionFormOcrReviewStore({ env: { VERCEL_ENV: 'preview' }, getDb: async () => { throw new Error('x'); } })).rejects.toMatchObject({ code: 'storage_unavailable' });
    const dev = await getProductionFormOcrReviewStore({ env: { NODE_ENV: 'development' }, getDb: async () => null });
    expect(dev.mode).toBe('memory');
    expect(await getProductionFormOcrReviewStore({ env: {}, getDb: async () => null })).toBe(dev);
    resetDevelopmentFormOcrReviewStoreForTests();
  });
});
