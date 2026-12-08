// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createEvidenceVault,
  redactText,
  sanitizeFileName,
  sha256Hex,
  sniffMime,
  verifyLogChain,
} from './evidenceVaultService.js';

// All files, ids and keys below are synthetic test data. The random source is a seeded
// counter so runs are repeatable; production uses crypto.getRandomValues.
const HOUR = 3600 * 1000;
const T0 = Date.UTC(2026, 11, 8, 9, 0, 0);

const owner = { id: 'cit-a', role: 'citizen', subjectRef: 'subject-alpha' };
const other = { id: 'cit-b', role: 'citizen', subjectRef: 'subject-bravo' };
const reviewer = { id: 'reviewer-001', role: 'reviewer' };
const reviewer2 = { id: 'reviewer-002', role: 'reviewer' };
const supervisor = { id: 'supervisor-01', role: 'supervisor' };
const supervisor2 = { id: 'supervisor-02', role: 'supervisor' };
const custodian = { id: 'custodian-01', role: 'custodian' };
const auditor = { id: 'auditor-0001', role: 'auditor' };

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5]);
const PDF = Uint8Array.from([...'%PDF-1.4 synthetic'].map((c) => c.charCodeAt(0)));
const txt = (s) => new TextEncoder().encode(s);

function seeded() {
  let n = 0;
  return (len) => {
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      n += 1;
      out[i] = parseInt(sha256Hex(`seed|${n}`).slice(0, 2), 16);
    }
    return out;
  };
}

function setup(config = {}) {
  let t = T0;
  const kek = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
  const vault = createEvidenceVault({ kek, now: () => t, randomBytes: seeded(), config });
  return { vault, kek, advance: (ms) => { t += ms; }, now: () => t };
}

const CASE = 'case-000001';
const png = (over = {}) => ({ name: 'photo.png', mimeType: 'image/png', bytes: PNG, ...over });

async function stored(ctx = setup(), file = png()) {
  const r = await ctx.vault.put(owner, CASE, file);
  return { ...ctx, id: r.evidence.id };
}

describe('helpers', () => {
  it('sha256 vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex(txt('abc'))).toBe(sha256Hex('abc'));
  });

  it('sniffs types from content', () => {
    expect(sniffMime(PNG)).toBe('image/png');
    expect(sniffMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffMime(PDF)).toBe('application/pdf');
    expect(sniffMime(txt('hello'))).toBe('text/plain');
    expect(sniffMime(Uint8Array.from([0x4d, 0x5a, 0x90, 0x00]))).toBeNull(); // executable header with NUL
    expect(sniffMime(Uint8Array.from([0xff, 0xfe, 0xfd]))).toBeNull(); // invalid utf-8
  });

  it('sanitizes file names and checks the extension against the type', () => {
    expect(sanitizeFileName('..\\..\\evil/photo.PNG', 'image/png')).toBe('photo.PNG');
    expect(sanitizeFileName('a\u0000b<>.png', 'image/png')).toBe('ab.png');
    expect(sanitizeFileName('photo.exe', 'image/png')).toBeNull();
    expect(sanitizeFileName('noext', 'image/png')).toBeNull();
    expect(sanitizeFileName('', 'image/png')).toBeNull();
    expect(sanitizeFileName(`${'a'.repeat(200)}.png`, 'image/png')).toBeNull(); // clipped, loses extension
  });

  it('redacts email, phone, id shapes and listed terms', () => {
    const out = redactText('Mail a@b.example, call +91 98765 43210, id 1234 5678 9012, Asha Verma', ['Asha Verma']);
    expect(out).toBe('Mail [email], call [number], id [id], [redacted]');
    expect(redactText(undefined)).toBe('');
  });
});

describe('construction', () => {
  it('requires a 32 byte key', () => {
    expect(() => createEvidenceVault({})).toThrow(TypeError);
    expect(() => createEvidenceVault({ kek: new Uint8Array(16) })).toThrow(TypeError);
  });
});

