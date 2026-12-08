// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  EMPTY_ROOT,
  TransparencyError,
  auditExport,
  canonicalize,
  createKeyring,
  createTransparencyLog,
  deriveStatus,
  ed25519Verify,
  fingerprint,
  generateEd25519Key,
  leafHash,
  nodeHash,
  sha256Hex,
  validateEntry,
  verifyConsistency,
  verifyInclusion,
  verifyProofBundle,
  verifySignedHead,
} from './documentTransparencyLogService';

// Everything here is SYNTHETIC: "documents" are made-up strings, issuers are invented ids and
// keys are generated fresh in each run. No real document, person or deployment is involved.
const T0 = Date.parse('2026-12-08T10:00:00Z');
const HOUR = 3600000;
const doc = (n) => fingerprint(`synthetic document ${n} nonce-${n * 7919}`);
const issuerA = { id: 'clerk-a', role: 'issuer', issuerId: 'office-a' };
const issuerB = { id: 'clerk-b', role: 'issuer', issuerId: 'office-b' };
const admin = { id: 'admin-1', role: 'admin' };

function setup(extra = {}) {
  let t = T0;
  const log = createTransparencyLog({ logId: 'demo-log', now: () => t, ...extra });
  return { log, tick: (ms) => { t += ms; }, now: () => t };
}
const issue = (n, issuer = 'office-a', more = {}) => ({ type: 'issue', docHash: doc(n), issuer, issuedAt: T0, docType: 'certificate', ...more });

describe('sha256 and fingerprints', () => {
  it('matches vectors and hashes bytes like text', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(fingerprint(new TextEncoder().encode('abc'))).toBe(sha256Hex('abc'));
    expect(fingerprint(new Uint8Array(0))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(fingerprint(new Uint8Array(200000)).length).toBe(64);
  });
  it('domain separates leaves and nodes', () => {
    expect(leafHash('x')).not.toBe(nodeHash('x', 'x'));
    expect(EMPTY_ROOT).toBe(sha256Hex('empty'));
  });
});

