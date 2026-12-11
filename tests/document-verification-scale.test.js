// @vitest-environment node
/* global process */
/**
 * Scale checks for the document verification workflow (#2757).
 * A synthetic log of N records (DOC_LOG_SCALE_N, default 5000) is loaded into storage and
 * the bounds that matter in production are checked: rebuild cost, incremental reads, proof
 * sizes, bounded lookups, bounded export pages and mirror sync. Every record is SYNTHETIC.
 *
 *   DOC_LOG_SCALE_N=100000 npx vitest run tests/document-verification-scale.test.js
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { createHash } from 'node:crypto';
import {
  DEFAULT_CONFIG,
  createKeyring,
  createTransparencyLog,
  generateEd25519Key,
  verifyConsistency,
  verifyProofBundle,
} from '../src/services/documentTransparencyLogService.js';
import {
  LOOKUP_PREFIX_LENGTH,
  MAX_EXPORT_PAGE,
  MAX_LOOKUP_BUNDLES,
  createDocumentVerificationWorkflow,
  openStoredLog,
  pseudonymousActorRef,
  syncMirrorFromPrimary,
} from '../src/services/documentVerificationWorkflow.js';
import { createMemoryDocumentLogStore } from '../src/services/documentTransparencyLogMemoryStore.js';

// One below the core's cap (DEFAULT_CONFIG.maxEntries) so the test can still add a record.
const N = Math.min(DEFAULT_CONFIG.maxEntries - 1, Math.max(64, Number(process.env.DOC_LOG_SCALE_N) || 5000));
const TIMEOUT = Math.max(120000, N * 5);
const LOG_ID = 'civic-doc-log-dev';
const T0 = Date.parse('2026-01-01T00:00:00Z');
const SALT = 'synthetic-scale-salt-0123456789';
const docHash = (i) => createHash('sha256').update(`synthetic-document-${i}`).digest('hex');
const log2 = Math.ceil(Math.log2(N + 1));

const OFFICES = [
  { ref: pseudonymousActorRef('user_scale_a', SALT), issuerId: 'demo-municipal-office-a', docType: 'birth_certificate' },
  { ref: pseudonymousActorRef('user_scale_b', SALT), issuerId: 'demo-revenue-office-b', docType: 'income_certificate' },
];
const ADMIN_REF = pseudonymousActorRef('user_scale_admin', SALT);

let store;
let expectedRoot;
let revokedSample;
let key;
let keyring;
let clock;

beforeAll(async () => {
  store = createMemoryDocumentLogStore();
  clock = T0;
  const core = createTransparencyLog({ logId: LOG_ID, now: () => clock });
  const issuerOf = new Map();
  let doc = 0;
  for (let seq = 0; seq < N; seq += 1) {
    clock += 1000;
    let actor;
    let entry;
    if (seq % 20 === 19) {
      const target = docHash(doc - 7);
      actor = { id: ADMIN_REF, role: 'admin' };
      entry = { type: 'revoke', docHash: target, reasonCode: 'issued_in_error', reasonText: 'Synthetic revocation.' };
      revokedSample = target;
    } else {
      const office = OFFICES[doc % 2];
      const h = docHash(doc);
      doc += 1;
      actor = { id: office.ref, role: 'issuer', issuerId: office.issuerId };
      entry = { type: 'issue', docHash: h, issuer: office.issuerId, issuedAt: clock - 86400000, docType: office.docType };
      issuerOf.set(h, office.issuerId);
    }
    const out = core.append(actor, entry);
    const view = core.entry(out.seq);
    await store.appendRecord({ seq: view.seq, entry: view.entry, by: view.by, loggedAt: view.loggedAt, leafHash: view.leafHash, issuerId: issuerOf.get(entry.docHash) });
  }
  expectedRoot = core.treeHead(N).rootHash;
  key = await generateEd25519Key('synthetic-scale-key');
  keyring = createKeyring([{ keyId: key.keyId, publicKeyHex: key.publicKeyHex, validFrom: '2025-01-01T00:00:00Z' }]);
}, TIMEOUT);

describe(`document verification log at N=${N}`, () => {
  it('rebuilds from storage in pages, then reads only the records added since', async () => {
    let rowsRead = 0;
    let pages = 0;
    const counting = { ...store, readRecords: async (from, limit) => { pages += 1; const rows = await store.readRecords(from, limit); rowsRead += rows.length; return rows; } };
    const started = performance.now();
    const c = await openStoredLog(counting, { logId: LOG_ID, pageSize: 1000 });
    const rebuildMs = performance.now() - started;
    expect(c.log.size()).toBe(N);
    expect(c.log.treeHead(N).rootHash).toBe(expectedRoot);
    expect(rowsRead).toBe(N);
    expect(pages).toBe(Math.ceil(N / 1000));
    expect(rebuildMs).toBeLessThan(TIMEOUT);

    // Another server instance writes; this one then reads just that record.
    const wf = createDocumentVerificationWorkflow({ store, signer: key.signer, keyring, nowMs: () => clock });
    clock += 1000;
    const added = await wf.issue({ ref: OFFICES[0].ref, role: 'issuer', issuerId: OFFICES[0].issuerId }, { docHash: docHash(N * 2), docType: 'birth_certificate', nonceAttested: true });
    expect(added).toMatchObject({ ok: true, duplicate: false, record: { seq: N } });
    rowsRead = 0;
    const again = await openStoredLog(counting, { logId: LOG_ID });
    expect(rowsRead).toBe(1);
    expect(again.log.size()).toBe(N + 1);

    const duplicate = await wf.issue({ ref: OFFICES[0].ref, role: 'issuer', issuerId: OFFICES[0].issuerId }, { docHash: docHash(0), docType: 'birth_certificate', nonceAttested: true });
    expect(duplicate).toMatchObject({ ok: true, duplicate: true, record: { seq: 0 } });
  }, TIMEOUT);

  it('keeps lookups bounded and inclusion proofs logarithmic', async () => {
    const wf = createDocumentVerificationWorkflow({ store, signer: key.signer, keyring, nowMs: () => clock });
    const head = await wf.signedHead();
    expect(head.ok).toBe(true);
    const size = head.signedHead.head.size;
    let largestBucket = 0;
    for (const i of [0, 1, 2, 3, Math.floor(N / 3), Math.floor(N / 2), Math.floor(N * 0.9)]) {
      const h = docHash(i);
      const res = await wf.lookup(h.slice(0, LOOKUP_PREFIX_LENGTH));
      expect(res.ok).toBe(true);
      expect(res.bundles.length).toBeLessThanOrEqual(MAX_LOOKUP_BUNDLES);
      largestBucket = Math.max(largestBucket, res.bundles.length);
      const bundle = res.bundles.find((b) => b.docHash === h);
      for (const item of bundle.items) expect(item.proof.path.length).toBeLessThanOrEqual(log2);
      const result = await verifyProofBundle({ docHash: h }, bundle, res.signedHead, keyring, { now: clock });
      expect(['valid', 'revoked']).toContain(result.status);
    }
    expect(largestBucket).toBeLessThanOrEqual(MAX_LOOKUP_BUNDLES);
    const revoked = await wf.lookup(revokedSample.slice(0, LOOKUP_PREFIX_LENGTH));
    const bundle = revoked.bundles.find((b) => b.docHash === revokedSample);
    expect(await verifyProofBundle({ docHash: revokedSample }, bundle, revoked.signedHead, keyring, { now: clock })).toMatchObject({ status: 'revoked' });
    expect(size).toBeGreaterThanOrEqual(N);
  }, TIMEOUT);

  it('keeps consistency proofs logarithmic and export pages bounded', async () => {
    const wf = createDocumentVerificationWorkflow({ store, signer: key.signer, keyring, nowMs: () => clock });
    const head = (await wf.signedHead()).signedHead.head;
    const c = await openStoredLog(store, { logId: LOG_ID });
    for (const from of [1, 7, Math.floor(N / 3), Math.floor(N / 2), head.size - 1]) {
      const proof = await wf.consistency(from, head.size);
      expect(proof.ok).toBe(true);
      expect(proof.path.length).toBeLessThanOrEqual(2 * log2);
      expect(verifyConsistency(from, head.size, c.log.treeHead(from).rootHash, head.rootHash, proof.path)).toBe(true);
    }
    const page = await wf.exportPage(0, 100000);
    expect(page.entries.length).toBe(Math.min(MAX_EXPORT_PAGE, head.size));
    expect(JSON.stringify(page.entries)).not.toMatch(/user_scale/);
  }, TIMEOUT);

  it('syncs a read-only mirror of the whole log in bounded pages and matches the signed root', async () => {
    const wf = createDocumentVerificationWorkflow({ store, signer: key.signer, keyring, nowMs: () => clock });
    const head = (await wf.signedHead()).signedHead.head;
    const mirrorStore = createMemoryDocumentLogStore();
    let entryPages = 0;
    const synced = await syncMirrorFromPrimary({
      store: mirrorStore,
      logId: LOG_ID,
      keyring,
      pageSize: MAX_EXPORT_PAGE,
      fetchCheckpoints: (from, limit) => wf.checkpointsPage(from, limit),
      fetchEntries: (from, limit) => { entryPages += 1; return wf.exportPage(from, limit); },
      nowMs: () => clock,
    });
    expect(synced).toMatchObject({ ok: true, size: head.size });
    expect(entryPages).toBe(Math.ceil(head.size / MAX_EXPORT_PAGE));
    const mirror = createDocumentVerificationWorkflow({ store: mirrorStore, keyring, readOnly: true, nowMs: () => clock });
    expect((await mirror.signedHead()).signedHead.head.rootHash).toBe(head.rootHash);
    expect(await syncMirrorFromPrimary({ store: mirrorStore, logId: LOG_ID, keyring, fetchCheckpoints: (f, l) => wf.checkpointsPage(f, l), fetchEntries: (f, l) => wf.exportPage(f, l), nowMs: () => clock })).toMatchObject({ ok: true, appendedEntries: 0 });
  }, TIMEOUT);
});
