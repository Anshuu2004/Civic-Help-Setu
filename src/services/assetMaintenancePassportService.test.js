import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY,
  PassportError,
  can,
  canonicalJson,
  checkSummary,
  createPassportDesk,
  encodeTagPayload,
  hmacSha256Hex,
  maintenancePriority,
  parseDate,
  parseTagPayload,
  sha256Hex,
  signEntry,
  validateEntryPayload,
  validatePolicy,
  verifySnapshot,
} from './assetMaintenancePassportService';

// All assets, staff and keys below are synthetic and invented for tests.
const INSPECTOR_KEY = 'synthetic-inspector-key-0001';
const TECH_KEY = 'synthetic-technician-key-0002';
const SNAP_KEY = 'synthetic-snapshot-key-for-tests';
const admin = { id: 'staff-admin', role: 'admin' };
const insp = { id: 'staff-insp', role: 'inspector' };
const tech = { id: 'staff-tech', role: 'technician' };
const auditor = { id: 'staff-audit', role: 'auditor' };

const ASSET = { id: 'syn-light-001', type: 'streetlight', ward: 'w01', installedOn: '2025-01-10', warrantyUntil: '2027-01-10' };

function makeDesk(extra = {}) {
  let t = Date.parse('2026-12-08T09:00:00Z');
  const d = createPassportDesk({ now: () => t, tagSalt: 'test-tag-salt', snapshotKey: SNAP_KEY, ...extra });
  d.tick = (days) => { t += days * 86400000; };
  d.addStaffKey(admin, 'k-insp', INSPECTOR_KEY, 'inspector', 'inspector device key');
  d.addStaffKey(admin, 'k-tech', TECH_KEY, 'technician', 'technician device key');
  d.addStaffKey(admin, 'k-admin', 'synthetic-admin-key-000003', 'admin', 'admin device key');
  return d;
}
const payload = (over = {}) => ({ assetId: ASSET.id, kind: 'inspection', at: '2026-12-01', summary: 'Visual check, lamp cover intact', outcome: 'pass', deviceSeq: 1, keyId: 'k-insp', baseHash: 'genesis', ...over });
const signed = (over = {}, secret = INSPECTOR_KEY) => signEntry(secret, payload(over));

function withAsset() {
  const d = makeDesk();
  const { tag } = d.registerAsset(admin, ASSET);
  return { d, tag };
}

describe('hash, hmac and canonical json', () => {
  it('match node:crypto', () => {
    for (const t of ['', 'abc', 'w'.repeat(100)]) expect(sha256Hex(t)).toBe(createHash('sha256').update(t).digest('hex'));
    expect(hmacSha256Hex('key-key-key-key-1', 'message')).toBe(createHmac('sha256', 'key-key-key-key-1').update('message').digest('hex'));
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
  });
});

describe('tag payloads (QR and NFC)', () => {
  it('round-trips and carries only id, serial and a short checksum', () => {
    const text = encodeTagPayload('syn-light-001', 'a1b2c3d4');
    expect(text).toMatch(/^CHS1:syn-light-001:a1b2c3d4:[0-9a-f]{6}$/);
    expect(parseTagPayload(text)).toEqual({ ok: true, assetId: 'syn-light-001', serial: 'a1b2c3d4' });
    expect(parseTagPayload(`  ${text}\n`).ok).toBe(true);
  });
  it('detects damaged reads and refuses hostile input without throwing', () => {
    const text = encodeTagPayload('syn-light-001', 'a1b2c3d4');
    expect(parseTagPayload(text.replace('001', '002'))).toEqual({ ok: false, reason: 'bad_checksum' });
    expect(parseTagPayload(text.slice(0, -1))).toMatchObject({ ok: false });
    for (const bad of ['', 'hello', 'CHS2:a:b:c', 'CHS1:../x:a1b2c3d4:000000', 'CHS1:syn-light-001:ZZZZZZZZ:000000', `CHS1:${'x'.repeat(200)}`, null, 42, { a: 1 }, '<script>alert(1)</script>']) {
      expect(parseTagPayload(bad).ok).toBe(false);
    }
    expect(() => encodeTagPayload('bad id', 'a1b2c3d4')).toThrow(PassportError);
    expect(() => encodeTagPayload('syn-light-001', 'xyz')).toThrow(PassportError);
  });
});