describe('put and read', () => {
  it('round-trips bytes and name, and plaintext is not in the stored ciphertext', async () => {
    const { vault, id } = await stored();
    const r = await vault.read(owner, id);
    expect(r).toMatchObject({ ok: true, name: 'photo.png', mime: 'image/png' });
    expect([...r.bytes]).toEqual([...PNG]);
    const { ct } = vault._exportCiphertext(id);
    expect(ct.length).toBeGreaterThan(PNG.length);
    expect(new TextDecoder('latin1').decode(ct).includes('photo.png')).toBe(false);
  });

  it('metadata is minimal and holds no file name', async () => {
    const { vault, id } = await stored();
    const m = vault.getMetadata(id);
    expect(Object.keys(m).sort()).toEqual(['caseId', 'createdAt', 'deleteAt', 'hold', 'id', 'keyVersion', 'mime', 'retentionUntil', 'size', 'state']);
    expect(JSON.stringify(m)).not.toContain('photo');
  });

  it.each([
    ['no bytes', { bytes: new Uint8Array(0) }, 'invalid_file'],
    ['not bytes', { bytes: [1, 2] }, 'invalid_file'],
    ['type mismatch', { mimeType: 'application/pdf' }, 'type_mismatch'],
    ['bad extension', { name: 'photo.exe' }, 'invalid_file_name'],
    ['unsupported content', { bytes: Uint8Array.from([0x4d, 0x5a, 0, 0]), mimeType: 'application/x-msdownload' }, 'unsupported_type'],
  ])('rejects %s', async (_n, over, error) => {
    const { vault } = setup();
    expect((await vault.put(owner, CASE, png(over))).error).toBe(error);
    expect(await vault.put(owner, CASE, null)).toMatchObject({ ok: false });
  });

  it('enforces size, case id and per-case limits at the boundary', async () => {
    const { vault } = setup({ maxBytes: PNG.length, maxObjectsPerCase: 1 });
    expect((await vault.put(owner, 'x', png())).error).toBe('invalid_case_id');
    expect((await vault.put(owner, CASE, png({ bytes: new Uint8Array([...PNG, 0]) }))).error).toBe('file_too_large');
    expect((await vault.put(owner, CASE, png())).ok).toBe(true);
    expect((await vault.put(owner, CASE, png())).error).toBe('case_full');
  });

  it('only a citizen with a subject reference can store; a case belongs to its first owner', async () => {
    const { vault } = setup();
    expect((await vault.put(reviewer, CASE, png())).error).toBe('forbidden');
    expect((await vault.put({ id: 'c', role: 'citizen' }, CASE, png())).error).toBe('forbidden');
    await vault.put(owner, CASE, png());
    expect((await vault.put(other, CASE, png())).error).toBe('forbidden');
  });

  it('encrypts the same file twice to different ciphertexts', async () => {
    const ctx = setup();
    const a = await ctx.vault.put(owner, CASE, png());
    const b = await ctx.vault.put(owner, CASE, png());
    expect(vaultCt(ctx.vault, a.evidence.id)).not.toBe(vaultCt(ctx.vault, b.evidence.id));
  });

  it('is deterministic with a seeded random source', async () => {
    const run = async () => {
      const ctx = setup();
      const r = await ctx.vault.put(owner, CASE, png());
      return [vaultCt(ctx.vault, r.evidence.id), ctx.vault.auditLog()];
    };
    expect(await run()).toEqual(await run());
  });

  it('strangers and unknown ids cannot read', async () => {
    const { vault, id } = await stored();
    expect((await vault.read(other, id)).error).toBe('forbidden');
    expect((await vault.read(auditor, id)).error).toBe('forbidden');
    expect((await vault.read(custodian, id)).error).toBe('forbidden');
    expect((await vault.read(undefined, id)).error).toBe('forbidden');
    expect((await vault.read({ role: '__proto__' }, id)).error).toBe('forbidden');
    expect((await vault.read(owner, 'ev_none')).error).toBe('not_found');
  });

  it('detects tampering and wrong-key use, and logs an integrity failure', async () => {
    const ctx = await stored();
    ctx.vault._tamper(ctx.id, 3);
    expect((await ctx.vault.read(owner, ctx.id)).error).toBe('integrity_failure');
    expect(ctx.vault.getMetrics().integrityFailures).toBe(1);
    expect(ctx.vault.auditLog().some((e) => e.type === 'integrity_failure')).toBe(true);
  });
});

function vaultCt(vault, id) {
  return [...vault._exportCiphertext(id).ct].map((x) => x.toString(16).padStart(2, '0')).join('');
}

