import { describe, it, expect, beforeEach } from 'vitest';
import {
  CertificateRegistry,
  createKeyRing,
  createVerificationLimiter,
  verifyCertificateToken,
  verifyRevocationList,
  verifyAuditChain,
  findIdentifyingFields,
  makeSubjectCommitment,
  signCertificate,
  parseToken,
  merkleRoot,
  merkleProof,
  verifyMerkleProof,
  sha256Hex,
  hmacSha256Hex,
  canonicalJson,
  VERIFY_STATUS,
  STATUS,
  CERTIFICATE_TYPES,
  MAX_TOKEN_LENGTH,
} from './municipalCertificateIssuanceService.js';

// All keys, ids and values below are synthetic test fixtures. They are not real secrets or people.
const T0 = Date.parse('2026-12-08T10:00:00Z');
const DAY = 86400000;
const SECRET_A = 'SYNTHETIC-TEST-KEY-A-0123456789abcdef';
const SECRET_B = 'SYNTHETIC-TEST-KEY-B-0123456789abcdef';

const clerk = { id: 'staff-clerk-1', role: 'clerk' };
const reviewer = { id: 'staff-rev-1', role: 'reviewer' };
const reviewer2 = { id: 'staff-rev-2', role: 'reviewer' };
const admin = { id: 'staff-admin-1', role: 'issuer_admin' };
const auditor = { id: 'staff-aud-1', role: 'auditor' };
const citizen = { id: 'synthetic-citizen-1', role: 'citizen' };

let clock;
let ring;
let reg;

const makeRing = () => createKeyRing([
  { keyId: 'k-2026a', secret: SECRET_A, status: 'active', notBefore: '2026-01-01T00:00:00Z', notAfter: '2027-12-31T00:00:00Z' },
]);
const makeReg = (opts = {}) => new CertificateRegistry({ issuerCode: 'WARD-12', keyRing: ring, now: () => clock, ...opts });
const commitment = makeSubjectCommitment('synthetic-subject-1', 'synthetic-salt-0123456789');

let n = 0;
const req = (over = {}) => {
  n += 1;
  return {
    idempotencyKey: `idem-key-${n}-abcdef`,
    type: 'RESIDENCE_ATTESTATION',
    subjectCommitment: commitment,
    claims: { wardCode: 'W-12', residencyBand: 'GT_5Y' },
    checks: [{ code: 'RECORD_MATCH', passed: true }],
    ...over,
  };
};

function issue(over = {}, submitter = clerk) {
  const s = reg.submitRequest(req(over), submitter);
  expect(s.ok).toBe(true);
  const r = reg.reviewRequest(s.requestId, { decision: 'approve' }, reviewer);
  expect(r.ok).toBe(true);
  return { requestId: s.requestId, ...r };
}

beforeEach(() => {
  clock = T0;
  ring = makeRing();
  reg = makeReg();
});

describe('crypto primitives', () => {
  it('matches SHA-256 and HMAC-SHA256 reference vectors', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(hmacSha256Hex('key', 'The quick brown fox jumps over the lazy dog')).toBe('f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
  });
  it('canonical JSON is key-order independent', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(canonicalJson({ a: [2, { c: 2, d: 1 }], b: 1 }));
  });
});

describe('merkle commitments', () => {
  it('verifies every leaf for sizes 1..9 and rejects tampering', () => {
    for (let size = 1; size <= 9; size += 1) {
      const items = Array.from({ length: size }, (_, i) => `item-${i}`);
      const root = merkleRoot(items);
      for (let i = 0; i < size; i += 1) {
        expect(verifyMerkleProof(items[i], merkleProof(items, i), root)).toBe(true);
        expect(verifyMerkleProof('forged', merkleProof(items, i), root)).toBe(false);
      }
    }
    expect(merkleProof(['a'], 3)).toBeNull();
    expect(merkleRoot([])).toBe(sha256Hex('empty'));
  });
});

