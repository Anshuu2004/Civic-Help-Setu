import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ELIGIBILITY_POLICY_COLLECTIONS,
  FirestoreEligibilityPolicyStore,
  createMemoryPolicyStore,
  fromCaseDoc,
  fromVersionDoc,
  getProductionEligibilityPolicyStore,
  isDeployedEnv,
  resetDevelopmentEligibilityPolicyStoreForTests,
  toCaseDoc,
  toVersionDoc,
} from '../api/_lib/eligibilityPolicyStore.js';
import { canonicalAuditEntry, createEligibilityPolicyWorkflow } from '../src/services/eligibilityPolicyWorkflowService.js';
import { verifyAuditLog } from '../src/services/versionedEligibilityPolicyService.js';
import { PolicyFirestoreFixture } from './helpers/eligibilityPolicyFirestore.js';
import { ACTORS, KUSUM_OK, NOW, VISHWAKARMA_OK, publishAllOfficial } from './helpers/eligibilityPolicyTestKit.js';

const { author, approver, officerKa, officerKa2, citizen } = ACTORS;

const version = (service, v, extra = {}) => ({
  id: `${service}__v${v}`,
  service,
  version: v,
  status: 'draft',
  published: false,
  jurisdictionKey: 'national',
  authorRef: 'act-a',
  createdAtMs: v,
  updatedAtMs: v,
  ruleSet: { id: `${service}-rules`, version: v, rule: { all: [[1, [2, [3]]]] } },
  provenance: { kind: 'official', criteria: { x: { sourceUrl: 'https://example.gov.in' } } },
  reviews: [],
  ...extra,
});

const kase = (caseId, extra = {}) => ({
  caseId,
  citizenRef: 'act-c1',
  service: 'svc',
  state: 'Karnataka',
  jurisdictionKey: 'national',
  status: 'awaiting_decision',
  language: 'en',
  minimised: false,
  createdAtMs: 1,
  updatedAtMs: 1,
  expiresAtMs: 1000,
  evaluations: [{ outcome: 'needs_information', answers: { age: 30 } }],
  decision: null,
  decisionHistory: [],
  appeal: null,
  ...extra,
});

const STORES = {
  memory: () => ({ store: createMemoryPolicyStore(), db: null }),
  firestore: () => {
    const db = new PolicyFirestoreFixture();
    return { store: new FirestoreEligibilityPolicyStore(db), db };
  },
};