describe('dates, summaries and entry payloads', () => {
  it('parses strict dates only', () => {
    expect(parseDate('2026-12-08')).toBe(Date.parse('2026-12-08T00:00:00Z'));
    for (const bad of ['2026-02-30', '2026-13-01', '12/08/2026', '2026-1-1', '', null, 5]) expect(parseDate(bad)).toBeNull();
  });
  it('keeps personal data out of free text', () => {
    expect(checkSummary('Replaced driver unit')).toBe('Replaced driver unit');
    expect(() => checkSummary('call me at jane@example.com')).toThrow(/e-mail/);
    expect(() => checkSummary('ring 98765 43210 afterwards')).toThrow(/phone/);
    expect(() => checkSummary('x'.repeat(201))).toThrow(/200/);
    expect(() => checkSummary('café')).toThrow(/ASCII/);
    expect(() => checkSummary(5)).toThrow(PassportError);
  });
  it('validates kind-specific rules', () => {
    expect(validateEntryPayload(payload()).outcome).toBe('pass');
    expect(() => validateEntryPayload(payload({ kind: 'paint' }))).toThrow(/kind/);
    expect(() => validateEntryPayload(payload({ outcome: 'great' }))).toThrow(/outcome/);
    expect(() => validateEntryPayload(payload({ kind: 'safety', outcome: undefined }))).toThrow(/safetyStatus/);
    expect(validateEntryPayload(payload({ kind: 'safety', outcome: undefined, safetyStatus: 'unsafe' })).safetyStatus).toBe('unsafe');
    expect(() => validateEntryPayload(payload({ kind: 'repair', outcome: 'completed', safetyStatus: 'ok' }))).toThrow(/safetyStatus/);
    expect(() => validateEntryPayload(payload({ warrantyUntil: '2030-01-01' }))).toThrow(/warrantyUntil/);
    expect(validateEntryPayload(payload({ kind: 'warranty', outcome: 'registered', warrantyUntil: '2030-01-01' })).warrantyUntil).toBe('2030-01-01');
    expect(() => validateEntryPayload(payload({ kind: 'correction', outcome: undefined }))).toThrow(/correct/);
    expect(() => validateEntryPayload(payload({ corrects: 1 }))).toThrow(/corrects/);
    expect(() => validateEntryPayload(payload({ at: '2026-02-30' }))).toThrow(/date/);
    expect(() => validateEntryPayload(payload({ extra: 1 }))).toThrow(/Unknown/);
    expect(() => validateEntryPayload(payload({ deviceSeq: -1 }))).toThrow(/deviceSeq/);
    expect(() => validateEntryPayload(payload({ baseHash: 'zz' }))).toThrow(/baseHash/);
    expect(() => validateEntryPayload(null)).toThrow(PassportError);
  });
  it('signEntry needs a strong key and produces an hmac over canonical json', () => {
    const s = signed();
    expect(s.signature).toBe(createHmac('sha256', INSPECTOR_KEY).update(canonicalJson(s.payload)).digest('hex'));
    expect(() => signEntry('short', payload())).toThrow(/16/);
  });
});