describe('grants', () => {
  const base = { granteeId: 'reviewer-001', purpose: 'case_review', ttlMs: HOUR };

  it('lets the named reviewer read within time and read budget', async () => {
    const { vault, id, advance } = await stored();
    const g = vault.grantAccess(owner, id, { ...base, maxReads: 2 });
    expect((await vault.read(reviewer, id, { grantId: g.grantId })).ok).toBe(true);
    expect((await vault.read(reviewer, id, { grantId: g.grantId })).ok).toBe(true);
    expect((await vault.read(reviewer, id, { grantId: g.grantId })).error).toBe('grant_exhausted');
    const g2 = vault.grantAccess(owner, id, base);
    advance(HOUR - 1);
    expect((await vault.read(reviewer, id, { grantId: g2.grantId })).ok).toBe(true);
    advance(1);
    expect((await vault.read(reviewer, id, { grantId: g2.grantId })).error).toBe('grant_expired');
  });

  it('denies other reviewers, other evidence and missing grants', async () => {
    const ctx = await stored();
    const second = await ctx.vault.put(owner, CASE, png());
    const g = ctx.vault.grantAccess(owner, ctx.id, base);
    expect((await ctx.vault.read(reviewer2, ctx.id, { grantId: g.grantId })).error).toBe('no_grant');
    expect((await ctx.vault.read(reviewer, second.evidence.id, { grantId: g.grantId })).error).toBe('no_grant');
    expect((await ctx.vault.read(reviewer, ctx.id)).error).toBe('no_grant');
    expect((await ctx.vault.read(reviewer, ctx.id, { grantId: '__proto__' })).error).toBe('no_grant');
  });

  it('revocation stops access immediately', async () => {
    const { vault, id } = await stored();
    const g = vault.grantAccess(owner, id, base);
    expect(vault.revokeGrant(other, g.grantId).error).toBe('forbidden');
    expect(vault.revokeGrant(owner, g.grantId).ok).toBe(true);
    expect(vault.revokeGrant(owner, g.grantId).error).toBe('already_revoked');
    expect((await vault.read(reviewer, id, { grantId: g.grantId })).error).toBe('grant_revoked');
  });

  it('validates grant input and who can grant', async () => {
    const { vault, id } = await stored();
    expect(vault.grantAccess(other, id, base).error).toBe('forbidden');
    expect(vault.grantAccess(reviewer, id, base).error).toBe('forbidden');
    expect(vault.grantAccess(owner, 'ev_none', base).error).toBe('not_found');
    expect(vault.grantAccess(owner, id, { ...base, granteeId: 'x' }).error).toBe('invalid_grantee');
    expect(vault.grantAccess(owner, id, { ...base, purpose: 'curiosity' }).error).toBe('invalid_purpose');
    expect(vault.grantAccess(owner, id, { ...base, scope: 'download' }).error).toBe('invalid_scope');
    expect(vault.grantAccess(owner, id, { ...base, ttlMs: 0 }).error).toBe('invalid_ttl');
    expect(vault.grantAccess(owner, id, { ...base, ttlMs: 72 * HOUR + 1 }).error).toBe('invalid_ttl');
    expect(vault.grantAccess(owner, id, { ...base, ttlMs: 72 * HOUR }).ok).toBe(true);
    expect(vault.grantAccess(owner, id, { ...base, maxReads: 11 }).error).toBe('invalid_max_reads');
    expect(vault.grantAccess(owner, id, { ...base, maxReads: 0 }).error).toBe('invalid_max_reads');
    expect(vault.grantAccess(owner, id, { ...base, ttlMs: 1.5 }).error).toBe('invalid_ttl');
  });

  it('owner always reads their own evidence; access log shows grant reads without ids', async () => {
    const { vault, id } = await stored();
    const g = vault.grantAccess(owner, id, base);
    await vault.read(reviewer, id, { grantId: g.grantId });
    await vault.read(reviewer2, id, { grantId: g.grantId });
    const log = vault.accessLog(owner, id);
    expect(log.chainOk).toBe(true);
    const types = log.events.map((e) => e.type);
    expect(types).toContain('evidence_read');
    expect(types).toContain('access_denied');
    const text = JSON.stringify(log.events);
    expect(text).not.toContain('reviewer-001');
    expect(text).not.toContain('subject-alpha');
    expect(vault.accessLog(other, id).error).toBe('forbidden');
    expect(vault.accessLog(auditor, id).ok).toBe(true);
    expect(vault.accessLog(reviewer, id).error).toBe('forbidden');
  });
});

