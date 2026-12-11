// @vitest-environment node
/**
 * Document verification workflow over the merged transparency-log core (#2757).
 * All offices, documents, accounts and keys are SYNTHETIC; keys are generated per run.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import {
  createKeyring,
  generateEd25519Key,
  verifyConsistency,
  verifyProofBundle,
} from './documentTransparencyLogService.js';
import {
  DocumentLogError,
  MAX_LOOKUP_BUNDLES,
  createDocumentVerificationWorkflow,
  findPersonalData,
  invalidateLogCache,
  openStoredLog,
  pseudonymousActorRef,
  resolveIssuerId,
  resolveLogRole,
  syncMirrorFromPrimary,
  validateIssuerRegistry,
} from './documentVerificationWorkflow.js';
import { compareTreeHeads } from './documentLogMonitor.js';
import { createMemoryDocumentLogStore } from './documentTransparencyLogMemoryStore.js';
import { DEMO_ISSUERS } from '../data/documentVerificationIssuers.js';
import { DOC_VERIFY_STRINGS } from '../data/documentVerificationStrings.js';

const T0 = Date.parse('2026-12-09T10:00:00Z');
const H = (n) => n.toString(16).padStart(2, '0').repeat(32);
const SALT = 'synthetic-test-salt-0123456789';
const actor = (id, role, issuerId = null) => ({ ref: pseudonymousActorRef(id, SALT), role, issuerId });
const ISSUER_A = actor('user_issuer_a', 'issuer', 'demo-municipal-office-a');
const ISSUER_B = actor('user_issuer_b', 'issuer', 'demo-revenue-office-b');
const SUSPENDED = actor('user_issuer_c', 'issuer', 'demo-closed-office-c');
const ADMIN = actor('user_log_admin', 'log_admin');
const AUDITOR = actor('user_auditor', 'auditor');
const issueBody = (docHash, docType = 'birth_certificate', extra = {}) => ({ docHash, docType, nonceAttested: true, issuedAt: '2026-12-01', ...extra });

let key;
let keyring;
beforeAll(async () => {
  key = await generateEd25519Key('synthetic-key-1');
  keyring = createKeyring([{ keyId: key.keyId, publicKeyHex: key.publicKeyHex, validFrom: T0 - 86400000 }]);
});

function setup(overrides = {}) {
  let now = T0;
  const store = overrides.store || createMemoryDocumentLogStore();
  const wf = createDocumentVerificationWorkflow({ store, signer: key.signer, keyring, nowMs: () => now, ...overrides });
  return { store, wf, advance: (ms) => { now += ms; }, now: () => now };
}

async function verifyThroughLookup(wf, docHash, now, options = {}) {
  const look = await wf.lookup(docHash.slice(0, 4));
  expect(look.ok).toBe(true);
  const bundle = look.bundles.find((b) => b.docHash === docHash) || { docHash, head: { ...look.signedHead.head }, items: [] };
  return verifyProofBundle({ docHash }, bundle, look.signedHead, keyring, { now, ...options });
}

describe('roles, actors and personal data', () => {
  it('takes the log role only from server metadata and makes app admins read-only auditors', () => {
    expect(resolveLogRole({ documentLogRole: 'Issuer' })).toBe('issuer');
    expect(resolveLogRole({ documentLogRole: 'log_admin' })).toBe('log_admin');
    expect(resolveLogRole({ documentLogRole: 'root' })).toBeNull();
    expect(resolveLogRole({}, 'admin')).toBe('auditor');
    expect(resolveLogRole(null, 'citizen')).toBeNull();
    expect(resolveIssuerId({ documentIssuerId: 'demo-municipal-office-a' })).toBe('demo-municipal-office-a');
    expect(resolveIssuerId({ documentIssuerId: 'bad id with spaces' })).toBeNull();
  });

  it('writes a stable salted reference, never the account id', () => {
    const ref = pseudonymousActorRef('user_2abc', SALT);
    expect(ref).toMatch(/^act-[0-9a-f]{24}$/);
    expect(ref).toBe(pseudonymousActorRef('user_2abc', SALT));
    expect(ref).not.toBe(pseudonymousActorRef('user_2abc', `${SALT}x`));
    expect(ref).not.toContain('user_2abc');
  });

  it('finds personal fields, document contents and personal text, but not fingerprints', () => {
    expect(findPersonalData({ docHash: '9876543210'.repeat(6) + 'abcd' })).toEqual([]);
    expect(findPersonalData({ holderName: 'X' })).toContain('field:holderName');
    expect(findPersonalData({ file: 'JVBERi0x' })).toContain('field:file');
    expect(findPersonalData({ meta: { Mobile: '1' } })).toContain('field:Mobile');
    expect(findPersonalData({ reasonText: 'call +91 98765 43210' })).toContain('reasonText:long_number');
    expect(findPersonalData({ reasonText: 'mail a.b@example.org' })).toContain('reasonText:email');
    expect(findPersonalData({ reasonText: 'PAN ABCDE1234F' })).toContain('reasonText:pan_like');
    expect(findPersonalData({ ref: '1234 5678 9012' })).toContain('ref:long_number');
    expect(findPersonalData({ reasonText: 'Issued with a wrong date on 2026-12-01.' })).toEqual([]);
  });
});

describe('issuer registry', () => {
  it('accepts the labelled synthetic list and refuses unsourced real issuers', () => {
    expect(validateIssuerRegistry(DEMO_ISSUERS).ok).toBe(true);
    const real = { id: 'some-office', name: 'Some Office', status: 'active', docTypes: ['birth_certificate'] };
    expect(validateIssuerRegistry([real]).errors).toContain('issuer[0]:official_source_required');
    expect(validateIssuerRegistry([{ ...real, source: { url: 'https://example.com/x', checkedOn: '2026-12-01', authority: 'X' } }]).ok).toBe(false);
    expect(validateIssuerRegistry([{ ...real, source: { url: 'https://office.example.gov.in/records', checkedOn: '2026-12-01', authority: 'X' } }]).ok).toBe(true);
    expect(validateIssuerRegistry([{ ...DEMO_ISSUERS[0], name: 'Office A' }]).errors).toContain('issuer[0]:synthetic_issuer_must_be_labelled');
    expect(validateIssuerRegistry([{ ...DEMO_ISSUERS[0], docTypes: ['passport'] }]).errors).toContain('issuer[0]:docTypes');
    expect(validateIssuerRegistry([DEMO_ISSUERS[0], DEMO_ISSUERS[0]]).errors).toContain('issuer[1]:duplicate_id');
    expect(validateIssuerRegistry([]).ok).toBe(false);
  });
});

describe('issue, revoke and replace through the core', () => {
  it('gives the citizen verifier valid, revoked, replaced and unknown results', async () => {
    const { wf, now } = setup();
    expect((await wf.issue(ISSUER_A, issueBody(H(1)))).ok).toBe(true);
    expect((await wf.issue(ISSUER_A, issueBody(H(2), 'trade_licence'))).ok).toBe(true);
    expect((await wf.issue(ISSUER_A, issueBody(H(3), 'property_tax_receipt'))).ok).toBe(true);
    const revoked = await wf.revoke(ISSUER_A, { docHash: H(2), reasonCode: 'issued_in_error', reasonText: 'Wrong date on the synthetic sample.' });
    expect(revoked).toMatchObject({ ok: true, checkpoint: 'signed' });
    expect((await wf.replace(ISSUER_A, { docHash: H(3), newDocHash: H(4), reasonCode: 'superseded', reasonText: 'Corrected copy.', nonceAttested: true })).ok).toBe(true);

    const valid = await verifyThroughLookup(wf, H(1), now());
    expect(valid).toMatchObject({ valid: true, status: 'valid', issuer: 'demo-municipal-office-a' });
    expect(await verifyThroughLookup(wf, H(2), now())).toMatchObject({ valid: false, status: 'revoked', reason: { code: 'issued_in_error' } });
    expect(await verifyThroughLookup(wf, H(3), now())).toMatchObject({ status: 'replaced', replacedBy: H(4) });
    expect(await verifyThroughLookup(wf, H(4), now())).toMatchObject({ valid: true, status: 'valid', issuer: 'demo-municipal-office-a' });
    const unknown = await verifyThroughLookup(wf, H(9), now());
    expect(unknown.status).toBe('unknown');
    expect(unknown.fallback).toMatch(/does not mean it is false/);
    expect(await verifyThroughLookup(wf, H(1), now() + 25 * 3600 * 1000)).toMatchObject({ valid: false, status: 'valid', reasons: ['stale_head'] });
  });

  it('enforces roles and ownership, and audits refusals without personal data', async () => {
    const { wf, store } = setup();
    await wf.issue(ISSUER_A, issueBody(H(1)));
    expect(await wf.revoke(ISSUER_B, { docHash: H(1), reasonCode: 'other', reasonText: 'Not mine.' })).toEqual({ ok: false, code: 'forbidden' });
    expect(await wf.issue(AUDITOR, issueBody(H(5)))).toEqual({ ok: false, code: 'forbidden' });
    expect(await wf.issue(ADMIN, issueBody(H(5)))).toEqual({ ok: false, code: 'forbidden' });
    expect(await wf.recordKeyRotation(ISSUER_A, { oldKeyId: 'a', newKeyId: 'b', newPublicKey: '00'.repeat(32) })).toEqual({ ok: false, code: 'forbidden' });
    expect(await wf.issue(ISSUER_A, issueBody(H(5), 'income_certificate'))).toMatchObject({ ok: false, code: 'invalid_entry', errors: ['docType'] });
    expect(await wf.issue(SUSPENDED, issueBody(H(5), 'residence_certificate'))).toEqual({ ok: false, code: 'issuer_suspended' });
    expect((await wf.revoke(ADMIN, { docHash: H(1), reasonCode: 'court_or_legal_order', reasonText: 'Order received by the office.' })).ok).toBe(true);
    const audit = await wf.auditLog(ADMIN);
    expect(audit.items.map((a) => `${a.action}:${a.outcome}:${a.code}`)).toEqual(expect.arrayContaining(['revoke:denied:forbidden', 'issue:denied:role_not_permitted', 'issue:denied:issuer_suspended', 'revoke:ok:null']));
    expect(JSON.stringify(audit.items)).not.toMatch(/user_/);
    expect(await wf.auditLog(ISSUER_A)).toEqual({ ok: false, code: 'forbidden' });
    expect((await store.listRecords()).length).toBe(2);
  });

  it('needs the nonce attestation, refuses unknown fields and personal data, and validates entries', async () => {
    const { wf, store } = setup();
    expect(await wf.issue(ISSUER_A, { docHash: H(1), docType: 'birth_certificate' })).toMatchObject({ code: 'invalid_entry', errors: ['nonceAttested'] });
    expect(await wf.issue(ISSUER_A, { ...issueBody(H(1)), holderPhone: 'x' })).toMatchObject({ code: 'invalid_entry' });
    expect(await wf.issue(ISSUER_A, { ...issueBody(H(1)), name: 'x' })).toEqual({ ok: false, code: 'personal_data_rejected' });
    expect(await wf.issue(ISSUER_A, issueBody('xyz'))).toMatchObject({ ok: false, code: 'invalid_entry', errors: ['docHash'] });
    expect(await wf.issue(ISSUER_A, issueBody(H(1), 'birth_certificate', { issuedAt: '2030-01-01' }))).toMatchObject({ ok: false, code: 'future_timestamp' });
    expect(await wf.issue(ISSUER_A, issueBody(H(1), 'birth_certificate', { ref: '9876543210' }))).toEqual({ ok: false, code: 'personal_data_rejected' });
    expect(await wf.revoke(ISSUER_A, { docHash: H(1), reasonCode: 'other', reasonText: 'x' })).toMatchObject({ ok: false, code: 'unknown_document' });
    expect(await wf.issue(ISSUER_A, { ...issueBody(H(1)), docType: { nested: true } })).toMatchObject({ code: 'invalid_entry' });
    expect((await store.getMeta()).size).toBe(0);
  });

  it('treats a retried request as a duplicate and a different issuer as a conflict', async () => {
    const { wf, store } = setup();
    const first = await wf.issue(ISSUER_A, issueBody(H(1)));
    const again = await wf.issue(ISSUER_A, issueBody(H(1)));
    expect(again).toMatchObject({ ok: true, duplicate: true, record: { seq: first.record.seq } });
    expect(await wf.issue(ISSUER_B, issueBody(H(1), 'income_certificate'))).toMatchObject({ ok: false, code: 'already_issued' });
    const reason = { docHash: H(1), reasonCode: 'holder_request', reasonText: 'Requested at the counter.' };
    expect((await wf.revoke(ISSUER_A, reason)).duplicate).toBe(false);
    expect((await wf.revoke(ISSUER_A, reason)).duplicate).toBe(true);
    expect(await wf.revoke(ISSUER_A, { ...reason, reasonCode: 'other' })).toMatchObject({ ok: false, code: 'bad_state' });
    expect((await store.getMeta()).size).toBe(2);
  });

  it('refuses writes without a signing key, for synthetic offices when not allowed, and on a mirror', async () => {
    expect(await setup({ signer: null }).wf.issue(ISSUER_A, issueBody(H(1)))).toEqual({ ok: false, code: 'signing_unavailable' });
    expect(await setup({ allowSyntheticIssuers: false }).wf.issue(ISSUER_A, issueBody(H(1)))).toEqual({ ok: false, code: 'synthetic_issuer_not_allowed' });
    expect(await setup({ readOnly: true }).wf.revoke(ADMIN, { docHash: H(1), reasonCode: 'other', reasonText: 'x' })).toEqual({ ok: false, code: 'read_only_mirror' });
    expect(await setup().wf.listRecords({ ...ISSUER_A, issuerId: null })).toEqual({ ok: false, code: 'issuer_not_registered' });
  });

  it('records a key rotation only for a key already in the published keyring', async () => {
    const next = await generateEd25519Key('synthetic-key-2');
    const ring = createKeyring([
      { keyId: key.keyId, publicKeyHex: key.publicKeyHex, validFrom: T0 - 86400000 },
      { keyId: next.keyId, publicKeyHex: next.publicKeyHex, validFrom: T0 + 3600000 },
    ]);
    const { wf } = setup({ keyring: ring });
    expect(await wf.recordKeyRotation(ADMIN, { oldKeyId: key.keyId, newKeyId: 'not-published', newPublicKey: next.publicKeyHex })).toMatchObject({ code: 'key_not_published' });
    expect(await wf.recordKeyRotation(ADMIN, { oldKeyId: 'nope', newKeyId: next.keyId, newPublicKey: next.publicKeyHex })).toMatchObject({ code: 'unknown_key' });
    const ok = await wf.recordKeyRotation(ADMIN, { oldKeyId: key.keyId, newKeyId: next.keyId, newPublicKey: next.publicKeyHex });
    expect(ok).toMatchObject({ ok: true, record: { entry: { type: 'key_rotation', newKeyId: next.keyId } } });
  });
});

describe('persistence, integrity and concurrency', () => {
  it('rebuilds the same tree from storage and reads only new records afterwards', async () => {
    const { wf, store } = setup();
    for (let i = 1; i <= 6; i += 1) await wf.issue(ISSUER_A, issueBody(H(i)));
    const head = (await wf.signedHead()).signedHead.head;
    invalidateLogCache(store);
    let rowsRead = 0;
    const counting = { ...store, readRecords: async (from, limit) => { const rows = await store.readRecords(from, limit); rowsRead += rows.length; return rows; } };
    const c = await openStoredLog(counting, { logId: 'civic-doc-log-dev' });
    expect(c.log.treeHead(head.size).rootHash).toBe(head.rootHash);
    expect(rowsRead).toBe(6);
    await wf.issue(ISSUER_A, issueBody(H(7)));
    rowsRead = 0;
    const again = await openStoredLog(counting, { logId: 'civic-doc-log-dev' });
    expect(rowsRead).toBe(1);
    expect(again.log.size()).toBe(7);
  });

  it('refuses a stored history whose leaves do not replay (log_integrity_error)', async () => {
    const { wf, store } = setup();
    await wf.issue(ISSUER_A, issueBody(H(1)));
    await wf.issue(ISSUER_A, issueBody(H(2)));
    const rows = await store.readRecords(0, 10);
    const tampered = { ...store, readRecords: async () => rows.map((r, i) => (i === 1 ? { ...r, entry: { ...r.entry, docType: 'death_certificate' } } : r)) };
    invalidateLogCache(tampered);
    await expect(openStoredLog(tampered, {})).rejects.toMatchObject({ code: 'log_integrity_error' });
    const lost = { ...store, readRecords: async () => [] };
    await expect(openStoredLog(lost, {})).rejects.toBeInstanceOf(DocumentLogError);
  });

  it('lets two server instances append without forking: the loser resyncs and retries', async () => {
    const base = createMemoryDocumentLogStore();
    const instanceA = { ...base };
    const instanceB = { ...base };
    const a = createDocumentVerificationWorkflow({ store: instanceA, signer: key.signer, keyring, nowMs: () => T0 });
    const b = createDocumentVerificationWorkflow({ store: instanceB, signer: key.signer, keyring, nowMs: () => T0 });
    await a.issue(ISSUER_A, issueBody(H(1)));
    await b.issue(ISSUER_A, issueBody(H(2))); // b syncs first, then both write
    await openStoredLog(instanceA, {});
    await openStoredLog(instanceB, {});
    const [ra, rb] = await Promise.all([a.issue(ISSUER_A, issueBody(H(3))), b.issue(ISSUER_B, issueBody(H(4), 'income_certificate'))]);
    expect(ra.ok && rb.ok).toBe(true);
    expect(new Set([ra.record.seq, rb.record.seq])).toEqual(new Set([2, 3]));
    const rows = await base.readRecords(0, 10);
    expect(rows.map((r) => r.seq)).toEqual([0, 1, 2, 3]);
    invalidateLogCache(instanceA);
    expect((await openStoredLog(instanceA, {})).log.size()).toBe(4);
  });

  it('signs a new head when the tree grows or the head is older than the refresh interval, never going back', async () => {
    const { wf, store, advance } = setup({ headRefreshMs: 3600000 });
    expect(await wf.signedHead()).toMatchObject({ ok: true, fresh: true });
    const first = (await wf.signedHead()).signedHead;
    expect((await wf.signedHead()).fresh).toBe(false);
    advance(3600000);
    const refreshed = (await wf.signedHead()).signedHead;
    expect(refreshed.head.at).toBeGreaterThan(first.head.at);
    expect((await store.appendCheckpoint(first)).stored).toBe(false);
    expect(await setup({ signer: null }).wf.signedHead()).toEqual({ ok: false, code: 'no_signed_head' });
  });

  it('keeps no account ids anywhere in the public export', async () => {
    const { wf } = setup();
    await wf.issue(ISSUER_A, issueBody(H(1)));
    await wf.revoke(ADMIN, { docHash: H(1), reasonCode: 'other', reasonText: 'Synthetic.' });
    const exported = await wf.exportPage(0, 10);
    expect(exported.entries.map((e) => e.by)).toEqual([ISSUER_A.ref, ADMIN.ref]);
    expect(JSON.stringify(exported)).not.toMatch(/user_issuer_a|user_log_admin/);
  });
});

describe('lookup, consistency and listing', () => {
  it('returns bundles for every fingerprint with the prefix, capped and flagged as truncated', async () => {
    const { wf } = setup();
    const crowd = Array.from({ length: MAX_LOOKUP_BUNDLES + 2 }, (_, i) => `abcd${String(i).padStart(4, '0')}${'0'.repeat(56)}`);
    for (const h of crowd) await wf.issue(ISSUER_A, issueBody(h));
    await wf.issue(ISSUER_A, issueBody(H(1)));
    const wide = await wf.lookup('abcd');
    expect(wide.bundles).toHaveLength(MAX_LOOKUP_BUNDLES);
    expect(wide.truncated).toBe(true);
    expect(wide.bundles.every((b) => b.docHash.startsWith('abcd'))).toBe(true);
    const narrow = await wf.lookup(crowd[17].slice(0, 8));
    expect(narrow).toMatchObject({ truncated: false });
    expect(narrow.bundles.map((b) => b.docHash)).toEqual([crowd[17]]);
    expect((await wf.lookup('ab')).code).toBe('invalid_prefix');
    expect((await wf.lookup('zzzz')).code).toBe('invalid_prefix');
    expect((await wf.lookup('ffff')).bundles).toEqual([]);
  });

  it('serves consistency proofs that verify between two signed heads', async () => {
    const { wf, advance } = setup();
    await wf.issue(ISSUER_A, issueBody(H(1)));
    await wf.issue(ISSUER_A, issueBody(H(2)));
    await wf.issue(ISSUER_A, issueBody(H(3)));
    const older = (await wf.signedHead()).signedHead.head;
    advance(1000);
    for (let i = 4; i <= 9; i += 1) await wf.issue(ISSUER_A, issueBody(H(i)));
    const newer = (await wf.signedHead()).signedHead.head;
    const proof = await wf.consistency(older.size, newer.size);
    expect(verifyConsistency(older.size, newer.size, older.rootHash, newer.rootHash, proof.path)).toBe(true);
    expect((await wf.consistency(5, 2)).code).toBe('invalid_range');
    expect((await wf.consistency(1, 99)).code).toBe('invalid_range');
  });

  it('lists an issuer’s own records with their current status, and everything for auditors', async () => {
    const { wf } = setup();
    await wf.issue(ISSUER_A, issueBody(H(1)));
    await wf.issue(ISSUER_B, issueBody(H(2), 'income_certificate'));
    await wf.revoke(ISSUER_A, { docHash: H(1), reasonCode: 'other', reasonText: 'Synthetic.' });
    const own = await wf.listRecords(ISSUER_A);
    expect(own.items.map((r) => [r.seq, r.type, r.currentStatus])).toEqual([[2, 'revoke', 'revoked'], [0, 'issue', 'revoked']]);
    expect((await wf.listRecords(AUDITOR)).items).toHaveLength(3);
    expect((await wf.listRecords(AUDITOR, { before: 1 })).items.map((r) => r.seq)).toEqual([0]);
  });
});

describe('mirror sync and monitoring', () => {
  async function primaryWith(n) {
    const p = setup();
    for (let i = 1; i <= n; i += 1) {
      await p.wf.issue(ISSUER_A, issueBody(H(i)));
      p.advance(1000);
    }
    return p;
  }
  const feeds = (wf) => ({ fetchCheckpoints: (from, limit) => wf.checkpointsPage(from, limit), fetchEntries: (from, limit) => wf.exportPage(from, limit) });

  it('copies entries and signed heads, then only what is new', async () => {
    const primary = await primaryWith(4);
    const mirrorStore = createMemoryDocumentLogStore();
    const first = await syncMirrorFromPrimary({ store: mirrorStore, keyring, ...feeds(primary.wf) });
    expect(first).toMatchObject({ ok: true, appendedEntries: 4, size: 4 });
    await primary.wf.issue(ISSUER_A, issueBody(H(5)));
    const second = await syncMirrorFromPrimary({ store: mirrorStore, keyring, ...feeds(primary.wf), pageSize: 2 });
    expect(second).toMatchObject({ ok: true, appendedEntries: 1, size: 5 });
    const mirror = createDocumentVerificationWorkflow({ store: mirrorStore, keyring, readOnly: true, nowMs: () => T0 });
    const [p, m] = [(await primary.wf.signedHead()).signedHead, (await mirror.signedHead()).signedHead];
    expect(m).toEqual(p);
    expect((await mirror.lookup(H(5).slice(0, 4))).bundles).toHaveLength(1);
    expect((await syncMirrorFromPrimary({ store: mirrorStore, keyring, ...feeds(primary.wf) })).appendedEntries).toBe(0);
  });

  it('detects a primary that rewrote history and keeps the mirror unchanged', async () => {
    const primary = await primaryWith(3);
    const mirrorStore = createMemoryDocumentLogStore();
    await syncMirrorFromPrimary({ store: mirrorStore, keyring, ...feeds(primary.wf) });
    const forked = setup();
    forked.advance(60000);
    await forked.wf.issue(ISSUER_A, issueBody(H(1)));
    await forked.wf.issue(ISSUER_A, issueBody(H(20)));
    await forked.wf.issue(ISSUER_A, issueBody(H(3)));
    await forked.wf.issue(ISSUER_A, issueBody(H(4)));
    const fork = await syncMirrorFromPrimary({ store: mirrorStore, keyring, fetchCheckpoints: async () => ({ checkpoints: [(await forked.wf.signedHead()).signedHead] }), fetchEntries: (from, limit) => forked.wf.exportPage(from, limit) });
    expect(fork).toEqual({ ok: false, code: 'fork_detected' });
    expect((await mirrorStore.getMeta()).size).toBe(3);
    const foreignRing = createKeyring([{ keyId: 'other', publicKeyHex: '00'.repeat(32), validFrom: 0 }]);
    expect(await syncMirrorFromPrimary({ store: createMemoryDocumentLogStore(), keyring: foreignRing, ...feeds(primary.wf) })).toMatchObject({ ok: false, code: 'bad_checkpoint' });
  });

  it('compares two views: consistent, lagging, stale, inconsistent and unverifiable', async () => {
    const primary = await primaryWith(3);
    const small = (await primary.wf.signedHead()).signedHead;
    for (let i = 10; i < 14; i += 1) await primary.wf.issue(ISSUER_A, issueBody(H(i)));
    const big = (await primary.wf.signedHead()).signedHead;
    const proof = await primary.wf.consistency(small.head.size, big.head.size);
    const now = big.head.at;
    expect((await compareTreeHeads({ primary: big, mirror: big, keyring, now })).status).toBe('consistent');
    expect((await compareTreeHeads({ primary: big, mirror: small, proof, keyring, now })).status).toBe('consistent');
    expect((await compareTreeHeads({ primary: big, mirror: small, proof, keyring, now, options: { maxLagEntries: 1 } })).status).toBe('lagging');
    expect((await compareTreeHeads({ primary: big, mirror: small, proof, keyring, now: now + 25 * 3600 * 1000 })).status).toBe('stale');
    expect(await compareTreeHeads({ primary: big, mirror: small, proof: null, keyring, now })).toMatchObject({ status: 'unverifiable', problems: ['consistency_proof_missing'] });

    const other = setup();
    for (let i = 30; i < 37; i += 1) await other.wf.issue(ISSUER_A, issueBody(H(i)));
    const alien = (await other.wf.signedHead()).signedHead;
    expect(await compareTreeHeads({ primary: big, mirror: alien, keyring, now })).toMatchObject({ status: 'inconsistent', problems: ['fork_same_size'] });
    expect(await compareTreeHeads({ primary: big, mirror: small, proof: { path: proof.path.slice(1) }, keyring, now })).toMatchObject({ status: 'inconsistent' });
    const forged = { ...big, signature: '00'.repeat(64) };
    expect((await compareTreeHeads({ primary: forged, mirror: big, keyring, now })).status).toBe('unverifiable');
  });
});

describe('citizen wording', () => {
  it('never calls an unknown, stale or unconfirmed result forged or fake, in English', () => {
    const en = DOC_VERIFY_STRINGS.en;
    for (const outcome of ['unknown', 'stale', 'cannot_confirm', 'unavailable', 'inconsistent_view', 'issuer_mismatch']) {
      const text = `${en[`result.${outcome}.title`]} ${en[`result.${outcome}.body`]}`;
      expect(text).not.toMatch(/forg|fake|fraud|counterfeit/i);
    }
    expect(en['result.unknown.body']).toMatch(/does not mean the document is false/);
  });

  it('has every key in Hindi, Bengali and Tamil', () => {
    const keys = Object.keys(DOC_VERIFY_STRINGS.en).sort();
    for (const lang of ['hi', 'bn', 'ta']) expect(Object.keys(DOC_VERIFY_STRINGS[lang]).sort()).toEqual(keys);
  });
});