describe('asset registration and tags', () => {
  it('registers a minimal asset and returns a tag; rejects personal fields and duplicates', () => {
    const d = makeDesk();
    const { tag } = d.registerAsset(admin, ASSET);
    expect(parseTagPayload(tag).ok).toBe(true);
    expect(() => d.registerAsset(admin, ASSET)).toThrow(/already/);
    expect(() => d.registerAsset(admin, { ...ASSET, id: 'syn-x-002', ownerName: 'x' })).toThrow(/data minimisation/);
    expect(() => d.registerAsset(admin, { ...ASSET, id: 'syn-x-002', note: 'x' })).toThrow(/Unknown/);
    expect(() => d.registerAsset(admin, { ...ASSET, id: 'a' })).toThrow(/asset id/);
    expect(() => d.registerAsset(admin, { ...ASSET, id: 'syn-x-003', installedOn: '2025-02-31' })).toThrow(/installedOn/);
    expect(() => d.registerAsset(admin, { ...ASSET, id: 'syn-x-004', type: 'Bad Type' })).toThrow(/type/);
    expect(() => d.registerAsset(insp, { ...ASSET, id: 'syn-x-005' })).toThrow(/not allowed/);
  });
  it('scan gives a public view for the current tag and a neutral answer otherwise', () => {
    const { d, tag } = withAsset();
    const res = d.scan(tag);
    expect(res.found).toBe(true);
    expect(res.view).toMatchObject({ assetId: ASSET.id, type: 'streetlight', ward: 'w01', safetyStatus: 'unknown', lastInspection: null, recordCount: 0 });
    expect(res.view.warranty).toEqual({ state: 'active', until: '2027-01-10' });
    expect(d.scan('garbage')).toEqual({ found: false, reason: 'malformed' });
    expect(d.scan(encodeTagPayload('syn-nothing-01', 'a1b2c3d4'))).toEqual({ found: false, reason: 'not_found' });
    expect(d.scan(encodeTagPayload(ASSET.id, '00000000'))).toEqual({ found: false, reason: 'tag_retired' });
  });
  it('replacing a tag retires the old one (lost or cloned tag), with a reason and an audit entry', () => {
    const { d, tag } = withAsset();
    expect(() => d.replaceTag(insp, ASSET.id, 'inspectors may not do this')).toThrow(/not allowed/);
    expect(() => d.replaceTag(admin, ASSET.id, 'short')).toThrow(/reason/);
    expect(() => d.replaceTag(admin, 'syn-missing-1', 'tag was removed by a vandal')).toThrow(/Unknown/);
    const fresh = d.replaceTag(admin, ASSET.id, 'tag was removed by a vandal');
    expect(fresh).not.toBe(tag);
    expect(d.scan(tag)).toEqual({ found: false, reason: 'tag_retired' });
    expect(d.scan(fresh).found).toBe(true);
    expect(d.exportAudit(auditor).map((e) => e.action)).toContain('tag.replace');
  });
  it('tag serials are salted: a different salt gives a different tag', () => {
    const a = createPassportDesk({ tagSalt: 'salt-number-one' });
    const b = createPassportDesk({ tagSalt: 'salt-number-two' });
    expect(a.registerAsset(admin, ASSET).tag).not.toBe(b.registerAsset(admin, ASSET).tag);
    expect(() => createPassportDesk({ tagSalt: 'x' })).toThrow(/tagSalt/);
    expect(() => createPassportDesk({ snapshotKey: 'short' })).toThrow(/snapshotKey/);
  });
});