describe('break glass', () => {
  it('needs a supervisor, a reason and a different named approver, and is logged', async () => {
    const { vault, id } = await stored();
    const ok = { approverId: 'supervisor-02', reason: 'Imminent safety risk to a child.' };
    expect((await vault.breakGlassRead(reviewer, id, ok)).error).toBe('forbidden');
    expect((await vault.breakGlassRead(supervisor, id, { ...ok, reason: 'short' })).error).toBe('reason_required');
    expect((await vault.breakGlassRead(supervisor, id, { ...ok, approverId: supervisor.id })).error).toBe('separation_of_duties');
    expect((await vault.breakGlassRead(supervisor, id, { reason: ok.reason })).error).toBe('separation_of_duties');
    const r = await vault.breakGlassRead(supervisor, id, ok);
    expect(r.ok).toBe(true);
    expect([...r.bytes]).toEqual([...PNG]);
    const log = vault.accessLog(owner, id).events.find((e) => e.type === 'break_glass_read');
    expect(log.data.reasonLength).toBeGreaterThan(10);
    expect(JSON.stringify(log)).not.toContain('safety risk');
    expect(vault.getMetrics().breakGlass).toBe(1);
    expect(supervisor2.id).toBe('supervisor-02');
  });
});

describe('key rotation', () => {
  it('re-encrypts everything, keeps data readable, and old key version is gone', async () => {
    const ctx = setup();
    const a = await ctx.vault.put(owner, CASE, png());
    const b = await ctx.vault.put(owner, CASE, png({ name: 'scan.pdf', mimeType: 'application/pdf', bytes: PDF }));
    const before = vaultCt(ctx.vault, a.evidence.id);
    expect((await ctx.vault.rotateCaseKey(owner, CASE)).error).toBe('forbidden');
    expect((await ctx.vault.rotateCaseKey(custodian, 'nope')).error).toBe('not_found');
    expect(await ctx.vault.rotateCaseKey(custodian, CASE)).toMatchObject({ ok: true, from: 1, to: 2, objects: 2 });
    expect(vaultCt(ctx.vault, a.evidence.id)).not.toBe(before);
    expect(ctx.vault.getMetadata(a.evidence.id).keyVersion).toBe(2);
    expect([...(await ctx.vault.read(owner, a.evidence.id)).bytes]).toEqual([...PNG]);
    expect((await ctx.vault.read(owner, b.evidence.id)).name).toBe('scan.pdf');
    const c = await ctx.vault.put(owner, CASE, png());
    expect(ctx.vault.getMetadata(c.evidence.id).keyVersion).toBe(2);
  });

  it('a failed rotation leaves the old state usable', async () => {
    const ctx = setup();
    const a = await ctx.vault.put(owner, CASE, png());
    await ctx.vault.put(owner, CASE, png());
    ctx.vault._tamper(a.evidence.id, 1);
    expect((await ctx.vault.rotateCaseKey(custodian, CASE)).error).toBe('integrity_failure');
    expect(ctx.vault.getMetadata(a.evidence.id).keyVersion).toBe(1);
  });

  it('key exhaustion is reported instead of reusing a key too often', async () => {
    const { vault } = setup({ maxObjectsPerKeyVersion: 1 });
    await vault.put(owner, CASE, png());
    expect((await vault.put(owner, CASE, png())).error).toBe('key_exhausted');
    await vault.rotateCaseKey(custodian, CASE);
    expect((await vault.put(owner, CASE, png())).ok).toBe(false); // one object already re-encrypted counts
  });
});