describe.each(Object.keys(STORES))('%s store contract', (kind) => {
  let store;
  let db;
  beforeEach(() => {
    ({ store, db } = STORES[kind]());
  });

  it('writes versions, cases, notifications and chained audit entries together', async () => {
    await store.runTransaction(async (tx) => {
      expect(await tx.getVersion('svc', 1)).toBeNull();
      tx.putVersion(version('svc', 1));
      tx.putServiceMeta({ service: 'svc', maxVersion: 1, updatedAtMs: 5 });
      tx.putCase(kase('case-1'));
      tx.putNotification({ id: 'n1', audienceRef: 'act-c1', createdAtMs: 2, expiresAtMs: 50, read: false });
      tx.appendAudit({ at: 1, type: 'one', actorId: 'act-a' });
      tx.appendAudit({ at: 2, type: 'two', actorId: 'act-a' });
    });
    await store.runTransaction(async (tx) => {
      tx.putVersion(version('svc', 2, { status: 'in_review' }));
      expect((await tx.listVersions('svc')).map((v) => v.version)).toEqual([1, 2]);
      tx.appendAudit({ at: 3, type: 'three', actorId: 'act-a' });
    });
    expect((await store.listVersions('svc')).map((v) => [v.version, v.status])).toEqual([[1, 'draft'], [2, 'in_review']]);
    expect((await store.getVersion('svc', 1)).ruleSet.rule).toEqual({ all: [[1, [2, [3]]]] });
    expect(await store.getServiceMeta('svc')).toMatchObject({ maxVersion: 1 });
    expect((await store.getCase('case-1')).evaluations[0].answers).toEqual({ age: 30 });
    const audit = await store.listAudit({ limit: 10 });
    expect(audit.map((e) => [e.seq, e.type])).toEqual([[1, 'one'], [2, 'two'], [3, 'three']]);
    expect(verifyAuditLog(audit.map(canonicalAuditEntry)).ok).toBe(true);
    expect((await store.listAudit({ limit: 2 })).map((e) => e.seq)).toEqual([2, 3]);
  });

  it('keeps nothing of a transaction that throws', async () => {
    await expect(store.runTransaction(async (tx) => {
      tx.putCase(kase('case-x'));
      tx.appendAudit({ at: 1, type: 'lost', actorId: 'act-a' });
      throw new Error('stop');
    })).rejects.toThrow('stop');
    expect(await store.getCase('case-x')).toBeNull();
    expect(await store.listAudit()).toEqual([]);
  });

  it('lists cases and notifications by owner, area and status, newest first', async () => {
    await store.runTransaction(async (tx) => {
      tx.putCase(kase('case-a', { updatedAtMs: 10 }));
      tx.putCase(kase('case-b', { updatedAtMs: 30, status: 'decided' }));
      tx.putCase(kase('case-c', { updatedAtMs: 20, citizenRef: 'act-c2', state: 'Kerala' }));
      tx.putNotification({ id: 'n1', audienceRef: 'act-c1', createdAtMs: 1, expiresAtMs: 5 });
      tx.putNotification({ id: 'n2', audienceRole: 'officer', jurisdictionKey: 'Kerala', createdAtMs: 3, expiresAtMs: 50 });
      tx.putNotification({ id: 'n3', audienceRole: 'officer', jurisdictionKey: 'Karnataka', createdAtMs: 2, expiresAtMs: 50 });
    });
    expect((await store.listCases({ citizenRef: 'act-c1' })).map((c) => c.caseId)).toEqual(['case-b', 'case-a']);
    expect((await store.listCases({ state: 'Karnataka', status: 'awaiting_decision' })).map((c) => c.caseId)).toEqual(['case-a']);
    expect((await store.listCases({ status: 'awaiting_decision' })).map((c) => c.caseId)).toEqual(['case-c', 'case-a']);
    expect((await store.listNotifications({ audienceRef: 'act-c1' })).map((n) => n.id)).toEqual(['n1']);
    expect((await store.listNotifications({ audienceRole: 'officer' })).map((n) => n.id)).toEqual(['n2', 'n3']);
    expect((await store.listNotifications({ audienceRole: 'officer', jurisdictionKey: 'Karnataka' })).map((n) => n.id)).toEqual(['n3']);
    expect((await store.listExpired({ kind: 'notifications', nowMs: 10 })).map((n) => n.id)).toEqual(['n1']);
    expect((await store.listExpired({ kind: 'cases', nowMs: 2000 })).map((c) => c.caseId).sort()).toEqual(['case-a', 'case-b', 'case-c']);
    await store.runTransaction(async (tx) => {
      tx.deleteCase('case-a');
      tx.deleteNotification('n1');
    });
    expect(await store.getCase('case-a')).toBeNull();
    expect(await store.listNotifications({ audienceRef: 'act-c1' })).toEqual([]);
  });

  if (kind === 'firestore') {
    it('stores rule trees and case details as JSON text with query fields at the top level', async () => {
      await store.runTransaction(async (tx) => {
        tx.putVersion(version('svc', 1));
        tx.putCase(kase('case-1'));
      });
      const [row] = db.rows(ELIGIBILITY_POLICY_COLLECTIONS.versions);
      expect(typeof row.ruleSetJson).toBe('string');
      expect(row.ruleSet).toBeUndefined();
      expect(row).toMatchObject({ service: 'svc', version: 1, status: 'draft' });
      const [c] = db.rows(ELIGIBILITY_POLICY_COLLECTIONS.cases);
      expect(c).toMatchObject({ citizenRef: 'act-c1', state: 'Karnataka', status: 'awaiting_decision' });
      expect(JSON.parse(c.detailJson).evaluations[0].answers).toEqual({ age: 30 });
      expect(db.rows(ELIGIBILITY_POLICY_COLLECTIONS.meta)).toEqual([]);
    });

    it('fails the whole step when Firestore fails', async () => {
      db.failNext = true;
      await expect(store.runTransaction(async (tx) => tx.putCase(kase('case-1')))).rejects.toThrow('injected');
      expect(await store.getCase('case-1')).toBeNull();
    });
  }
});

describe('document mapping', () => {
  it('round-trips versions and cases', () => {
    const v = version('svc', 3, { approverRef: 'act-b', extraField: 'dropped' });
    const back = fromVersionDoc(toVersionDoc(v));
    expect(back).toMatchObject({ id: 'svc__v3', ruleSet: v.ruleSet, provenance: v.provenance, approverRef: 'act-b' });
    expect(back.extraField).toBeUndefined();
    const c = kase('case-9', { coreDecision: { decision: 'approved' } });
    expect(fromCaseDoc(toCaseDoc(c))).toMatchObject({ caseId: 'case-9', evaluations: c.evaluations, coreDecision: { decision: 'approved' } });
    expect(fromVersionDoc(null)).toBeNull();
    expect(fromCaseDoc(null)).toBeNull();
  });
});