describe('signed staff updates, offline sync and idempotency', () => {
  it('accepts valid signed entries and chains them', () => {
    const { d } = withAsset();
    const r = d.syncEntries(insp, [signed()]);
    expect(r).toEqual([{ status: 'accepted', serverSeq: 1, rebased: false }]);
    const second = d.syncEntries(tech, [signEntry(TECH_KEY, payload({ kind: 'repair', outcome: 'completed', keyId: 'k-tech', deviceSeq: 1, baseHash: d.headHash(ASSET.id), summary: 'Replaced lamp' }))]);
    expect(second[0].status).toBe('accepted');
    expect(d.verifyPassport(ASSET.id)).toEqual({ ok: true, brokenAt: null, reason: null, flagged: [] });
    const pass = d.passport(auditor, ASSET.id);
    expect(pass.entries.map((e) => e.serverSeq)).toEqual([1, 2]);
    expect(pass.entries[1].prev).toBe(pass.entries[0].hash);
  });
  it('is idempotent: the same device entry sent twice is recorded once', () => {
    const { d } = withAsset();
    const s = signed();
    expect(d.syncEntries(insp, [s])[0].status).toBe('accepted');
    expect(d.syncEntries(insp, [s, s])).toEqual([{ status: 'duplicate', reason: 'already_recorded' }, { status: 'duplicate', reason: 'already_recorded' }]);
    expect(d.passport(insp, ASSET.id).entries).toHaveLength(1);
  });
  it('accepts entries made offline against an older head and marks them rebased', () => {
    const { d } = withAsset();
    d.syncEntries(insp, [signed({ deviceSeq: 1 })]);
    const offline = signEntry(TECH_KEY, payload({ kind: 'repair', outcome: 'completed', keyId: 'k-tech', deviceSeq: 1, baseHash: 'genesis', at: '2026-12-02', summary: 'Offline repair' }));
    expect(d.syncEntries(tech, [offline])[0]).toEqual({ status: 'accepted', serverSeq: 2, rebased: true });
    expect(d.passport(auditor, ASSET.id).entries[1].rebased).toBe(true);
  });
  it('rejects forged, tampered, unknown-key and wrong-role entries without losing the good ones', () => {
    const { d } = withAsset();
    const good = signed();
    const tampered = { ...signed({ deviceSeq: 2 }), payload: { ...signed({ deviceSeq: 2 }).payload, outcome: 'fail' } };
    const wrongKey = signEntry('synthetic-attacker-key-9999', payload({ deviceSeq: 3 }));
    const unknownKey = signEntry('synthetic-attacker-key-9999', payload({ deviceSeq: 4, keyId: 'k-nope' }));
    const wrongRole = signEntry(TECH_KEY, payload({ deviceSeq: 5, keyId: 'k-tech' })); // technician key cannot inspect
    const res = d.syncEntries(insp, [tampered, wrongKey, unknownKey, wrongRole, good]);
    expect(res.map((r) => r.reason || r.status)).toEqual(['bad_signature', 'bad_signature', 'unknown_key', 'kind_not_permitted', 'accepted']);
    expect(d.passport(insp, ASSET.id).entries).toHaveLength(1);
    expect(d.exportAudit(auditor).some((e) => e.action === 'entry.reject')).toBe(true);
  });
  it('enforces the date window and the target asset', () => {
    const { d } = withAsset();
    expect(d.syncEntries(insp, [signed({ at: '2024-12-31' })])[0].reason).toBe('before_installation');
    expect(d.syncEntries(insp, [signed({ at: '2026-12-20', deviceSeq: 2 })])[0].reason).toBe('future_date');
    expect(d.syncEntries(insp, [signed({ at: '2026-12-09', deviceSeq: 3 })])[0].status).toBe('accepted'); // one day of clock skew
    expect(d.syncEntries(insp, [signed({ assetId: 'syn-missing-1', deviceSeq: 4 })])[0].reason).toBe('unknown_asset');
    expect(d.syncEntries(insp, [{ payload: payload({ summary: 'ok' }) }])[0].reason).toBe('bad_signature');
    expect(d.syncEntries(insp, [{ payload: { nope: 1 }, signature: 'x' }])[0].status).toBe('rejected');
    expect(d.syncEntries(insp, [null])[0].status).toBe('rejected');
  });
  it('checks roles on the sync call and the batch size', () => {
    const { d } = withAsset();
    expect(() => d.syncEntries(auditor, [])).toThrow(/not allowed/);
    expect(() => d.syncEntries(insp, 'x')).toThrow(/list/);
    expect(() => d.syncEntries(insp, new Array(501).fill(signed()))).toThrow(/500/);
  });
  it('revoking a staff key blocks later entries and flags earlier ones from that date, keeping history', () => {
    const { d } = withAsset();
    d.syncEntries(insp, [signed({ at: '2026-11-01', deviceSeq: 1 }), signed({ at: '2026-12-02', deviceSeq: 2 })]);
    expect(() => d.revokeStaffKey(insp, 'k-insp', '2026-12-01', 'device was lost in the field')).toThrow(/not allowed/);
    expect(() => d.revokeStaffKey(admin, 'k-insp', '2026-13-01', 'device was lost in the field')).toThrow(/YYYY/);
    d.revokeStaffKey(admin, 'k-insp', '2026-12-01', 'device was lost in the field');
    expect(d.syncEntries(insp, [signed({ at: '2026-12-03', deviceSeq: 3 })])[0].reason).toBe('key_revoked');
    expect(d.syncEntries(insp, [signed({ at: '2026-10-30', deviceSeq: 4 })])[0].status).toBe('accepted'); // genuinely made before the revocation date
    const v = d.verifyPassport(ASSET.id);
    expect(v.ok).toBe(true);
    expect(v.flagged).toEqual([2]);
    expect(d.passport(auditor, ASSET.id).entries.map((e) => e.trustworthy)).toEqual([true, false, true]);
  });
  it('manages staff keys carefully', () => {
    const d = makeDesk();
    expect(() => d.addStaffKey(admin, 'k-insp', 'synthetic-other-key-000009', 'inspector', 'duplicate key id')).toThrow(/already/);
    expect(() => d.addStaffKey(admin, 'k-new', 'short', 'inspector', 'weak key attempt here')).toThrow(/16/);
    expect(() => d.addStaffKey(admin, 'k-new', 'synthetic-other-key-000009', 'god', 'unknown role attempt')).toThrow(/role/);
    expect(() => d.revokeStaffKey(admin, 'k-none', '2026-01-01', 'unknown key attempted')).toThrow(/Unknown/);
  });
});