describe('minimisation and identifier screening', () => {
  it('flags identifying keys and values', () => {
    expect(findIdentifyingFields({ aadhaarNumber: 1 })).toEqual(['aadhaarNumber']);
    expect(findIdentifyingFields({ holder_name: 'x' })).toEqual(['holder_name']);
    expect(findIdentifyingFields({ note: 'call 9876543210' })).toEqual(['note']);
    expect(findIdentifyingFields({ note: 'id 123456789012' })).toEqual(['note']);
    expect(findIdentifyingFields({ note: 'a@b.example' })).toEqual(['note']);
    expect(findIdentifyingFields({ __proto__x: 1, ok: 'W-12' })).toEqual([]);
    expect(findIdentifyingFields(JSON.parse('{"__proto__": {"x": 1}}'))).toEqual(['__proto__']);
    expect(findIdentifyingFields({ company: 'x', wardCode: 'W-1' })).toEqual([]);
  });
  it('requires a salt of at least 16 characters for commitments', () => {
    expect(() => makeSubjectCommitment('a', 'short')).toThrow();
    expect(makeSubjectCommitment('a', 'long-enough-salt-123')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('key ring', () => {
  it('validates keys and never lists secrets', () => {
    expect(() => createKeyRing([{ keyId: 'bad id', secret: SECRET_A, status: 'active', notBefore: '2026-01-01', notAfter: '2027-01-01' }])).toThrow();
    expect(() => createKeyRing([{ keyId: 'k-1', secret: 'short', status: 'active', notBefore: '2026-01-01', notAfter: '2027-01-01' }])).toThrow();
    expect(() => createKeyRing([{ keyId: 'k-1', secret: SECRET_A, status: 'weird', notBefore: '2026-01-01', notAfter: '2027-01-01' }])).toThrow();
    expect(() => createKeyRing([{ keyId: 'k-1', secret: SECRET_A, status: 'active', notBefore: '2027-01-01', notAfter: '2026-01-01' }])).toThrow();
    expect(JSON.stringify(ring.describe())).not.toContain('SYNTHETIC');
  });
  it('picks the newest active key inside its window', () => {
    ring.add({ keyId: 'k-2026b', secret: SECRET_B, status: 'active', notBefore: '2026-06-01T00:00:00Z', notAfter: '2027-12-31T00:00:00Z' });
    expect(ring.signingKey(T0).keyId).toBe('k-2026b');
    expect(ring.signingKey(Date.parse('2026-02-01T00:00:00Z')).keyId).toBe('k-2026a');
    expect(ring.signingKey(Date.parse('2030-01-01T00:00:00Z'))).toBeNull();
  });
});

describe('submission', () => {
  it('accepts a minimal request and returns an advisory only', () => {
    const r = reg.submitRequest(req(), clerk);
    expect(r.ok).toBe(true);
    expect(r.status).toBe(STATUS.PENDING_REVIEW);
    expect(r.advisory.recommendation).toBe('RECOMMEND_APPROVE');
    expect(r.advisory.note).toMatch(/Advisory/);
  });
  it('is idempotent for the same key and body, and rejects key reuse with a different body', () => {
    const body = req();
    const a = reg.submitRequest(body, clerk);
    const b = reg.submitRequest({ ...body }, clerk);
    expect(b.duplicate).toBe(true);
    expect(b.requestId).toBe(a.requestId);
    const c = reg.submitRequest({ ...body, claims: { wardCode: 'W-13', residencyBand: 'GT_5Y' } }, clerk);
    expect(c.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(reg.requests.size).toBe(1);
  });
  it('rejects bad input of many kinds without throwing', () => {
    const bad = [
      [null, 'INVALID_INPUT'],
      [req({ idempotencyKey: 'x' }), 'INVALID_INPUT'],
      [req({ type: 'NOPE' }), 'INVALID_TYPE'],
      [req({ subjectCommitment: 'abc' }), 'INVALID_INPUT'],
      [req({ claims: { wardCode: 'W-12', residencyBand: 'GT_5Y', holderName: 'x' } }), 'IDENTIFYING_DATA_REJECTED'],
      [req({ claims: { wardCode: 'W-12', residencyBand: 'GT_5Y', extra: 'ok' } }), 'INVALID_CLAIMS'],
      [req({ claims: { wardCode: 'w 12', residencyBand: 'GT_5Y' } }), 'INVALID_CLAIMS'],
      [req({ claims: { wardCode: 'W-12', residencyBand: 'ANY' } }), 'INVALID_CLAIMS'],
      [req({ claims: { wardCode: 'W-12' } }), 'INVALID_CLAIMS'],
      [req({ claims: 'x' }), 'INVALID_CLAIMS'],
      [req({ checks: [{ code: 'lower', passed: true }] }), 'INVALID_INPUT'],
      [req({ checks: Array.from({ length: 21 }, () => ({ code: 'OK', passed: true })) }), 'INVALID_INPUT'],
      [req({ checks: [{ code: 'NOTE', passed: true, text: 'mail me at a@b.example' }] }), 'IDENTIFYING_DATA_REJECTED'],
    ];
    for (const [body, code] of bad) expect(reg.submitRequest(body, clerk).code).toBe(code);
    expect(reg.requests.size).toBe(0);
  });
  it('type-specific claims are enforced', () => {
    const ok = reg.submitRequest(req({ type: 'PROPERTY_TAX_CLEARANCE', claims: { wardCode: 'W-1', taxYear: '2026', cleared: true } }), clerk);
    expect(ok.ok).toBe(true);
    const bad = reg.submitRequest(req({ type: 'PROPERTY_TAX_CLEARANCE', claims: { wardCode: 'W-1', taxYear: '1999', cleared: 'yes' } }), clerk);
    expect(bad.errors).toHaveLength(2);
  });
  it('degrades to a manual route when the queue is full', () => {
    const small = makeReg({ policy: { maxPendingQueue: 2 } });
    expect(small.submitRequest(req(), clerk).ok).toBe(true);
    expect(small.submitRequest(req(), clerk).ok).toBe(true);
    const full = small.submitRequest(req(), clerk);
    expect(full.code).toBe('QUEUE_FULL');
    expect(full.retryable).toBe(true);
  });
  it('a failed check produces a refer-for-review advisory, never an automatic denial', () => {
    const r = reg.submitRequest(req({ checks: [{ code: 'RECORD_MATCH', passed: false }] }), clerk);
    expect(r.advisory.recommendation).toBe('REFER_FOR_CLOSE_REVIEW');
    expect(r.advisory.failedChecks).toEqual(['RECORD_MATCH']);
    expect(reg.requests.get(r.requestId).status).toBe(STATUS.PENDING_REVIEW);
  });
});

describe('human review', () => {
  it('cannot be done by the submitter, a clerk or an auditor', () => {
    const s = reg.submitRequest(req(), reviewer);
    expect(s.code).toBe('FORBIDDEN');
    const s2 = reg.submitRequest(req(), clerk);
    expect(reg.reviewRequest(s2.requestId, { decision: 'approve' }, clerk).code).toBe('FORBIDDEN');
    expect(reg.reviewRequest(s2.requestId, { decision: 'approve' }, auditor).code).toBe('FORBIDDEN');
    expect(reg.reviewRequest(s2.requestId, { decision: 'approve' }, null).code).toBe('FORBIDDEN');
    expect(reg.reviewRequest('RQ-NOPE', { decision: 'approve' }, reviewer).code).toBe('NOT_FOUND');
    expect(reg.reviewRequest(s2.requestId, { decision: 'maybe' }, reviewer).code).toBe('INVALID_INPUT');
  });
  it('issues a signed certificate and a QR payload on approval', () => {
    const { certificateId, token, qrPayload } = issue();
    expect(certificateId).toMatch(/^MC-[0-9A-F]{16}$/);
    expect(qrPayload).toBe(token);
    expect(token.length).toBeLessThanOrEqual(MAX_TOKEN_LENGTH);
    expect(reg.verify(token).status).toBe(VERIFY_STATUS.VALID);
  });
  it('requires a written override when approving against the advisory, and logs it', () => {
    const s = reg.submitRequest(req({ checks: [{ code: 'RECORD_MATCH', passed: false }] }), clerk);
    expect(reg.reviewRequest(s.requestId, { decision: 'approve' }, reviewer).code).toBe('OVERRIDE_REQUIRED');
    expect(reg.reviewRequest(s.requestId, { decision: 'approve', override: { reason: 'short' } }, reviewer).code).toBe('OVERRIDE_REQUIRED');
    expect(reg.reviewRequest(s.requestId, { decision: 'approve', override: { reason: 'call 9876543210 for proof' } }, reviewer).code).toBe('OVERRIDE_REQUIRED');
    const ok = reg.reviewRequest(s.requestId, { decision: 'approve', override: { reason: 'Paper record checked in person at the counter' } }, reviewer);
    expect(ok.ok).toBe(true);
    const ev = reg.audit.find((e) => e.action === 'OPERATOR_OVERRIDE');
    expect(ev.detail.reason).toMatch(/Paper record/);
    expect(ev.actorRef).toBe(reviewer.id);
  });
  it('approval is retry-safe and a conflicting second decision is refused', () => {
    const s = reg.submitRequest(req(), clerk);
    const a = reg.reviewRequest(s.requestId, { decision: 'approve' }, reviewer);
    const b = reg.reviewRequest(s.requestId, { decision: 'approve' }, reviewer2);
    expect(b.duplicate).toBe(true);
    expect(b.certificateId).toBe(a.certificateId);
    expect(b.token).toBe(a.token);
    expect(reg.certs.size).toBe(1);
    expect(reg.reviewRequest(s.requestId, { decision: 'reject', reasonCode: 'OTHER_REVIEWED' }, reviewer2).code).toBe('ALREADY_DECIDED');
  });
  it('stays queued and retryable when no signing key is usable (degraded mode)', () => {
    const s = reg.submitRequest(req(), clerk);
    ring.setStatus('k-2026a', 'retired');
    const r = reg.reviewRequest(s.requestId, { decision: 'approve' }, reviewer);
    expect(r.code).toBe('SIGNING_UNAVAILABLE');
    expect(r.retryable).toBe(true);
    expect(reg.requests.get(s.requestId).status).toBe(STATUS.PENDING_REVIEW);
    expect(reg.requests.get(s.requestId).decision).toBeNull();
    ring.setStatus('k-2026a', 'active');
    expect(reg.reviewRequest(s.requestId, { decision: 'approve' }, reviewer).ok).toBe(true);
  });
  it('rejection needs a coded reason and gives an explanation with an appeal path', () => {
    const s = reg.submitRequest(req(), clerk);
    expect(reg.reviewRequest(s.requestId, { decision: 'reject' }, reviewer).code).toBe('INVALID_INPUT');
    expect(reg.reviewRequest(s.requestId, { decision: 'reject', reasonCode: 'free text' }, reviewer).code).toBe('INVALID_INPUT');
    const r = reg.reviewRequest(s.requestId, { decision: 'reject', reasonCode: 'EVIDENCE_INCOMPLETE' }, reviewer);
    expect(r.userMessage).toMatch(/not approved/);
    expect(r.userMessage).toMatch(/appeal within 30 days/);
    expect(r.userMessage).toMatch(/different officer/);
  });
  it('needs_info keeps the request open for a later decision', () => {
    const s = reg.submitRequest(req(), clerk);
    expect(reg.reviewRequest(s.requestId, { decision: 'needs_info' }, reviewer).status).toBe(STATUS.NEEDS_INFO);
    expect(reg.reviewRequest(s.requestId, { decision: 'approve' }, reviewer).ok).toBe(true);
  });
});

describe('appeal', () => {
  let requestId;
  beforeEach(() => {
    const s = reg.submitRequest(req(), citizen);
    requestId = s.requestId;
    reg.reviewRequest(requestId, { decision: 'reject', reasonCode: 'EVIDENCE_MISMATCH' }, reviewer);
  });
  it('only the requester can appeal, within the window, with clean grounds', () => {
    expect(reg.fileAppeal(requestId, { grounds: 'The record was updated last month.' }, { id: 'someone-else', role: 'citizen' }).code).toBe('FORBIDDEN');
    expect(reg.fileAppeal(requestId, { grounds: 'short' }, citizen).code).toBe('INVALID_INPUT');
    expect(reg.fileAppeal(requestId, { grounds: 'my number is 9876543210 call me' }, citizen).code).toBe('INVALID_INPUT');
    expect(reg.fileAppeal('RQ-NOPE', { grounds: 'The record was updated last month.' }, citizen).code).toBe('NOT_FOUND');
    const ok = reg.fileAppeal(requestId, { grounds: 'The record was updated last month.' }, citizen);
    expect(ok.status).toBe(STATUS.APPEAL_OPEN);
    expect(reg.fileAppeal(requestId, { grounds: 'The record was updated last month.' }, citizen).duplicate).toBe(true);
  });
  it('closes after the window', () => {
    clock = T0 + 31 * DAY;
    expect(reg.fileAppeal(requestId, { grounds: 'The record was updated last month.' }, citizen).code).toBe('APPEAL_WINDOW_CLOSED');
  });
  it('is decided by someone other than the original reviewer or submitter', () => {
    reg.fileAppeal(requestId, { grounds: 'The record was updated last month.' }, citizen);
    expect(reg.resolveAppeal(requestId, { outcome: 'overturn' }, reviewer).code).toBe('CONFLICT_OF_INTEREST');
    expect(reg.resolveAppeal(requestId, { outcome: 'maybe' }, reviewer2).code).toBe('INVALID_INPUT');
    expect(reg.resolveAppeal(requestId, { outcome: 'overturn' }, clerk).code).toBe('FORBIDDEN');
    const done = reg.resolveAppeal(requestId, { outcome: 'overturn' }, reviewer2);
    expect(done.ok).toBe(true);
    expect(reg.verify(done.token).status).toBe(VERIFY_STATUS.VALID);
  });
  it('an upheld appeal leaves a clear message and a re-apply route', () => {
    reg.fileAppeal(requestId, { grounds: 'The record was updated last month.' }, citizen);
    const r = reg.resolveAppeal(requestId, { outcome: 'uphold' }, reviewer2);
    expect(r.status).toBe(STATUS.REJECTED);
    expect(r.userMessage).toMatch(/new request/);
    expect(reg.resolveAppeal(requestId, { outcome: 'uphold' }, reviewer2).code).toBe('INVALID_STATE');
  });
  it('citizens see only their own request, with plain next steps', () => {
    const view = reg.getRequestView(requestId, citizen);
    expect(view.appealAvailable).toBe(true);
    expect(view.message).toMatch(/appeal/);
    expect(reg.getRequestView(requestId, { id: 'other', role: 'citizen' }).code).toBe('NOT_FOUND');
    expect(reg.getRequestView(requestId, clerk).ok).toBe(true);
  });
});

describe('verification', () => {
  let token;
  let certificateId;
  beforeEach(() => ({ token, certificateId } = issue()));

  it('returns a minimal public view with no subject data', () => {
    const v = reg.verify(token);
    expect(v.certificate).toEqual({
      certificateId, type: 'RESIDENCE_ATTESTATION', typeLabel: 'Residence attestation', issuer: 'WARD-12',
      issuedAt: '2026-12-08T10:00:00.000Z', expiresAt: '2027-12-08T10:00:00.000Z', claims: { wardCode: 'W-12', residencyBand: 'GT_5Y' }, keyId: 'k-2026a',
    });
    expect(JSON.stringify(v)).not.toContain(commitment);
    expect(v.screenReaderText).toMatch(/genuine/);
    expect(v.manualFallback).toMatch(/manual check/);
  });
  it('detects tampering of the payload, the signature, the key id and the structure', () => {
    const [p, body, keyId, sig] = token.split('.');
    const forgedPayload = JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/')));
    forgedPayload.c.wardCode = 'W-99';
    const forgedBody = btoa(canonicalJson(forgedPayload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(reg.verify([p, forgedBody, keyId, sig].join('.')).status).toBe(VERIFY_STATUS.INVALID_SIGNATURE);
    expect(reg.verify([p, body, keyId, `${sig.slice(0, 63)}${sig[63] === '0' ? '1' : '0'}`].join('.')).status).toBe(VERIFY_STATUS.INVALID_SIGNATURE);
    expect(reg.verify([p, body, 'k-other', sig].join('.')).status).toBe(VERIFY_STATUS.UNKNOWN_KEY);
    for (const junk of ['', 'MC1', 'MC1.a.b', 'XX1.a.b.c', null, undefined, 42, {}, 'MC1.!!!.k-2026a.' + sig, `MC1.${body}.k-2026a.zz`, 'x'.repeat(MAX_TOKEN_LENGTH + 1), 'MC1.é.k.' + sig]) {
      expect(reg.verify(junk).status).toBe(VERIFY_STATUS.MALFORMED);
    }
  });
  it('rejects a token whose payload is not an object or has an unsupported version', () => {
    const key = ring.get('k-2026a');
    const mk = (payload) => signCertificate(payload, key);
    const base = parseToken(token).payload;
    expect(reg.verify(mk({ ...base, v: 'mcert-9' })).status).toBe(VERIFY_STATUS.UNSUPPORTED_VERSION);
    expect(reg.verify(mk({ ...base, t: 'UNKNOWN' })).status).toBe(VERIFY_STATUS.MALFORMED);
    expect(reg.verify(mk({ ...base, exp: 'not a date' })).status).toBe(VERIFY_STATUS.MALFORMED);
    const body = btoa('[1,2]').replace(/=+$/, '');
    expect(parseToken(`MC1.${body}.k-2026a.${'0'.repeat(64)}`)).toBeNull();
  });
  it('rejects a payload issued outside its signing key window', () => {
    const key = ring.get('k-2026a');
    const base = parseToken(token).payload;
    expect(reg.verify(signCertificate({ ...base, iat: '2025-01-01T00:00:00.000Z' }, key)).status).toBe(VERIFY_STATUS.INVALID_SIGNATURE);
  });
  it('handles the validity boundaries', () => {
    clock = Date.parse('2027-12-08T10:00:00.000Z');
    expect(reg.verify(token).status).toBe(VERIFY_STATUS.VALID);
    clock += 1;
    expect(reg.verify(token).status).toBe(VERIFY_STATUS.EXPIRED);
    clock = T0 - 1000;
    expect(reg.verify(token).status).toBe(VERIFY_STATUS.NOT_YET_VALID);
  });
  it('keeps old certificates valid after key rotation and fails closed for a revoked key', () => {
    ring.add({ keyId: 'k-2026b', secret: SECRET_B, status: 'active', notBefore: '2026-12-01T00:00:00Z', notAfter: '2027-12-31T00:00:00Z' });
    ring.setStatus('k-2026a', 'retired');
    expect(reg.verify(token).status).toBe(VERIFY_STATUS.VALID);
    const second = issue();
    expect(second.keyId).toBe('k-2026b');
    ring.setStatus('k-2026a', 'revoked');
    expect(reg.verify(token).status).toBe(VERIFY_STATUS.KEY_REVOKED);
    expect(reg.verify(second.token).status).toBe(VERIFY_STATUS.VALID);
  });
  it('is deterministic: the same inputs give the same token', () => {
    const other = makeReg();
    const s = other.submitRequest({ ...req(), idempotencyKey: 'idem-key-fixed-1' }, clerk);
    const s2 = other.reviewRequest(s.requestId, { decision: 'approve' }, reviewer);
    const third = makeReg();
    const t = third.submitRequest({ ...req(), idempotencyKey: 'idem-key-fixed-1' }, clerk);
    const t2 = third.reviewRequest(t.requestId, { decision: 'approve' }, reviewer);
    expect(t2.token).toBe(s2.token);
  });
});

describe('revocation and offline verification', () => {
  let token;
  let certificateId;
  beforeEach(() => ({ token, certificateId } = issue()));

  it('only an issuer admin can revoke, with a coded reason, idempotently', () => {
    expect(reg.revokeCertificate(certificateId, { reasonCode: 'ISSUED_IN_ERROR' }, reviewer).code).toBe('FORBIDDEN');
    expect(reg.revokeCertificate('MC-NOPE', { reasonCode: 'ISSUED_IN_ERROR' }, admin).code).toBe('NOT_FOUND');
    expect(reg.revokeCertificate(certificateId, { reasonCode: 'because' }, admin).code).toBe('INVALID_INPUT');
    expect(reg.revokeCertificate(certificateId, { reasonCode: 'ISSUED_IN_ERROR' }, admin).ok).toBe(true);
    expect(reg.revokeCertificate(certificateId, { reasonCode: 'FRAUD_CONFIRMED' }, admin).duplicate).toBe(true);
    expect(reg.revocations.get(certificateId).rc).toBe('ISSUED_IN_ERROR');
    const v = reg.verify(token);
    expect(v.status).toBe(VERIFY_STATUS.REVOKED);
    expect(v.reasonCode).toBe('ISSUED_IN_ERROR');
    expect(v.nextStep).toMatch(/appeal/);
  });
  it('offline: no list gives VALID_UNCONFIRMED, never VALID', () => {
    const v = verifyCertificateToken(token, { keyRing: ring, now: () => clock });
    expect(v.status).toBe(VERIFY_STATUS.VALID_UNCONFIRMED);
    expect(v.trusted).toBe(false);
  });
  it('offline: fresh signed list gives VALID, revoked entry gives REVOKED, stale list degrades', () => {
    const { list } = reg.publishRevocationList(admin);
    expect(verifyCertificateToken(token, { keyRing: ring, revocationList: list, now: () => clock }).status).toBe(VERIFY_STATUS.VALID);
    reg.revokeCertificate(certificateId, { reasonCode: 'DETAILS_CHANGED' }, admin);
    const { list: list2 } = reg.publishRevocationList(admin);
    expect(list2.version).toBe(2);
    expect(verifyCertificateToken(token, { keyRing: ring, revocationList: list2, now: () => clock }).status).toBe(VERIFY_STATUS.REVOKED);
    expect(verifyCertificateToken(token, { keyRing: ring, revocationList: list, now: () => clock + 2 * DAY }).status).toBe(VERIFY_STATUS.VALID_UNCONFIRMED);
    expect(verifyCertificateToken(token, { keyRing: ring, revocationList: list2, now: () => clock + 2 * DAY }).status).toBe(VERIFY_STATUS.REVOKED);
  });
  it('offline: a forged or altered list is ignored, so it cannot hide a revocation or fake freshness', () => {
    reg.revokeCertificate(certificateId, { reasonCode: 'FRAUD_CONFIRMED' }, admin);
    const { list } = reg.publishRevocationList(admin);
    const stripped = { ...list, entries: [] };
    expect(verifyRevocationList(stripped, ring, clock).reason).toBe('INVALID_SIGNATURE');
    expect(verifyCertificateToken(token, { keyRing: ring, revocationList: stripped, now: () => clock }).status).toBe(VERIFY_STATUS.VALID_UNCONFIRMED);
    expect(verifyRevocationList({ ...list, keyId: 'k-x' }, ring, clock).reason).toBe('UNKNOWN_KEY');
    expect(verifyRevocationList(null, ring, clock).reason).toBe('MALFORMED');
    expect(verifyRevocationList({ ...list, v: 'rl-0' }, ring, clock).reason).toBe('MALFORMED');
  });
  it('publishing the list needs the right role and a signing key', () => {
    expect(reg.publishRevocationList(reviewer).code).toBe('FORBIDDEN');
    ring.setStatus('k-2026a', 'retired');
    expect(reg.publishRevocationList(admin).retryable).toBe(true);
  });
  it('the public verification limiter caps abuse per client', () => {
    let t = 0;
    const lim = createVerificationLimiter({ max: 3, windowMs: 1000, now: () => t });
    expect([1, 2, 3, 4].map(() => lim.allow('client-a'))).toEqual([true, true, true, false]);
    expect(lim.allow('client-b')).toBe(true);
    t = 1000;
    expect(lim.allow('client-a')).toBe(true);
  });
});

describe('anchoring', () => {
  it('commits only digests, with inclusion proofs, and no identifying data', () => {
    const a = issue();
    const b = issue();
    const out = reg.buildAnchorCommitment(auditor);
    expect(out.anchor.leafCount).toBe(2);
    const text = JSON.stringify(out.anchor);
    for (const secret of [commitment, 'W-12', 'GT_5Y', a.token, b.token, 'RESIDENCE']) expect(text).not.toContain(secret);
    const p = reg.inclusionProof(a.certificateId);
    expect(verifyMerkleProof(p.item, p.proof, out.anchor.root)).toBe(true);
    expect(verifyMerkleProof(`${a.certificateId}|${'0'.repeat(64)}`, p.proof, out.anchor.root)).toBe(false);
    expect(reg.inclusionProof('MC-NOPE')).toBeNull();
    expect(reg.buildAnchorCommitment(clerk).code).toBe('FORBIDDEN');
  });
});

describe('audit, notifications and retention', () => {
  it('chains every event, detects tampering, and pseudonymises citizens', () => {
    const s = reg.submitRequest(req(), citizen);
    reg.reviewRequest(s.requestId, { decision: 'approve' }, reviewer);
    const out = reg.exportAudit(auditor);
    expect(out.chain.ok).toBe(true);
    expect(out.events.map((e) => e.action)).toEqual(['REQUEST_SUBMITTED', 'CERTIFICATE_ISSUED']);
    expect(out.events[0].actorRef).toMatch(/^c-[0-9a-f]{12}$/);
    expect(JSON.stringify(out.events)).not.toContain(citizen.id);
    expect(JSON.stringify(out.events)).not.toContain(commitment);
    expect(out.events.every((e) => e.policyVersion === 'cert-policy-2026.12.1')).toBe(true);
    const edited = out.events.map((e) => ({ ...e }));
    edited[0].detail = { type: 'TRADE_LICENCE_NOTICE' };
    expect(verifyAuditChain(edited)).toEqual({ ok: false, brokenAt: 0 });
    expect(verifyAuditChain(out.events.slice(1)).ok).toBe(false);
    expect(verifyAuditChain([...out.events].reverse()).ok).toBe(false);
    expect(reg.exportAudit(clerk).code).toBe('FORBIDDEN');
  });
  it('mutating an exported copy does not alter the registry', () => {
    issue();
    const out = reg.exportAudit(admin);
    out.events[0].action = 'HACKED';
    expect(reg.exportAudit(admin).chain.ok).toBe(true);
  });
  it('the notification outbox is at-least-once and carries no personal data', () => {
    issue();
    const first = reg.pullNotifications();
    expect(first.map((x) => x.template)).toEqual(['REQUEST_RECEIVED', 'CERTIFICATE_READY']);
    expect(Object.keys(first[0]).sort()).toEqual(['delivered', 'id', 'requestId', 'template']);
    expect(reg.pullNotifications()).toHaveLength(2);
    expect(reg.ackNotifications([first[0].id, 'n-unknown'])).toBe(1);
    expect(reg.ackNotifications([first[0].id])).toBe(0);
    expect(reg.pullNotifications()).toHaveLength(1);
  });
  it('retention purges old rejected requests and expired certificates but keeps verification status', () => {
    const rejectedReq = reg.submitRequest(req(), citizen);
    reg.reviewRequest(rejectedReq.requestId, { decision: 'reject', reasonCode: 'EVIDENCE_INCOMPLETE' }, reviewer);
    const { token, certificateId } = issue();
    reg.revokeCertificate(certificateId, { reasonCode: 'ISSUED_IN_ERROR' }, admin);
    expect(reg.applyRetention(clerk).code).toBe('FORBIDDEN');
    expect(reg.applyRetention(admin)).toMatchObject({ requests: 0, certificates: 0 });
    clock = T0 + 100 * DAY;
    expect(reg.applyRetention(admin)).toMatchObject({ requests: 1, certificates: 0 });
    expect(reg.requests.get(rejectedReq.requestId)).toMatchObject({ claims: null, subjectCommitment: null, purged: true });
    clock = T0 + 365 * DAY + 366 * DAY;
    expect(reg.applyRetention(admin)).toMatchObject({ requests: 1, certificates: 1 });
    expect(reg.certs.get(certificateId).token).toBeNull();
    expect(reg.certs.get(certificateId).tokenDigest).toBe(sha256Hex(token));
    expect(reg.verify(token).status).toBe(VERIFY_STATUS.EXPIRED);
    expect(reg.exportAudit(admin).events.at(-1).detail).toEqual({ requests: 1, certificates: 1 });
    expect(reg.exportAudit(admin).chain.ok).toBe(true);
  });
});

describe('construction guards and catalogue', () => {
  it('rejects a bad issuer code or a missing key ring', () => {
    expect(() => new CertificateRegistry({ issuerCode: 'bad code', keyRing: ring })).toThrow();
    expect(() => new CertificateRegistry({ issuerCode: 'WARD-1' })).toThrow();
  });
  it('every catalogue type fits in a QR token and has an allow-listed claim schema', () => {
    for (const [type, def] of Object.entries(CERTIFICATE_TYPES)) {
      expect(def.validityDays).toBeGreaterThan(0);
      expect(Object.keys(def.claims).length).toBeGreaterThan(0);
      expect(findIdentifyingFields(def.claims)).toEqual([]);
      expect(type).toMatch(/^[A-Z_]+$/);
    }
  });
});