describe('the workflow on the Firestore store', () => {
  it('runs the full flow; the audit chain verifies after Firestore reorders keys', async () => {
    const db = new PolicyFirestoreFixture();
    let t = NOW;
    const wf = createEligibilityPolicyWorkflow({ store: new FirestoreEligibilityPolicyStore(db), now: () => (t += 1000) });
    await publishAllOfficial(wf);
    const { case: c } = await wf.createCase(citizen, { service: 'pm-vishwakarma', state: 'Karnataka', answers: VISHWAKARMA_OK, evidence: ['aadhaar_card'] });
    await wf.recordDecision(officerKa, c.caseId, { decision: 'denied', reason: 'Trade could not be confirmed.' });
    await wf.appealCase(citizen, c.caseId, { reason: 'I have a letter from the guild.' });
    await wf.resolveAppeal(officerKa2, c.caseId, { outcome: 'overturned', reason: 'Guild letter accepted.' });
    await wf.createCase(citizen, { service: 'pm-kusum-component-b', state: 'Karnataka', answers: KUSUM_OK });
    await wf.rollbackVersion(approver, 'pm-vishwakarma', { toVersion: 1, effectiveFrom: '2026-12-10', reason: 'Re-issue version 1 with a new start.' });

    // A fresh workflow on the same data sees the same state (nothing is kept in memory).
    const wf2 = createEligibilityPolicyWorkflow({ store: new FirestoreEligibilityPolicyStore(db), now: () => (t += 1000) });
    expect((await wf2.getCase(citizen, c.caseId)).appeal.status).toBe('overturned');
    expect((await wf2.listPolicies(approver)).services.find((s) => s.service === 'pm-vishwakarma').versions.map((v) => v.version)).toEqual([1, 2]);
    const audit = await wf2.auditLog(approver, { limit: 500 });
    expect(audit.verification.ok).toBe(true);
    expect(audit.entries.length).toBe(db.rows(ELIGIBILITY_POLICY_COLLECTIONS.audit).length);
    expect(db.rows(ELIGIBILITY_POLICY_COLLECTIONS.meta)[0].seq).toBe(audit.entries.at(-1).seq);
    expect(await wf2.check({ service: 'pm-kusum-component-b', answers: KUSUM_OK })).toMatchObject({ stored: false });
    expect(await wf.listNotifications(author)).toBeTruthy();
  });

  it('has a composite index for every query with more than one field', async () => {
    const db = new PolicyFirestoreFixture();
    let t = NOW;
    const wf = createEligibilityPolicyWorkflow({ store: new FirestoreEligibilityPolicyStore(db), now: () => (t += 1000) });
    await publishAllOfficial(wf);
    const { case: c } = await wf.createCase(citizen, { service: 'pm-kusum-component-b', state: 'Karnataka', answers: KUSUM_OK });
    await wf.listMyCases(citizen);
    await wf.listCases(officerKa);
    await wf.listCases(ACTORS.officerKa.scope === '*' ? officerKa : { ...officerKa, scope: '*' });
    await wf.listNotifications(officerKa);
    await wf.listNotifications(author);
    await wf.listNotifications(citizen);
    await wf.getCase(citizen, c.caseId);
    await wf.runRetention(approver);
    await wf.auditLog(approver);

    const config = JSON.parse(readFileSync(new URL('../firebase/firestore.indexes.json', import.meta.url), 'utf8'));
    const known = new Set(config.indexes.map((ix) => `${ix.collectionGroup}|${ix.fields.map((f) => `${f.fieldPath}:${f.order === 'DESCENDING' ? 'desc' : 'asc'}`).join(',')}`));
    const needed = new Set();
    for (const q of db.queries) {
      const fields = q.filters.filter((f) => f.endsWith('==')).map((f) => `${f.slice(0, -2)}:asc`);
      const order = q.order ? q.order : null;
      const hasRange = q.filters.some((f) => f.endsWith('<='));
      if (hasRange || !order || fields.length === 0) continue; // single-field indexes are automatic
      needed.add(`${q.collection}|${[...fields, order].join(',')}`);
    }
    expect(needed.size).toBeGreaterThanOrEqual(4);
    for (const key of needed) expect(known.has(key), key).toBe(true);
  });
});

describe('store selection', () => {
  beforeEach(() => resetDevelopmentEligibilityPolicyStoreForTests());

  it('uses Firestore when it is configured', async () => {
    const store = await getProductionEligibilityPolicyStore({ env: { NODE_ENV: 'production' }, getDb: () => new PolicyFirestoreFixture() });
    expect(store.kind).toBe('firestore');
  });

  it('refuses to fall back to memory in production and preview', async () => {
    for (const env of [{ NODE_ENV: 'production' }, { VERCEL_ENV: 'preview' }, { VERCEL_ENV: 'production' }]) {
      expect(isDeployedEnv(env)).toBe(true);
      await expect(getProductionEligibilityPolicyStore({ env, getDb: () => null })).rejects.toMatchObject({ code: 'storage_unavailable' });
      await expect(getProductionEligibilityPolicyStore({ env, getDb: () => { throw new Error('bad key'); } })).rejects.toMatchObject({ code: 'storage_unavailable' });
    }
  });

  it('uses one memory store per process in development', async () => {
    const a = await getProductionEligibilityPolicyStore({ env: { NODE_ENV: 'development' }, getDb: () => null });
    const b = await getProductionEligibilityPolicyStore({ env: {}, getDb: () => null });
    expect(a.kind).toBe('memory');
    expect(a).toBe(b);
  });
});