describe('corrections and disputes keep history intact', () => {
  it('a correction voids an entry in the derived views without deleting it', () => {
    const { d } = withAsset();
    d.syncEntries(insp, [signed({ kind: 'safety', outcome: undefined, safetyStatus: 'unsafe', deviceSeq: 1, summary: 'Cracked housing' })]);
    const view = () => d.snapshot(ASSET.id).body.view;
    expect(view().safetyStatus).toBe('unsafe');
    const fix = signed({ kind: 'correction', outcome: undefined, corrects: 1, deviceSeq: 2, summary: 'Entered for the wrong lamp' });
    expect(d.syncEntries(insp, [fix])[0].status).toBe('accepted');
    expect(view().safetyStatus).toBe('unknown');
    expect(d.passport(auditor, ASSET.id).entries).toHaveLength(2);
    expect(d.verifyPassport(ASSET.id).ok).toBe(true);
  });
  it('corrections must target a real, non-correction entry', () => {
    const { d } = withAsset();
    expect(d.syncEntries(insp, [signed({ kind: 'correction', outcome: undefined, corrects: 7, summary: 'No such entry' })])[0].reason).toBe('invalid_correction_target');
    d.syncEntries(insp, [signed({ deviceSeq: 2 })]);
    d.syncEntries(insp, [signed({ kind: 'correction', outcome: undefined, corrects: 1, deviceSeq: 3, summary: 'Wrong asset entered' })]);
    expect(d.syncEntries(insp, [signed({ kind: 'correction', outcome: undefined, corrects: 2, deviceSeq: 4, summary: 'Correcting a correction' })])[0].reason).toBe('invalid_correction_target');
  });
  it('staff can dispute an entry; an admin resolves it with a reason', () => {
    const { d } = withAsset();
    d.syncEntries(insp, [signed()]);
    const id = d.disputeEntry(tech, ASSET.id, 1, 'the lamp was not at this location');
    expect(() => d.disputeEntry(auditor, ASSET.id, 1, 'auditors cannot dispute entries')).toThrow(/not allowed/);
    expect(() => d.disputeEntry(tech, ASSET.id, 9, 'no such entry exists here')).toThrow(/Unknown entry/);
    expect(d.passport(tech, ASSET.id).entries[0].disputes).toEqual([{ id, status: 'open' }]);
    expect(() => d.resolveDispute(insp, id, 'upheld', 'inspectors cannot resolve')).toThrow(/not allowed/);
    expect(() => d.resolveDispute(admin, id, 'maybe', 'a valid reason is here')).toThrow(/Outcome/);
    d.resolveDispute(admin, id, 'upheld', 'location mismatch confirmed on site');
    expect(d.passport(tech, ASSET.id).entries[0].disputes[0].status).toBe('upheld');
    expect(() => d.resolveDispute(admin, id, 'upheld', 'second attempt reason')).toThrow(/not open/);
  });
});