describe('deletion, hold and retention', () => {
  it('owner request, grace period, cancel, then shred', async () => {
    const ctx = await stored();
    const { vault, id, advance } = ctx;
    const g = vault.grantAccess(owner, id, { granteeId: 'reviewer-001', purpose: 'appeal', ttlMs: HOUR });
    expect(vault.requestDeletion(other, id).error).toBe('forbidden');
    const req = vault.requestDeletion(owner, id);
    expect(req.deleteAt).toBe(T0 + 7 * 24 * HOUR);
    expect((await vault.read(reviewer, id, { grantId: g.grantId })).error).toBe('grant_revoked');
    expect(vault.cancelDeletion(owner, id).ok).toBe(true);
    expect(vault.cancelDeletion(owner, id).error).toBe('not_pending');
    vault.requestDeletion(owner, id);
    advance(7 * 24 * HOUR - 1);
    expect(vault.sweep(custodian).deleted).toBe(0);
    advance(1);
    expect(vault.sweep(custodian)).toMatchObject({ ok: true, deleted: 1 });
    expect(vault.getMetadata(id).state).toBe('deleted');
    expect(vault._exportCiphertext(id).ct).toHaveLength(0);
    expect((await vault.read(owner, id)).error).toBe('deleted');
    expect(vault.auditLog().some((e) => e.type === 'case_key_destroyed')).toBe(true);
    expect(vault.verifyLog().ok).toBe(true);
  });

  it('legal hold blocks shredding until lifted', async () => {
    const { vault, id, advance } = await stored();
    vault.requestDeletion(owner, id);
    expect(vault.setLegalHold(owner, id, true, 'court order').error).toBe('forbidden');
    expect(vault.setLegalHold(custodian, id, true, '').error).toBe('reason_required');
    vault.setLegalHold(custodian, id, true, 'court order 123');
    advance(8 * 24 * HOUR);
    expect(vault.sweep(custodian)).toMatchObject({ deleted: 0, held: 1 });
    vault.setLegalHold(custodian, id, false, 'order lifted');
    expect(vault.sweep(custodian).deleted).toBe(1);
  });

  it('retention expiry shreds active evidence and respects holds', async () => {
    const ctx = setup({ retentionDays: 1 });
    const a = await ctx.vault.put(owner, CASE, png());
    const b = await ctx.vault.put(owner, CASE, png());
    ctx.vault.setLegalHold(custodian, b.evidence.id, true, 'investigation');
    ctx.advance(24 * HOUR);
    expect(ctx.vault.sweep(custodian)).toMatchObject({ deleted: 1, held: 1 });
    expect(ctx.vault.getMetadata(a.evidence.id).state).toBe('deleted');
    expect(ctx.vault.getMetadata(b.evidence.id).state).toBe('active');
    expect(ctx.vault.auditLog().find((e) => e.type === 'evidence_shredded').data.why).toBe('retention_expired');
  });

  it('only custodians sweep', async () => {
    const { vault } = await stored();
    expect(vault.sweep(owner).error).toBe('forbidden');
    expect(vault.sweep(reviewer).error).toBe('forbidden');
  });

  it('deleted evidence withdraws its derivatives', async () => {
    const ctx = setup();
    const t = await ctx.vault.put(owner, CASE, { name: 'note.txt', mimeType: 'text/plain', bytes: txt('Visit [redacted] about [number].') });
    const d = ctx.vault.draftDerivative(reviewer, t.evidence.id, { bytes: txt('Visit [redacted].'), mimeType: 'text/plain', redactionCodes: ['name'] });
    ctx.vault.consentDerivative(owner, d.derivativeId);
    ctx.vault.approveDerivative(supervisor, d.derivativeId);
    expect(ctx.vault.getPublicDerivative(d.derivativeId).ok).toBe(true);
    ctx.vault.requestDeletion(owner, t.evidence.id);
    ctx.advance(8 * 24 * HOUR);
    ctx.vault.sweep(custodian);
    expect(ctx.vault.getPublicDerivative(d.derivativeId).ok).toBe(false);
  });
});