describe('validateEntry (no personal data, no unknown fields)', () => {
  it('accepts a minimal issue entry', () => {
    const r = validateEntry(issue(1));
    expect(r.ok).toBe(true);
    expect(Object.keys(r.value).sort()).toEqual(['docHash', 'docType', 'issuedAt', 'issuer', 'type']);
  });
  it.each([
    [{ name: 'A Person' }, 'unknown_field'],
    [{ phone: '9999999999' }, 'unknown_field'],
    [{ contents: 'text' }, 'unknown_field'],
    [{ docHash: 'ABC' }, 'docHash'],
    [{ docHash: 'g'.repeat(64) }, 'docHash'],
    [{ issuer: 'a b' }, 'issuer'],
    [{ issuedAt: 'never' }, 'issuedAt'],
    [{ docType: '../x' }, 'docType'],
    [{ ref: 'person@example.org' }, 'ref'],
    [{ ref: '123456789012' }, 'ref'],
    [{ ref: '9876543210' }, 'ref'],
  ])('rejects %j', (patch, code) => {
    const r = validateEntry({ ...issue(1), ...patch });
    expect(r.ok).toBe(false);
    expect(r.errors.join(',')).toContain(code);
  });
  it('allows an opaque reference', () => {
    expect(validateEntry({ ...issue(1), ref: 'case-2026-000123' }).ok).toBe(true);
  });
  it('validates revoke, replace and key rotation entries', () => {
    expect(validateEntry({ type: 'revoke', docHash: doc(1), reasonCode: 'issued_in_error', reasonText: 'Wrong holder record' }).ok).toBe(true);
    expect(validateEntry({ type: 'revoke', docHash: doc(1), reasonCode: 'because', reasonText: 'x' }).ok).toBe(false);
    expect(validateEntry({ type: 'revoke', docHash: doc(1), reasonCode: 'other', reasonText: '' }).ok).toBe(false);
    expect(validateEntry({ type: 'revoke', docHash: doc(1), reasonCode: 'other', reasonText: 'x'.repeat(201) }).ok).toBe(false);
    expect(validateEntry({ type: 'revoke', docHash: doc(1), reasonCode: 'other', reasonText: 'bad\u202etext' }).ok).toBe(false);
    expect(validateEntry({ type: 'replace', docHash: doc(1), newDocHash: doc(1), reasonCode: 'other', reasonText: 'same' }).errors).toContain('same_hash');
    expect(validateEntry({ type: 'key_rotation', oldKeyId: 'k1', newKeyId: 'k2', newPublicKey: 'ab'.repeat(32) }).ok).toBe(true);
    expect(validateEntry({ type: 'key_rotation', oldKeyId: 'k1', newKeyId: 'k2', newPublicKey: 'zz' }).ok).toBe(false);
    for (const x of [null, 'x', [], { type: 'nope' }, {}]) expect(validateEntry(x).ok).toBe(false);
  });
  it('canonicalises with sorted keys', () => {
    expect(canonicalize({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
  });
});

describe('append, authorisation and status', () => {
  it('issuers add their own documents only', () => {
    const { log } = setup();
    log.append(issuerA, issue(1));
    expect(() => log.append(issuerA, issue(2, 'office-b'))).toThrow(/own id/);
    expect(() => log.append(issuerB, { type: 'revoke', docHash: doc(1), reasonCode: 'other', reasonText: 'not mine' })).toThrow(/own documents/);
    expect(log.denials()).toHaveLength(2);
  });
  it('rejects unknown roles, missing actors and role-inappropriate entries', () => {
    const { log } = setup();
    for (const who of [null, {}, { id: 'x', role: 'citizen' }, { id: 'bad id', role: 'issuer' }]) expect(() => log.append(who, issue(1))).toThrow(/role/);
    expect(() => log.append(admin, issue(1))).toThrow(/cannot add issue/);
    expect(() => log.append(issuerA, { type: 'key_rotation', oldKeyId: 'k1', newKeyId: 'k2', newPublicKey: 'ab'.repeat(32) })).toThrow(/cannot add/);
  });
  it('rejects duplicates, bad entries, unknown documents and future timestamps', () => {
    const { log } = setup();
    log.append(issuerA, issue(1));
    expect(() => log.append(issuerA, issue(1))).toThrow(/already/);
    expect(() => log.append(issuerA, { ...issue(2), name: 'x' })).toThrow(/validation/);
    expect(() => log.append(admin, { type: 'revoke', docHash: doc(9), reasonCode: 'other', reasonText: 'no such' })).toThrow(/not in the log/);
    expect(() => log.append(issuerA, { ...issue(3), issuedAt: T0 + 2 * HOUR })).toThrow(/future/);
  });
  it('tracks valid, revoked and replaced status with traceable reasons', () => {
    const { log, tick } = setup();
    log.append(issuerA, issue(1));
    log.append(issuerA, issue(2));
    expect(log.statusOf(doc(1)).status).toBe('valid');
    tick(1000);
    log.append(admin, { type: 'revoke', docHash: doc(1), reasonCode: 'fraud_suspected', reasonText: 'Reported by the holder office' });
    const s = log.statusOf(doc(1));
    expect(s.status).toBe('revoked');
    expect(s.reason).toEqual({ code: 'fraud_suspected', text: 'Reported by the holder office' });
    expect(log.entry(2).by).toBe('admin-1');
    expect(() => log.append(admin, { type: 'revoke', docHash: doc(1), reasonCode: 'other', reasonText: 'again' })).toThrow(/revoked/);
    log.append(issuerA, { type: 'replace', docHash: doc(2), newDocHash: doc(3), reasonCode: 'superseded', reasonText: 'Corrected spelling' });
    expect(log.statusOf(doc(2))).toMatchObject({ status: 'replaced', replacedBy: doc(3) });
    expect(log.statusOf(doc(3))).toMatchObject({ status: 'valid', issuer: 'office-a', replaces: doc(2) });
    expect(() => log.append(issuerA, { type: 'replace', docHash: doc(2), newDocHash: doc(4), reasonCode: 'other', reasonText: 'again' })).toThrow(/replaced/);
    expect(() => log.append(issuerA, { type: 'replace', docHash: doc(3), newDocHash: doc(1), reasonCode: 'other', reasonText: 'reuse' })).toThrow(/already/);
    expect(log.statusOf(doc(99)).status).toBe('unknown');
    expect(() => log.statusOf('zz')).toThrow(TransparencyError);
  });
  it('never lets time go backwards in the log', () => {
    let t = T0 + 10000;
    const log = createTransparencyLog({ logId: 'l', now: () => t });
    log.append(issuerA, issue(1));
    t = T0;
    log.append(issuerA, issue(2));
    expect(log.entry(1).loggedAt).toBeGreaterThanOrEqual(log.entry(0).loggedAt);
  });
  it('enforces the size limit and logId', () => {
    const { log } = setup({ config: { maxEntries: 2 } });
    log.append(issuerA, issue(1));
    log.append(issuerA, issue(2));
    expect(() => log.append(issuerA, issue(3))).toThrow(/full/);
    expect(() => createTransparencyLog({})).toThrow(/logId/);
  });
  it('stores no document content, only fingerprints and coded fields', () => {
    const { log } = setup();
    log.append(issuerA, issue(1, 'office-a', { ref: 'case-1' }));
    const dump = JSON.stringify(log.exportLog());
    expect(dump).not.toMatch(/synthetic document/);
  });
});

describe('Merkle proofs', () => {
  function build(n) {
    const { log } = setup();
    for (let i = 0; i < n; i += 1) log.append(issuerA, issue(i));
    return log;
  }
  it('has the empty root and a one-leaf root', () => {
    const { log } = setup();
    expect(log.treeHead().rootHash).toBe(EMPTY_ROOT);
    log.append(issuerA, issue(1));
    expect(log.treeHead().rootHash).toBe(log.entry(0).leafHash);
  });
  it('inclusion proofs verify for every leaf at every tree size up to 17', () => {
    const log = build(17);
    for (let size = 1; size <= 17; size += 1) {
      const head = log.treeHead(size);
      for (let i = 0; i < size; i += 1) {
        const p = log.inclusionProof(i, size);
        expect(verifyInclusion(p.leafHash, i, size, p.path, head.rootHash)).toBe(true);
      }
    }
  });
  it('rejects tampered inclusion proofs', () => {
    const log = build(9);
    const head = log.treeHead();
    const p = log.inclusionProof(4);
    expect(verifyInclusion(sha256Hex('other'), 4, 9, p.path, head.rootHash)).toBe(false);
    expect(verifyInclusion(p.leafHash, 5, 9, p.path, head.rootHash)).toBe(false);
    expect(verifyInclusion(p.leafHash, 4, 9, [...p.path.slice(1)], head.rootHash)).toBe(false);
    expect(verifyInclusion(p.leafHash, 4, 9, [...p.path, sha256Hex('x')], head.rootHash)).toBe(false);
    expect(verifyInclusion(p.leafHash, 4, 9, p.path, sha256Hex('root'))).toBe(false);
    expect(verifyInclusion(p.leafHash, 9, 9, p.path, head.rootHash)).toBe(false);
    expect(verifyInclusion(p.leafHash, 4, 9, 'no', head.rootHash)).toBe(false);
  });
  it('consistency proofs verify for all size pairs up to 17', () => {
    const log = build(17);
    for (let m = 0; m <= 17; m += 1) {
      for (let n = m; n <= 17; n += 1) {
        const proof = log.consistencyProof(m, n);
        expect(verifyConsistency(m, n, log.treeHead(m).rootHash, log.treeHead(n).rootHash, proof.path)).toBe(true);
      }
    }
  });
  it('detects an inconsistent history', () => {
    const log = build(10);
    const proof = log.consistencyProof(5, 10).path;
    const rootOld = log.treeHead(5).rootHash;
    const rootNew = log.treeHead(10).rootHash;
    expect(verifyConsistency(5, 10, sha256Hex('forged old'), rootNew, proof)).toBe(false);
    expect(verifyConsistency(5, 10, rootOld, sha256Hex('forged new'), proof)).toBe(false);
    expect(verifyConsistency(5, 10, rootOld, rootNew, proof.slice(1))).toBe(false);
    expect(verifyConsistency(10, 5, rootNew, rootOld, proof)).toBe(false);
    expect(verifyConsistency(5, 5, rootOld, rootNew, [])).toBe(false);
    expect(verifyConsistency(0, 3, EMPTY_ROOT, rootNew, [])).toBe(true);
  });
  it('rejects out-of-range requests', () => {
    const log = build(3);
    expect(() => log.inclusionProof(3)).toThrow(/range/);
    expect(() => log.inclusionProof(-1)).toThrow(/range/);
    expect(() => log.consistencyProof(4)).toThrow(/range/);
    expect(() => log.treeHead(9)).toThrow(/range/);
  });
  it('is reproducible: same entries and times give the same root', () => {
    expect(build(12).treeHead().rootHash).toBe(build(12).treeHead().rootHash);
  });
});

describe('keys and signed heads', () => {
  it('signs and verifies a head, and rejects tampering', async () => {
    const key = await generateEd25519Key('key-1');
    const ring = createKeyring([{ keyId: 'key-1', publicKeyHex: key.publicKeyHex, validFrom: T0 - HOUR }]);
    const { log } = setup();
    log.append(issuerA, issue(1));
    const signed = await log.checkpoint(key.signer);
    expect(await verifySignedHead(signed, ring)).toEqual({ ok: true, reason: null });
    const forged = JSON.parse(JSON.stringify(signed));
    forged.head.rootHash = sha256Hex('forged');
    expect(await verifySignedHead(forged, ring)).toEqual({ ok: false, reason: 'bad_signature' });
    const other = await generateEd25519Key('key-1');
    const ring2 = createKeyring([{ keyId: 'key-1', publicKeyHex: other.publicKeyHex, validFrom: T0 - HOUR }]);
    expect((await verifySignedHead(signed, ring2)).reason).toBe('bad_signature');
    expect((await verifySignedHead({}, ring)).reason).toBe('malformed_head');
    expect((await verifySignedHead({ head: { ...signed.head, keyId: 'nope' }, signature: signed.signature }, ring)).reason).toBe('unknown_key');
  });
  it('ed25519Verify never throws on junk', async () => {
    expect(await ed25519Verify('zz', 'm', 'zz')).toBe(false);
    expect(await ed25519Verify('ab'.repeat(32), 'm', 'cd'.repeat(64))).toBe(false);
  });
  it('rotation retires the old key and activates the new one', async () => {
    const k1 = await generateEd25519Key('key-1');
    const k2 = await generateEd25519Key('key-2');
    const ring = createKeyring([{ keyId: 'key-1', publicKeyHex: k1.publicKeyHex, validFrom: T0 - HOUR }]);
    const { log, tick } = setup();
    log.append(issuerA, issue(1));
    const before = await log.checkpoint(k1.signer);
    tick(HOUR);
    ring.rotate('key-1', { keyId: 'key-2', publicKeyHex: k2.publicKeyHex }, T0 + HOUR);
    const after = await log.checkpoint(k2.signer);
    expect((await verifySignedHead(before, ring)).ok).toBe(true);
    expect((await verifySignedHead(after, ring)).ok).toBe(true);
    const lateOld = await log.checkpoint(k1.signer);
    expect((await verifySignedHead(lateOld, ring)).reason).toBe('key_expired');
    expect(() => ring.rotate('nope', { keyId: 'k3', publicKeyHex: 'ab' }, 1)).toThrow(/not found/);
    expect(() => ring.add({ keyId: 'key-2', publicKeyHex: 'ab', validFrom: 0 })).toThrow(/duplicate/);
  });
  it('a compromised key invalidates heads from the compromise time on', async () => {
    const k1 = await generateEd25519Key('key-1');
    const ring = createKeyring([{ keyId: 'key-1', publicKeyHex: k1.publicKeyHex, validFrom: T0 - HOUR }]);
    const { log, tick } = setup();
    log.append(issuerA, issue(1));
    const early = await log.checkpoint(k1.signer);
    tick(2 * HOUR);
    const late = await log.checkpoint(k1.signer);
    ring.markCompromised('key-1', T0 + HOUR);
    expect((await verifySignedHead(early, ring)).ok).toBe(true);
    expect((await verifySignedHead(late, ring)).reason).toBe('key_compromised');
    expect(() => ring.markCompromised('zz', 1)).toThrow(/not found/);
  });
  it('rejects a bad signer and a not-yet-valid key', async () => {
    const { log } = setup();
    await expect(log.checkpoint({})).rejects.toThrow(/signer/);
    const k = await generateEd25519Key('key-9');
    const ring = createKeyring([{ keyId: 'key-9', publicKeyHex: k.publicKeyHex, validFrom: T0 + 5 * HOUR }]);
    const signed = await log.checkpoint(k.signer);
    expect((await verifySignedHead(signed, ring)).reason).toBe('key_not_yet_valid');
    await expect(generateEd25519Key('bad id')).rejects.toThrow(/keyId/);
  });
});

describe('independent verifier', () => {
  async function world() {
    const key = await generateEd25519Key('key-1');
    const ring = createKeyring([{ keyId: 'key-1', publicKeyHex: key.publicKeyHex, validFrom: T0 - HOUR }]);
    const s = setup();
    const bytes = new TextEncoder().encode('synthetic certificate body with nonce 4242');
    s.log.append(issuerA, { type: 'issue', docHash: fingerprint(bytes), issuer: 'office-a', issuedAt: T0 });
    s.log.append(issuerA, issue(2));
    return { ...s, key, ring, bytes };
  }
  const verify = async (w, input, extra = {}) => {
    const signed = await w.log.checkpoint(w.key.signer);
    const h = fingerprint(w.bytes);
    return verifyProofBundle(input, w.log.proofBundle(input.docHash || h, signed.head.size), signed, w.ring, { now: w.now(), ...extra });
  };
  it('verifies a file locally against the proof', async () => {
    const w = await world();
    const r = await verify(w, { bytes: w.bytes });
    expect(r).toMatchObject({ valid: true, status: 'valid', issuer: 'office-a', reasons: [] });
    expect(r.fallback).toBeUndefined();
    expect(r.advisory).toMatch(/not a legal decision/);
  });
  it('a changed file does not match, and the answer is "unknown", not "forged"', async () => {
    const w = await world();
    const signed = await w.log.checkpoint(w.key.signer);
    const changed = new TextEncoder().encode('synthetic certificate body with nonce 4243');
    const r = await verifyProofBundle({ bytes: changed }, w.log.proofBundle(fingerprint(changed), signed.head.size), signed, w.ring, { now: w.now() });
    expect(r.status).toBe('unknown');
    expect(r.valid).toBe(false);
    expect(r.fallback).toMatch(/does not mean it is false/);
  });
  it('shows revocation with its reason and the conventional fallback', async () => {
    const w = await world();
    w.log.append(admin, { type: 'revoke', docHash: fingerprint(w.bytes), reasonCode: 'issued_in_error', reasonText: 'Wrong record' });
    const r = await verify(w, { bytes: w.bytes });
    expect(r).toMatchObject({ valid: false, status: 'revoked', reason: { code: 'issued_in_error' } });
    expect(r.fallback).toBeTruthy();
  });
  it('shows replacement and the replacement is valid with the original issuer', async () => {
    const w = await world();
    const newBytes = new TextEncoder().encode('corrected synthetic body nonce 77');
    w.log.append(issuerA, { type: 'replace', docHash: fingerprint(w.bytes), newDocHash: fingerprint(newBytes), reasonCode: 'superseded', reasonText: 'Corrected' });
    const old = await verify(w, { bytes: w.bytes });
    expect(old.status).toBe('replaced');
    expect(old.replacedBy).toBe(fingerprint(newBytes));
    const signed = await w.log.checkpoint(w.key.signer);
    const fresh = await verifyProofBundle({ bytes: newBytes }, w.log.proofBundle(fingerprint(newBytes)), signed, w.ring, { now: w.now() });
    expect(fresh).toMatchObject({ valid: true, status: 'valid', issuer: 'office-a' });
  });
  it('flags a stale head and a wrong issuer', async () => {
    const w = await world();
    const signed = await w.log.checkpoint(w.key.signer);
    const bundle = w.log.proofBundle(fingerprint(w.bytes));
    const stale = await verifyProofBundle({ bytes: w.bytes }, bundle, signed, w.ring, { now: w.now() + 48 * HOUR });
    expect(stale.reasons).toContain('stale_head');
    expect(stale.valid).toBe(false);
    const wrong = await verifyProofBundle({ bytes: w.bytes }, bundle, signed, w.ring, { now: w.now(), expectedIssuer: 'office-b' });
    expect(wrong.reasons).toContain('issuer_mismatch');
    const future = await verifyProofBundle({ bytes: w.bytes }, bundle, signed, w.ring, { now: w.now() - 2 * HOUR });
    expect(future.reasons).toContain('head_from_future');
  });
  it('rejects forged proofs, entries, heads and mismatched bundles', async () => {
    const w = await world();
    const signed = await w.log.checkpoint(w.key.signer);
    const h = fingerprint(w.bytes);
    const good = () => JSON.parse(JSON.stringify(w.log.proofBundle(h)));
    const run = (bundle, sh = signed) => verifyProofBundle({ docHash: h }, bundle, sh, w.ring, { now: w.now() });

    const b1 = good();
    b1.items[0].entry.issuer = 'office-evil';
    expect((await run(b1)).reasons).toContain('inclusion_proof_failed');

    const b2 = good();
    b2.items[0].proof.path[0] = sha256Hex('x');
    expect((await run(b2)).reasons).toContain('inclusion_proof_failed');

    const b3 = good();
    b3.docHash = doc(2);
    expect((await run(b3)).reasons).toContain('bundle_mismatch');

    const forgedHead = JSON.parse(JSON.stringify(signed));
    forgedHead.head.size += 1;
    expect((await run(good(), forgedHead)).reasons).toContain('head_bad_signature');

    const b4 = good();
    b4.items.push(JSON.parse(JSON.stringify(b4.items[0])));
    expect((await run(b4)).reasons).toContain('inclusion_proof_failed');

    expect((await verifyProofBundle({}, good(), signed, w.ring)).reasons).toContain('bad_input');
    expect((await verifyProofBundle({ docHash: 'xyz' }, good(), signed, w.ring)).status).toBe('invalid');
    expect((await run(null)).status).toBe('invalid');
  });
  it('rejects an entry about another document placed in the bundle', async () => {
    const w = await world();
    const signed = await w.log.checkpoint(w.key.signer);
    const other = w.log.proofBundle(doc(2));
    const bundle = { docHash: fingerprint(w.bytes), head: other.head, items: other.items };
    const r = await verifyProofBundle({ docHash: fingerprint(w.bytes) }, bundle, signed, w.ring, { now: w.now() });
    expect(r.reasons).toContain('entry_not_about_document');
  });
  it('deriveStatus handles an empty list', () => {
    expect(deriveStatus(doc(1), []).status).toBe('unknown');
  });
});

describe('auditor and reproducible export', () => {
  async function chain() {
    const key = await generateEd25519Key('key-1');
    const ring = createKeyring([{ keyId: 'key-1', publicKeyHex: key.publicKeyHex, validFrom: T0 - HOUR }]);
    const { log, tick } = setup();
    for (let i = 0; i < 4; i += 1) log.append(issuerA, issue(i));
    await log.checkpoint(key.signer);
    tick(1000);
    for (let i = 4; i < 9; i += 1) log.append(issuerA, issue(i));
    log.append(admin, { type: 'revoke', docHash: doc(1), reasonCode: 'other', reasonText: 'Audit test' });
    await log.checkpoint(key.signer);
    return { log, ring, key };
  }
  it('accepts an honest export', async () => {
    const { log, ring } = await chain();
    const r = await auditExport(JSON.parse(JSON.stringify(log.exportLog())), ring);
    expect(r).toMatchObject({ ok: true, problems: [], size: 10 });
    expect(r.rootHash).toBe(log.treeHead().rootHash);
  });
  it('export is deterministic JSON', async () => {
    const { log } = await chain();
    expect(JSON.stringify(log.exportLog())).toBe(JSON.stringify(log.exportLog()));
  });
  it('detects an edited entry, a deleted entry and an inserted entry', async () => {
    const { log, ring } = await chain();
    const edited = JSON.parse(JSON.stringify(log.exportLog()));
    edited.entries[2].entry.issuer = 'office-evil';
    const r1 = await auditExport(edited, ring);
    expect(r1.ok).toBe(false);
    expect(r1.problems.join(' ')).toMatch(/leaf_hash:2/);

    const deleted = JSON.parse(JSON.stringify(log.exportLog()));
    deleted.entries.splice(1, 1);
    const r2 = await auditExport(deleted, ring);
    expect(r2.ok).toBe(false);
    expect(r2.problems.join(' ')).toMatch(/seq_gap|checkpoint_root|leaf_hash/);

    const appended = JSON.parse(JSON.stringify(log.exportLog()));
    appended.entries.push({ ...appended.entries[0], seq: appended.entries.length });
    const r3 = await auditExport(appended, ring);
    expect(r3.ok).toBe(false);
  });
  it('a rewritten history cannot keep the old signed checkpoints', async () => {
    const { log, ring } = await chain();
    const rewritten = JSON.parse(JSON.stringify(log.exportLog()));
    const e = rewritten.entries[1];
    e.entry = { ...e.entry, docHash: doc(500) };
    e.leafHash = leafHash(canonicalize({ seq: e.seq, by: e.by, loggedAt: e.loggedAt, entry: e.entry }));
    const r = await auditExport(rewritten, ring);
    expect(r.ok).toBe(false);
    expect(r.problems.some((p) => p.startsWith('checkpoint_root'))).toBe(true);
  });
  it('detects bad checkpoint signatures, shrinking checkpoints and wrong log ids', async () => {
    const { log, ring } = await chain();
    const forged = JSON.parse(JSON.stringify(log.exportLog()));
    forged.checkpoints[0].signature = 'ab'.repeat(64);
    expect((await auditExport(forged, ring)).problems.join(' ')).toMatch(/checkpoint_bad_signature/);
    const shrink = JSON.parse(JSON.stringify(log.exportLog()));
    shrink.checkpoints.reverse();
    expect((await auditExport(shrink, ring)).problems.join(' ')).toMatch(/checkpoint_shrank/);
    const wrongId = JSON.parse(JSON.stringify(log.exportLog()));
    wrongId.checkpoints[0].head.logId = 'other-log';
    expect((await auditExport(wrongId, ring)).problems.join(' ')).toMatch(/checkpoint_log_id/);
    expect((await auditExport(null, ring)).problems).toEqual(['malformed_export']);
  });
  it('detects duplicate issues and invalid entries slipped into an export', async () => {
    const { log, ring } = await chain();
    const bad = JSON.parse(JSON.stringify(log.exportLog()));
    bad.entries[3].entry = { ...bad.entries[3].entry, extra: 'x' };
    const r = await auditExport(bad, ring);
    expect(r.problems.join(' ')).toMatch(/invalid_entry:3/);
  });
});