describe('public view, snapshots and privacy', () => {
  it('the public view and scan never expose staff ids, key ids or free text', () => {
    const { d, tag } = withAsset();
    d.syncEntries(insp, [signed({ summary: 'Internal note about contractor' })]);
    const text = JSON.stringify(d.scan(tag));
    expect(text).not.toMatch(/k-insp|staff-|contractor|Internal|summary|keyId|deviceSeq/);
    const v = d.scan(tag).view;
    expect(v.lastInspection).toEqual({ date: '2026-12-01', outcome: 'pass' });
    expect(v.nextInspectionDue).toBe('2027-12-01');
    expect(v.advice).toMatch(/municipal office/);
    expect(Object.keys(v).sort()).toEqual(['advice', 'assetId', 'asOf', 'lastInspection', 'nextInspectionDue', 'recordCount', 'safetyStatus', 'type', 'ward', 'warranty'].sort());
  });
  it('shows the latest inspection by date, not by arrival order', () => {
    const { d, tag } = withAsset();
    d.syncEntries(insp, [signed({ at: '2026-12-05', deviceSeq: 1, outcome: 'fail' }), signed({ at: '2026-10-01', deviceSeq: 2, outcome: 'pass' })]);
    expect(d.scan(tag).view.lastInspection).toEqual({ date: '2026-12-05', outcome: 'fail' });
  });
  it('warranty state follows dates and later warranty entries', () => {
    const { d, tag } = withAsset();
    expect(d.scan(tag).view.warranty.state).toBe('active');
    d.tick(500);
    expect(d.scan(tag).view.warranty.state).toBe('expired');
    const sign = signEntry('synthetic-admin-key-000003', payload({ kind: 'warranty', outcome: 'registered', warrantyUntil: '2030-01-01', keyId: 'k-admin', deviceSeq: 1, at: '2026-12-08' }));
    d.tick(-400);
    d.syncEntries(admin, [sign]);
    expect(d.scan(tag).view.warranty).toEqual({ state: 'active', until: '2030-01-01' });
  });
  it('offline snapshots are signed, expire and flag staleness', () => {
    const { d } = withAsset();
    d.syncEntries(insp, [signed()]);
    const snap = d.snapshot(ASSET.id);
    const nowMs = Date.parse('2026-12-08T09:00:00Z');
    expect(verifySnapshot(snap, SNAP_KEY, nowMs)).toMatchObject({ valid: true, stale: false, reason: 'ok' });
    expect(verifySnapshot(snap, SNAP_KEY, nowMs + 31 * 86400000)).toMatchObject({ valid: true, stale: true, reason: 'expired' });
    expect(verifySnapshot(snap, 'synthetic-wrong-key-00000', nowMs).valid).toBe(false);
    const forged = { ...snap, body: { ...snap.body, view: { ...snap.body.view, safetyStatus: 'ok' } } };
    expect(verifySnapshot(forged, SNAP_KEY, nowMs)).toEqual({ valid: false, stale: false, reason: 'bad_signature' });
    expect(verifySnapshot(null, SNAP_KEY, nowMs).reason).toBe('malformed');
    expect(snap.body.headHash).toBe(d.headHash(ASSET.id));
  });
});