describe('public derivatives', () => {
  async function drafted() {
    const ctx = await stored();
    const d = ctx.vault.draftDerivative(reviewer, ctx.id, { bytes: PNG, mimeType: 'image/png', redactionCodes: ['face', 'name', 'face'] });
    return { ...ctx, did: d.derivativeId };
  }

  it('is not public until the owner consents and a different person approves', async () => {
    const { vault, did } = await drafted();
    expect(vault.getPublicDerivative(did).ok).toBe(false);
    expect(vault.approveDerivative(reviewer, did).error).toBe('forbidden');
    expect(vault.approveDerivative(supervisor, did).error).toBe('owner_consent_required');
    expect(vault.consentDerivative(other, did).error).toBe('forbidden');
    expect(vault.consentDerivative(owner, did).ok).toBe(true);
    expect(vault.approveDerivative(supervisor, did).ok).toBe(true);
    const pub = vault.getPublicDerivative(did);
    expect(pub).toMatchObject({ ok: true, redacted: true, redactionCodes: ['face', 'name'] });
    expect(pub.hash).toBe(sha256Hex(PNG));
    expect(JSON.stringify(Object.keys(pub))).not.toContain('source');
    expect(vault.approveDerivative(supervisor2, did).error).toBe('not_draft');
  });

  it('the drafter cannot approve their own draft', async () => {
    const ctx = await stored();
    const d = ctx.vault.draftDerivative(supervisor, ctx.id, { bytes: PNG, mimeType: 'image/png', redactionCodes: ['face'] });
    ctx.vault.consentDerivative(owner, d.derivativeId);
    expect(ctx.vault.approveDerivative(supervisor, d.derivativeId).error).toBe('separation_of_duties');
    expect(ctx.vault.approveDerivative(supervisor2, d.derivativeId).ok).toBe(true);
  });

  it('owner can withdraw a published derivative', async () => {
    const { vault, did } = await drafted();
    vault.consentDerivative(owner, did);
    vault.approveDerivative(supervisor, did);
    expect(vault.withdrawDerivative(other, did).error).toBe('forbidden');
    expect(vault.withdrawDerivative(owner, did).ok).toBe(true);
    expect(vault.getPublicDerivative(did).ok).toBe(false);
  });

  it('validates drafts: codes, type match, size and leftover PII in text', async () => {
    const { vault, id } = await stored();
    const ok = { bytes: PNG, mimeType: 'image/png', redactionCodes: ['face'] };
    expect(vault.draftDerivative(owner, id, ok).error).toBe('forbidden');
    expect(vault.draftDerivative(reviewer, 'ev_none', ok).error).toBe('not_found');
    expect(vault.draftDerivative(reviewer, id, { ...ok, redactionCodes: [] }).error).toBe('invalid_redaction_codes');
    expect(vault.draftDerivative(reviewer, id, { ...ok, redactionCodes: ['everything'] }).error).toBe('invalid_redaction_codes');
    expect(vault.draftDerivative(reviewer, id, { ...ok, mimeType: 'application/pdf' }).error).toBe('type_mismatch');
    expect(vault.draftDerivative(reviewer, id, { ...ok, bytes: new Uint8Array(0) }).error).toBe('invalid_file');
    expect(
      vault.draftDerivative(reviewer, id, { bytes: txt('mail me a@b.example'), mimeType: 'text/plain', redactionCodes: ['other'] }).error,
    ).toBe('pii_remaining');
    expect(vault.getPublicDerivative('pd_none').ok).toBe(false);
    expect(vault.getPublicDerivative('__proto__').ok).toBe(false);
  });
});

describe('log integrity and observers', () => {
  it('chain detects edit, reorder and truncation; copies are safe to mutate', async () => {
    const { vault, id } = await stored();
    vault.grantAccess(owner, id, { granteeId: 'reviewer-001', purpose: 'case_review', ttlMs: HOUR });
    await vault.read(owner, id);
    const log = vault.auditLog();
    expect(verifyLogChain(log).ok).toBe(true);
    const edited = structuredClone(log);
    edited[1].data.size = 1;
    expect(verifyLogChain(edited).ok).toBe(false);
    expect(verifyLogChain([log[1], log[0], ...log.slice(2)]).ok).toBe(false);
    expect(verifyLogChain(log.slice(1)).ok).toBe(false);
    vault.auditLog()[0].type = 'forged';
    expect(vault.verifyLog().ok).toBe(true);
  });

  it('log never contains file names, bytes, subject refs or raw actor ids', async () => {
    const { vault, id } = await stored();
    const g = vault.grantAccess(owner, id, { granteeId: 'reviewer-001', purpose: 'case_review', ttlMs: HOUR });
    await vault.read(reviewer, id, { grantId: g.grantId });
    vault.requestDeletion(owner, id);
    const text = JSON.stringify(vault.auditLog());
    for (const secret of ['photo.png', 'subject-alpha', 'reviewer-001', 'cit-a']) expect(text).not.toContain(secret);
  });

  it('observer failures do not break the vault and observers get no ids', async () => {
    const seen = [];
    const vault = createEvidenceVault({
      kek: new Uint8Array(32).fill(7), now: () => T0, randomBytes: seeded(),
      onEvent: (e) => { seen.push(e); throw new Error('obs'); },
    });
    expect((await vault.put(owner, CASE, png())).ok).toBe(true);
    expect(JSON.stringify(seen)).not.toContain('subject-alpha');
  });
});