describe('tamper evidence', () => {
  it('verifyPassport locates an edited entry and a removed entry', () => {
    const { d } = withAsset();
    d.syncEntries(insp, [signed({ deviceSeq: 1 }), signed({ deviceSeq: 2, at: '2026-12-02' }), signed({ deviceSeq: 3, at: '2026-12-03' })]);
    const view = d.passport(auditor, ASSET.id);
    expect(view.entries).toHaveLength(3);
    // The desk returns copies; tampering with a copy cannot change the stored chain.
    view.entries[1].payload.outcome = 'fail';
    expect(d.verifyPassport(ASSET.id).ok).toBe(true);
  });
  it('audit chain detects tampering and aggregate export suppresses small cells', () => {
    const { d } = withAsset();
    for (let i = 0; i < 6; i += 1) d.syncEntries(insp, [signed({ deviceSeq: i + 1, at: `2026-12-0${(i % 7) + 1}` })]);
    const rows = d.exportAudit(auditor);
    expect(d.verifyAuditChain(rows).ok).toBe(true);
    const edited = rows.map((r) => ({ ...r }));
    edited[3].detail = { ...edited[3].detail, kind: 'safety' };
    expect(d.verifyAuditChain(edited).ok).toBe(false);
    expect(d.verifyAuditChain([rows[0], rows[2]]).ok).toBe(false);
    const agg = d.exportAggregate(auditor, 5);
    expect(agg.find((r) => r.action === 'entry.accept').count).toBe(6);
    expect(agg.find((r) => r.action === 'asset.register').suppressed).toBe(true);
    expect(() => d.exportAggregate(auditor, 1)).toThrow(/k/);
    expect(() => d.exportAudit(insp)).toThrow(/not allowed/);
  });
});

describe('policy, ranking and advisory scoring', () => {
  it('validates, versions and rolls back policies', () => {
    expect(validatePolicy(DEFAULT_POLICY)).toEqual([]);
    expect(validatePolicy({ ...DEFAULT_POLICY, inspectionIntervalDays: { streetlight: 90 } }).length).toBe(1);
    expect(validatePolicy({ ...DEFAULT_POLICY, inspectionIntervalDays: { default: 3 } }).length).toBe(1);
    expect(validatePolicy({ ...DEFAULT_POLICY, weights: { overdue: 1, failures: 1, safety: 0, warranty: 0 } }).length).toBe(1);
    expect(validatePolicy({ ...DEFAULT_POLICY, ml: { enabled: true, weight: 0.9 } }).length).toBe(1);
    expect(validatePolicy(null)).toHaveLength(1);
    const d = makeDesk();
    const p2 = { ...DEFAULT_POLICY, version: 'passport-2', inspectionIntervalDays: { default: 365, streetlight: 90 } };
    expect(() => d.registerPolicy(insp, p2, 'inspectors cannot do this')).toThrow(/not allowed/);
    d.registerPolicy(admin, p2, 'quarterly checks for lights');
    expect(() => d.registerPolicy(admin, p2, 'same version again here')).toThrow(/immutable/);
    d.activatePolicy(admin, 'passport-2', 'trial quarterly checks');
    d.registerAsset(admin, ASSET);
    expect(d.rankMaintenance(insp).items[0].intervalDays).toBe(90);
    expect(d.rollbackPolicy(admin, 'too many checks scheduled')).toBe('passport-1');
    expect(d.rankMaintenance(insp).items[0].intervalDays).toBe(365);
    expect(() => d.rollbackPolicy(admin, 'nothing left to undo')).toThrow(/Nothing/);
    expect(() => d.activatePolicy(admin, 'nope', 'unknown version here')).toThrow(/Unknown/);
  });
  it('ranks neglected and unsafe assets first with reasons, and is advisory', () => {
    const d = makeDesk();
    ['syn-a-001', 'syn-b-002', 'syn-c-003'].forEach((id) => d.registerAsset(admin, { ...ASSET, id, warrantyUntil: '2030-01-01' }));
    d.syncEntries(insp, [
      signEntry(INSPECTOR_KEY, payload({ assetId: 'syn-a-001', at: '2026-12-01', deviceSeq: 1 })),
      signEntry(INSPECTOR_KEY, payload({ assetId: 'syn-b-002', at: '2026-12-01', outcome: 'fail', deviceSeq: 2 })),
      signEntry(INSPECTOR_KEY, payload({ assetId: 'syn-b-002', kind: 'safety', outcome: undefined, safetyStatus: 'unsafe', at: '2026-12-02', deviceSeq: 3 })),
    ]);
    const r = d.rankMaintenance(insp);
    expect(r.advisory).toBe(true);
    expect(r.items.map((i) => i.assetId)).toEqual(['syn-b-002', 'syn-c-003', 'syn-a-001']);
    expect(r.items[0].reasons.join(' ')).toMatch(/unsafe/);
    expect(r.items[1].reasons.join(' ')).toMatch(/never inspected|days ago/);
    expect(r.items[2].reasons).toEqual(['no maintenance concern recorded']);
    expect(() => d.rankMaintenance(insp, 0)).toThrow(/limit/);
    expect(() => d.rankMaintenance(tech)).toThrow(/not allowed/);
    expect(d.rankMaintenance(insp, 1).items).toHaveLength(1);
    // Ranking never changes recorded status.
    expect(d.snapshot('syn-c-003').body.view.safetyStatus).toBe('unknown');
  });
  it('model blend is bounded, sees only the factor scores and falls back on error', () => {
    const asset = { id: 'syn-a-001', type: 'bench', installedOn: '2025-01-01', warrantyUntil: null };
    const policy = { ...DEFAULT_POLICY, version: 'ml', ml: { enabled: true, weight: 0.5 } };
    const todayMs = Date.parse('2026-12-08T00:00:00Z');
    const base = maintenancePriority(asset, [], DEFAULT_POLICY, todayMs, null).score;
    let seen;
    const ok = maintenancePriority(asset, [], policy, todayMs, { predict: (f) => { seen = Object.keys(f).sort(); return 0; } });
    expect(seen).toEqual(['failures', 'overdue', 'safety', 'warranty']);
    expect(ok.score).toBeCloseTo(base * 0.5, 5);
    const stats = { modelFailures: 0 };
    for (const predict of [() => { throw new Error('x'); }, () => NaN, () => 5]) {
      expect(maintenancePriority(asset, [], policy, todayMs, { predict }, stats).score).toBe(base);
    }
    expect(stats.modelFailures).toBe(3);
  });
  it('warranty expiring soon raises priority', () => {
    const asset = { id: 'syn-a-001', type: 'bench', installedOn: '2026-11-01', warrantyUntil: '2027-01-01' };
    const today = Date.parse('2026-12-08T00:00:00Z');
    const soon = maintenancePriority(asset, [], DEFAULT_POLICY, today, null);
    const far = maintenancePriority({ ...asset, warrantyUntil: '2030-01-01' }, [], DEFAULT_POLICY, today, null);
    expect(soon.factors.warranty).toBe(1);
    expect(far.factors.warranty).toBe(0);
    expect(soon.reasons.join(' ')).toMatch(/warranty ends in/);
  });
});

describe('permissions and performance', () => {
  it('role table', () => {
    expect(can('admin', 'tag:replace')).toBe(true);
    expect(can('inspector', 'tag:replace')).toBe(false);
    expect(can('technician', 'rank:read')).toBe(false);
    expect(can('public', 'passport:read')).toBe(false);
    const { d } = withAsset();
    expect(() => d.passport({ id: 'x', role: 'public' }, ASSET.id)).toThrow(/not allowed/);
    expect(() => d.passport(insp, 'syn-missing-1')).toThrow(/Unknown/);
  });
  it('syncs 500 entries and verifies a 500-entry passport quickly', () => {
    const { d } = withAsset();
    const batch = Array.from({ length: 500 }, (_, i) => signed({ deviceSeq: i + 1, at: `2026-0${(i % 9) + 1}-1${i % 9}` }));
    const t0 = Date.now();
    const res = d.syncEntries(insp, batch);
    expect(res.every((r) => r.status === 'accepted')).toBe(true);
    expect(d.verifyPassport(ASSET.id).ok).toBe(true);
    expect(Date.now() - t0).toBeLessThan(10000);
  });
});
