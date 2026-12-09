import { describe, expect, it } from 'vitest';
import {
  DebrisTraceError,
  DEFAULT_CONFIG,
  createDebrisTraceability,
  detectWeightAnomalies,
  evaluateAnomalyDetection,
  normalizePlate,
  signEvent,
  validateConfig,
  verifyAuditChain,
  wilsonInterval,
} from './debrisTraceabilityService';

// All fixtures below are synthetic: invented ids, plates, keys and weights.
const T0 = Date.parse('2026-12-08T10:00:00Z');
const TOKEN_SALT = 'synthetic-token-salt-0001';
const VEHICLE_SALT = 'synthetic-vehicle-salt-01';
const SECRETS = {
  'K-TRN': 'secret-transporter-0001',
  'K-WB1': 'secret-weighbridge-0001',
  'K-FAC1': 'secret-facility-000001',
  'K-WB2': 'secret-weighbridge-0002',
  'K-FAC2': 'secret-facility-000002',
  'K-WB4': 'secret-weighbridge-0004',
};

const admin = { id: 'ad-1', role: 'admin' };
const authority = { id: 'auth-1', role: 'authority' };
const auditor = { id: 'aud-1', role: 'auditor' };
const gen = { id: 'gen-1', role: 'generator' };
const gen2 = { id: 'gen-2', role: 'generator' };
const trans = { id: 'tr-1', role: 'transporter', partyId: 'TRN-1' };
const trans2 = { id: 'tr-2', role: 'transporter', partyId: 'TRN-2' };
const fac1 = { id: 'fa-1', role: 'facility', partyId: 'FAC-1' };
const officer = { id: 'wo-1', role: 'ward_officer', wards: ['W1'] };
const publicUser = { id: 'pub', role: 'public' };

function setup(config = {}) {
  const clock = { t: T0 };
  const reg = createDebrisTraceability({ config, now: () => clock.t, tokenSalt: TOKEN_SALT, vehicleSalt: VEHICLE_SALT });
  reg.registerFacility(admin, { id: 'FAC-1', type: 'recycling_plant', ward: 'W1', acceptedCategories: ['concrete', 'soil_sand', 'brick_masonry'], dailyCapacityTonnes: 100, validUntil: '2027-12-31' });
  reg.registerFacility(admin, { id: 'FAC-2', type: 'landfill', ward: 'W2', acceptedCategories: ['mixed'], dailyCapacityTonnes: 100, validUntil: '2027-12-31' });
  const keySpec = [['K-TRN', 'transporter', 'TRN-1'], ['K-WB1', 'weighbridge', 'FAC-1'], ['K-FAC1', 'facility', 'FAC-1'], ['K-WB2', 'weighbridge', 'FAC-2'], ['K-FAC2', 'facility', 'FAC-2']];
  for (const [keyId, partyType, partyId] of keySpec) reg.registerKey(admin, { keyId, partyType, partyId, secret: SECRETS[keyId], validFrom: '2026-01-01', validUntil: '2027-12-31' });
  const { vehicleRef } = reg.registerVehicle(trans, { plate: 'DL 1C 4567' });
  const job = reg.requestJob(gen, { siteRef: 'SITE-9', ward: 'W1', categories: [{ category: 'concrete', estimatedTonnes: 10 }, { category: 'soil_sand', estimatedTonnes: 5 }], validFrom: '2026-12-01', validUntil: '2026-12-31' });
  reg.approveJob(authority, job.id, { decision: 'approve', facilityIds: ['FAC-1'], transporterId: 'TRN-1', reason: 'site plan checked' });
  return { reg, clock, vehicleRef, jobId: job.id };
}
function newTrip(ctx) {
  return ctx.reg.createTrip(trans, ctx.jobId, { vehicleRef: ctx.vehicleRef });
}
let n = 0;
const nonce = () => {
  n += 1;
  return `NONCE${String(n).padStart(6, '0')}`;
};
const at = (h, m = 0) => `2026-12-08T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`;
function pickup(ctx, tripId, over = {}) {
  return signEvent(SECRETS['K-TRN'], 'K-TRN', { tripId, type: 'pickup', at: at(8), nonce: nonce(), declaredKg: 8000, category: 'concrete', vehicleRef: ctx.vehicleRef, ...over });
}
function weigh(tripId, over = {}, key = 'K-WB1') {
  return signEvent(SECRETS[key], key, { tripId, type: 'weighbridge', at: at(9), nonce: nonce(), facilityId: 'FAC-1', grossKg: 15000, tareKg: 7000, ticketNo: `T-${nonce()}`, ...over });
}
function dispose(tripId, over = {}, key = 'K-FAC1') {
  return signEvent(SECRETS[key], key, { tripId, type: 'disposal', at: at(9, 30), nonce: nonce(), facilityId: 'FAC-1', acceptedKg: 8000, ...over });
}
function fullTrip(ctx, over = {}) {
  const { tripId, token } = newTrip(ctx);
  ctx.reg.submitEvent(trans, pickup(ctx, tripId, over.pickup));
  ctx.reg.submitEvent(fac1, weigh(tripId, over.weigh));
  ctx.reg.submitEvent(fac1, dispose(tripId, over.dispose));
  return { tripId, token };
}
const codes = (ctx, tripId) => ctx.reg.tripView(authority, tripId).flags.map((f) => f.code);

describe('configuration and helpers', () => {
  it('validates configuration and requires salts', () => {
    expect(validateConfig().weightTolerance).toBe(DEFAULT_CONFIG.weightTolerance);
    expect(() => validateConfig({ weightTolerance: 0 })).toThrow(DebrisTraceError);
    expect(() => validateConfig({ maxTransitHours: 0 })).toThrow();
    expect(() => validateConfig(3)).toThrow();
    expect(() => createDebrisTraceability({ tokenSalt: 'short', vehicleSalt: VEHICLE_SALT })).toThrow(/tokenSalt/);
    expect(() => createDebrisTraceability({ tokenSalt: TOKEN_SALT })).toThrow(/vehicleSalt/);
  });
  it('normalises plates and computes intervals', () => {
    expect(normalizePlate('dl-1c 4567')).toBe('DL1C4567');
    expect(normalizePlate('x')).toBeNull();
    expect(normalizePlate('!!!!!!')).toBeNull();
    expect(normalizePlate(5)).toBeNull();
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1, n: 0 });
    expect(wilsonInterval(5, 10).high).toBeGreaterThan(wilsonInterval(50, 100).high - 1);
  });
  it('signs deterministically', () => {
    const a = signEvent('secret-secret-secret', 'K', { b: 1, a: 2 });
    const b = signEvent('secret-secret-secret', 'K', { a: 2, b: 1 });
    expect(a.signature).toBe(b.signature);
    expect(signEvent('another-secret-value', 'K', { a: 2, b: 1 }).signature).not.toBe(a.signature);
  });
});

describe('registry management', () => {
  it('only admins manage the registry and inputs are validated', () => {
    const { reg } = setup();
    expect(() => reg.registerFacility(authority, { id: 'F9' })).toThrow(/cannot/);
    expect(() => reg.registerFacility(admin, { id: 'FAC-1', type: 'landfill', ward: 'W1', acceptedCategories: ['mixed'], dailyCapacityTonnes: 1, validUntil: '2027-01-01' })).toThrow(/exists/);
    const base = { id: 'F9', type: 'landfill', ward: 'W1', acceptedCategories: ['mixed'], dailyCapacityTonnes: 10, validUntil: '2027-01-01' };
    for (const bad of [{ ...base, type: 'pit' }, { ...base, acceptedCategories: [] }, { ...base, acceptedCategories: ['gold'] }, { ...base, dailyCapacityTonnes: 0 }, { ...base, validUntil: '2027-02-30' }, { ...base, ward: '!' }, { ...base, ownerName: 'x' }, null]) {
      expect(() => reg.registerFacility(admin, bad)).toThrow(DebrisTraceError);
    }
    expect(() => reg.registerKey(admin, { keyId: 'K-TRN', partyType: 'transporter', partyId: 'X', secret: 'secret-secret-secret', validFrom: '2026-01-01', validUntil: '2026-12-31' })).toThrow(/duplicate/);
    expect(() => reg.registerKey(admin, { keyId: 'K-NEW', partyType: 'driver', partyId: 'X', secret: 'secret-secret-secret', validFrom: '2026-01-01', validUntil: '2026-12-31' })).toThrow(/partyType/);
    expect(() => reg.registerKey(admin, { keyId: 'K-NEW', partyType: 'transporter', partyId: 'X', secret: 'short', validFrom: '2026-01-01', validUntil: '2026-12-31' })).toThrow(/secret/);
    expect(() => reg.registerKey(admin, { keyId: 'K-NEW', partyType: 'transporter', partyId: 'X', secret: 'secret-secret-secret', validFrom: '2026-06-01', validUntil: '2026-01-31' })).toThrow(/validity/);
    expect(() => reg.setFacilityStatus(admin, 'NOPE', { status: 'suspended', reason: 'unknown here' })).toThrow(/unknown/);
    expect(() => reg.setFacilityStatus(admin, 'FAC-1', { status: 'broken', reason: 'bad status' })).toThrow(/status/);
    expect(() => reg.revokeKey(admin, 'K-NOPE', { effectiveAt: at(1), reason: 'unknown key here' })).toThrow(/unknown/);
    expect(() => reg.revokeKey(admin, 'K-TRN', { effectiveAt: 'soon', reason: 'bad time given' })).toThrow(/effectiveAt/);
  });
  it('never stores or returns the plate and gives stable salted references', () => {
    const ctx = setup();
    const again = ctx.reg.registerVehicle(trans, { plate: 'dl1c4567' });
    expect(again.vehicleRef).toBe(ctx.vehicleRef);
    const other = createDebrisTraceability({ tokenSalt: TOKEN_SALT, vehicleSalt: 'a-different-vehicle-salt' });
    expect(other.registerVehicle(trans, { plate: 'DL1C4567' }).vehicleRef).not.toBe(ctx.vehicleRef);
    const { tripId } = newTrip(ctx);
    const everything = JSON.stringify([ctx.reg.tripView(authority, tripId), ctx.reg.exportAudit(admin), ctx.reg.exportReport(authority, {}).body]);
    expect(everything).not.toMatch(/DL1C4567|DL 1C 4567/i);
    expect(() => ctx.reg.registerVehicle(trans, { plate: '??' })).toThrow(/plate/);
    expect(() => ctx.reg.registerVehicle(gen, { plate: 'DL1C4567' })).toThrow(/cannot/);
  });
});

describe('job requests and approval', () => {
  it('validates requests and rejects personal fields', () => {
    const { reg } = setup();
    const base = { siteRef: 'SITE-1', ward: 'W1', categories: [{ category: 'concrete', estimatedTonnes: 1 }], validFrom: '2026-12-01', validUntil: '2026-12-31' };
    expect(reg.requestJob(gen, base).status).toBe('requested');
    for (const bad of [
      { ...base, ownerName: 'A. Person' }, { ...base, phone: '999' }, { ...base, siteRef: 'bad ref' }, { ...base, ward: '!' }, { ...base, categories: [] },
      { ...base, categories: [{ category: 'gold', estimatedTonnes: 1 }] }, { ...base, categories: [{ category: 'concrete', estimatedTonnes: 1 }, { category: 'concrete', estimatedTonnes: 1 }] },
      { ...base, categories: [{ category: 'concrete', estimatedTonnes: -1 }] }, { ...base, validUntil: '2025-01-01' }, { ...base, validFrom: '2026-01-01', validUntil: '2028-01-01' }, null,
    ]) expect(() => reg.requestJob(gen, bad)).toThrow(DebrisTraceError);
    expect(() => reg.requestJob(trans, base)).toThrow(/cannot/);
  });
  it('approves only with active facilities that accept every category', () => {
    const { reg } = setup();
    const j = reg.requestJob(gen, { siteRef: 'S2', ward: 'W1', categories: [{ category: 'mixed', estimatedTonnes: 3 }], validFrom: '2026-12-01', validUntil: '2026-12-31' });
    expect(() => reg.approveJob(gen, j.id, { decision: 'approve', facilityIds: ['FAC-1'], transporterId: 'TRN-1', reason: 'not allowed' })).toThrow(/cannot/);
    expect(() => reg.approveJob(authority, j.id, { decision: 'approve', facilityIds: ['FAC-1'], transporterId: 'TRN-1', reason: 'wrong facility' })).toThrow(/accepts mixed/);
    expect(() => reg.approveJob(authority, j.id, { decision: 'approve', facilityIds: ['NOPE'], transporterId: 'TRN-1', reason: 'unknown facility' })).toThrow(/not active/);
    expect(() => reg.approveJob(authority, j.id, { decision: 'approve', facilityIds: [], transporterId: 'TRN-1', reason: 'no facility here' })).toThrow(/at least one/);
    expect(() => reg.approveJob(authority, j.id, { decision: 'approve', facilityIds: ['FAC-2'], transporterId: 'bad id', reason: 'bad transporter' })).toThrow(/transporterId/);
    expect(() => reg.approveJob(authority, j.id, { decision: 'approve', facilityIds: ['FAC-2'], transporterId: 'TRN-1', reason: '' })).toThrow(/reason/);
    reg.setFacilityStatus(admin, 'FAC-2', { status: 'suspended', reason: 'inspection pending' });
    expect(() => reg.approveJob(authority, j.id, { decision: 'approve', facilityIds: ['FAC-2'], transporterId: 'TRN-1', reason: 'suspended one' })).toThrow(/not active/);
    reg.setFacilityStatus(admin, 'FAC-2', { status: 'active', reason: 'inspection passed' });
    expect(reg.approveJob(authority, j.id, { decision: 'approve', facilityIds: ['FAC-2'], transporterId: 'TRN-1', reason: 'landfill accepts mixed' }).status).toBe('approved');
    expect(() => reg.approveJob(authority, j.id, { decision: 'reject', reason: 'second decision' })).toThrow(/awaiting/);
    const j2 = reg.requestJob(gen, { siteRef: 'S3', ward: 'W1', categories: [{ category: 'mixed', estimatedTonnes: 3 }], validFrom: '2026-12-01', validUntil: '2026-12-31' });
    expect(reg.approveJob(authority, j2.id, { decision: 'reject', reason: 'incomplete application' }).status).toBe('rejected');
    expect(() => reg.approveJob(authority, j2.id, { decision: 'maybe', reason: 'bad decision' })).toThrow();
    expect(() => reg.approveJob(authority, 'JOB-99999', { decision: 'reject', reason: 'unknown job' })).toThrow(/unknown/);
  });
  it('needs a facility approval that outlasts the job', () => {
    const { reg } = setup();
    reg.registerFacility(admin, { id: 'FAC-3', type: 'reuse_site', ward: 'W1', acceptedCategories: ['concrete'], dailyCapacityTonnes: 5, validUntil: '2026-12-15' });
    const j = reg.requestJob(gen, { siteRef: 'S4', ward: 'W1', categories: [{ category: 'concrete', estimatedTonnes: 1 }], validFrom: '2026-12-01', validUntil: '2026-12-31' });
    expect(() => reg.approveJob(authority, j.id, { decision: 'approve', facilityIds: ['FAC-3'], transporterId: 'TRN-1', reason: 'short approval' })).toThrow(/ends before/);
  });
});

describe('trips and tokens', () => {
  it('creates trips for the assigned transporter only', () => {
    const ctx = setup();
    const t = newTrip(ctx);
    expect(t.tripId).toBe('TRP-000001');
    expect(t.token).toMatch(/^DBR1\.TRP-000001\.[0-9a-f]{8}\.[0-9a-f]{6}$/);
    expect(() => ctx.reg.createTrip(trans2, ctx.jobId, { vehicleRef: ctx.vehicleRef })).toThrow(/another transporter/);
    expect(() => ctx.reg.createTrip(trans, ctx.jobId, { vehicleRef: 'veh-unknown' })).toThrow(/vehicle/);
    expect(() => ctx.reg.createTrip(trans, 'JOB-99999', { vehicleRef: ctx.vehicleRef })).toThrow(/unknown/);
    expect(() => ctx.reg.createTrip(gen, ctx.jobId, { vehicleRef: ctx.vehicleRef })).toThrow(/cannot/);
    ctx.clock.t = Date.parse('2027-02-01T00:00:00Z');
    expect(() => ctx.reg.createTrip(trans, ctx.jobId, { vehicleRef: ctx.vehicleRef })).toThrow(/validity/);
  });
  it('requires an approved job and honours the trip limit', () => {
    const ctx = setup({ maxTripsPerJob: 1 });
    const j = ctx.reg.requestJob(gen, { siteRef: 'S5', ward: 'W1', categories: [{ category: 'concrete', estimatedTonnes: 1 }], validFrom: '2026-12-01', validUntil: '2026-12-31' });
    expect(() => ctx.reg.createTrip(trans, j.id, { vehicleRef: ctx.vehicleRef })).toThrow(/not approved/);
    newTrip(ctx);
    expect(() => newTrip(ctx)).toThrow(/limit/);
  });
  it('another transporter cannot use a vehicle it did not register', () => {
    const ctx = setup();
    const j = ctx.reg.requestJob(gen, { siteRef: 'S6', ward: 'W1', categories: [{ category: 'concrete', estimatedTonnes: 1 }], validFrom: '2026-12-01', validUntil: '2026-12-31' });
    ctx.reg.approveJob(authority, j.id, { decision: 'approve', facilityIds: ['FAC-1'], transporterId: 'TRN-2', reason: 'second transporter' });
    expect(() => ctx.reg.createTrip(trans2, j.id, { vehicleRef: ctx.vehicleRef })).toThrow(/vehicle/);
  });
});

describe('happy path', () => {
  it('records pickup, weighbridge and disposal with no flags and a valid chain', () => {
    const ctx = setup();
    const { tripId } = fullTrip(ctx);
    const v = ctx.reg.tripView(authority, tripId);
    expect(v).toMatchObject({ stage: 'disposed', status: 'recorded_complete', declaredKg: 8000, netKg: 8000, facilityId: 'FAC-1', flags: [] });
    expect(v.events.map((e) => e.type)).toEqual(['pickup', 'weighbridge', 'disposal']);
    expect(ctx.reg.verifyTrip(auditor, tripId)).toEqual({ valid: true, brokenAt: null });
    const js = ctx.reg.jobSummary(gen, ctx.jobId);
    expect(js).toMatchObject({ trips: 1, deliveredTonnes: 8, underReview: 0 });
    expect(js.approvedFacilities).toEqual([{ id: 'FAC-1', type: 'recycling_plant' }]);
  });
  it('is idempotent for an identical resend', () => {
    const ctx = setup();
    const { tripId } = newTrip(ctx);
    const p = pickup(ctx, tripId);
    const first = ctx.reg.submitEvent(trans, p);
    const second = ctx.reg.submitEvent(trans, p);
    expect(second).toMatchObject({ duplicate: true, seq: first.seq });
    expect(ctx.reg.tripView(authority, tripId).events).toHaveLength(1);
  });
});

describe('message-level rejections', () => {
  function expectReject(ctx, actor, ev, code) {
    let err;
    try {
      ctx.reg.submitEvent(actor, ev);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(DebrisTraceError);
    expect(err.code).toBe(code);
  }
  it('rejects bad signatures, tampering and unknown keys', () => {
    const ctx = setup();
    const { tripId } = newTrip(ctx);
    const good = pickup(ctx, tripId);
    expectReject(ctx, trans, { ...good, signature: 'f'.repeat(64) }, 'bad_signature');
    expectReject(ctx, trans, { ...good, payload: { ...good.payload, declaredKg: 9999 } }, 'bad_signature');
    expectReject(ctx, trans, { ...good, keyId: 'K-NOPE' }, 'unknown_key');
    expectReject(ctx, trans, null, 'malformed');
    expectReject(ctx, trans, { payload: good.payload, keyId: 'K-TRN' }, 'malformed');
    expectReject(ctx, trans, signEvent('wrong-secret-wrong-secret', 'K-TRN', good.payload), 'bad_signature');
    expect(ctx.reg.tripView(authority, tripId).events).toHaveLength(0);
  });
  it('rejects keys used for the wrong role or party', () => {
    const ctx = setup();
    const { tripId } = newTrip(ctx);
    ctx.reg.submitEvent(trans, pickup(ctx, tripId));
    expectReject(ctx, fac1, signEvent(SECRETS['K-TRN'], 'K-TRN', weigh(tripId).payload), 'wrong_key_role');
    expectReject(ctx, fac1, weigh(tripId, { facilityId: 'FAC-2' }, 'K-WB1'), 'wrong_key_role');
    expectReject(ctx, fac1, weigh(tripId, {}, 'K-FAC1'), 'wrong_key_role');
    const ev = signEvent(SECRETS['K-WB2'], 'K-WB2', { ...weigh(tripId).payload, facilityId: 'FAC-1' });
    expectReject(ctx, fac1, ev, 'wrong_key_role');
  });
  it('rejects out-of-order, duplicate and replayed events', () => {
    const ctx = setup();
    const { tripId } = newTrip(ctx);
    expectReject(ctx, fac1, weigh(tripId), 'out_of_order');
    const p = pickup(ctx, tripId);
    ctx.reg.submitEvent(trans, p);
    expectReject(ctx, trans, pickup(ctx, tripId), 'duplicate_event');
    expectReject(ctx, fac1, dispose(tripId), 'out_of_order');
    const second = newTrip(ctx);
    const replay = signEvent(SECRETS['K-TRN'], 'K-TRN', { ...p.payload, tripId: second.tripId });
    expectReject(ctx, trans, replay, 'nonce_reused');
  });
  it('rejects bad times and windows', () => {
    const ctx = setup();
    const { tripId } = newTrip(ctx);
    expectReject(ctx, trans, pickup(ctx, tripId, { at: '2026-12-08T11:00:00Z' }), 'future_time');
    expectReject(ctx, trans, pickup(ctx, tripId, { at: '2026-11-20T08:00:00Z' }), 'outside_job_window');
    expectReject(ctx, trans, pickup(ctx, tripId, { at: 'yesterday' }), 'bad_time');
    ctx.reg.submitEvent(trans, pickup(ctx, tripId));
    expectReject(ctx, fac1, weigh(tripId, { at: at(7) }), 'time_before_previous');
  });
  it('rejects bad payloads of each kind', () => {
    const ctx = setup();
    const { tripId } = newTrip(ctx);
    const bad = [
      pickup(ctx, tripId, { declaredKg: 0 }), pickup(ctx, tripId, { declaredKg: 1.5 }), pickup(ctx, tripId, { declaredKg: 999999 }),
      pickup(ctx, tripId, { category: 'gold' }), pickup(ctx, tripId, { vehicleRef: 'bad ref' }), pickup(ctx, tripId, { nonce: 'x' }),
      pickup(ctx, tripId, { driverName: 'A. Person' }), signEvent(SECRETS['K-TRN'], 'K-TRN', { tripId, type: 'teleport', at: at(8), nonce: nonce() }),
      signEvent(SECRETS['K-TRN'], 'K-TRN', { tripId, type: 'pickup', at: at(8), nonce: nonce() }),
    ];
    for (const ev of bad) expect(() => ctx.reg.submitEvent(trans, ev)).toThrow(DebrisTraceError);
    ctx.reg.submitEvent(trans, pickup(ctx, tripId));
    for (const ev of [weigh(tripId, { grossKg: 5000, tareKg: 7000 }), weigh(tripId, { tareKg: -1 }), weigh(tripId, { grossKg: 90000, tareKg: 1000 }), weigh(tripId, { ticketNo: '!' }), weigh(tripId, { facilityId: 'bad id' })]) {
      expect(() => ctx.reg.submitEvent(fac1, ev)).toThrow(DebrisTraceError);
    }
    expect(() => ctx.reg.submitEvent(fac1, signEvent(SECRETS['K-TRN'], 'K-TRN', { tripId: 'TRP-999999', type: 'pickup', at: at(8), nonce: nonce(), declaredKg: 1000, category: 'concrete', vehicleRef: ctx.vehicleRef }))).toThrow(/unknown trip/);
  });
  it('only transporter and facility roles submit', () => {
    const ctx = setup();
    const { tripId } = newTrip(ctx);
    for (const actor of [publicUser, gen, authority, null]) expect(() => ctx.reg.submitEvent(actor, pickup(ctx, tripId))).toThrow(/cannot/);
  });
  it('rejects events from revoked or not-yet-valid keys but flags earlier ones', () => {
    const ctx = setup();
    const { tripId } = newTrip(ctx);
    ctx.reg.revokeKey(admin, 'K-TRN', { effectiveAt: '2026-12-08T09:00:00Z', reason: 'device reported lost' });
    expectReject(ctx, trans, pickup(ctx, tripId, { at: at(9, 30) }), 'key_revoked');
    ctx.reg.submitEvent(trans, pickup(ctx, tripId, { at: at(8) }));
    expect(codes(ctx, tripId)).toContain('key_later_revoked');
    ctx.reg.registerKey(admin, { keyId: 'K-LATE', partyType: 'weighbridge', partyId: 'FAC-1', secret: 'secret-late-0000001', validFrom: '2027-01-01', validUntil: '2027-12-31' });
    expectReject(ctx, fac1, signEvent('secret-late-0000001', 'K-LATE', weigh(tripId).payload), 'key_not_valid');
  });
});

describe('flags are recorded, not dropped', () => {
  it('flags weight mismatch beyond tolerance only', () => {
    const ctx = setup();
    const ok = fullTrip(ctx, { weigh: { grossKg: 7000 + 9500 }, dispose: { acceptedKg: 9500 } });
    expect(codes(ctx, ok.tripId)).toEqual([]);
    const bad = fullTrip(ctx, { weigh: { grossKg: 7000 + 12000 }, dispose: { acceptedKg: 12000 } });
    expect(codes(ctx, bad.tripId)).toEqual(['weight_mismatch']);
    expect(ctx.reg.tripView(authority, bad.tripId).status).toBe('under_review');
  });
  it('flags unapproved facilities, categories and suspended facilities', () => {
    const ctx = setup();
    const a = newTrip(ctx);
    ctx.reg.submitEvent(trans, pickup(ctx, a.tripId));
    ctx.reg.submitEvent({ id: 'fa-2', role: 'facility', partyId: 'FAC-2' }, weigh(a.tripId, { facilityId: 'FAC-2' }, 'K-WB2'));
    expect(codes(ctx, a.tripId).sort()).toEqual(['category_not_accepted', 'unauthorized_facility']);
    const b = newTrip(ctx);
    ctx.reg.setFacilityStatus(admin, 'FAC-1', { status: 'suspended', reason: 'permit under review' });
    ctx.reg.submitEvent(trans, pickup(ctx, b.tripId));
    ctx.reg.submitEvent(fac1, weigh(b.tripId));
    expect(codes(ctx, b.tripId)).toEqual(['facility_suspended']);
  });
  it('flags late delivery, late disposal and disposal mismatch', () => {
    const ctx = setup();
    ctx.clock.t = Date.parse('2026-12-10T00:00:00Z');
    const a = newTrip(ctx);
    ctx.reg.submitEvent(trans, pickup(ctx, a.tripId, { at: at(1) }));
    ctx.reg.submitEvent(fac1, weigh(a.tripId, { at: at(18) }));
    expect(codes(ctx, a.tripId)).toEqual(['delayed_transit']);
    const b = newTrip(ctx);
    ctx.reg.submitEvent(trans, pickup(ctx, b.tripId, { at: at(1, 5) }));
    ctx.reg.submitEvent(fac1, weigh(b.tripId, { at: at(2) }));
    ctx.reg.submitEvent(fac1, dispose(b.tripId, { at: '2026-12-09T03:30:00Z', acceptedKg: 6000 }));
    expect(codes(ctx, b.tripId).sort()).toEqual(['delayed_disposal', 'disposal_mismatch']);
  });
  it('flags over-quantity, vehicle mismatch and facility capacity', () => {
    const ctx = setup();
    ctx.reg.registerFacility(admin, { id: 'FAC-4', type: 'recycling_plant', ward: 'W1', acceptedCategories: ['concrete'], dailyCapacityTonnes: 10, validUntil: '2027-12-31' });
    ctx.reg.registerKey(admin, { keyId: 'K-WB4', partyType: 'weighbridge', partyId: 'FAC-4', secret: 'secret-weighbridge-0004', validFrom: '2026-01-01', validUntil: '2027-12-31' });
    const j = ctx.reg.requestJob(gen, { siteRef: 'S7', ward: 'W1', categories: [{ category: 'concrete', estimatedTonnes: 12 }], validFrom: '2026-12-01', validUntil: '2026-12-31' });
    ctx.reg.approveJob(authority, j.id, { decision: 'approve', facilityIds: ['FAC-4'], transporterId: 'TRN-1', reason: 'small plant only' });
    const run = (over) => {
      const { tripId } = ctx.reg.createTrip(trans, j.id, { vehicleRef: ctx.vehicleRef });
      ctx.reg.submitEvent(trans, pickup(ctx, tripId, over.pickup));
      ctx.reg.submitEvent({ id: 'fa-4', role: 'facility', partyId: 'FAC-4' }, weigh(tripId, { facilityId: 'FAC-4', ...over.weigh }, 'K-WB4'));
      return tripId;
    };
    const t1 = run({ pickup: { declaredKg: 6000 }, weigh: { grossKg: 12000, tareKg: 6000 } });
    const t2 = run({ pickup: { declaredKg: 6000, vehicleRef: 'veh-other' }, weigh: { grossKg: 12000, tareKg: 6000 } });
    const t3 = run({ pickup: { declaredKg: 6000 }, weigh: { grossKg: 12000, tareKg: 6000 } });
    expect(codes(ctx, t1)).toEqual([]);
    expect(codes(ctx, t2)).toEqual(['vehicle_mismatch', 'facility_over_capacity']);
    expect(codes(ctx, t3).sort()).toEqual(['facility_over_capacity', 'over_quantity']);
  });
  it('rejects a reused weighbridge ticket at the same facility', () => {
    const ctx = setup();
    const a = newTrip(ctx);
    const b = newTrip(ctx);
    ctx.reg.submitEvent(trans, pickup(ctx, a.tripId));
    ctx.reg.submitEvent(trans, pickup(ctx, b.tripId));
    ctx.reg.submitEvent(fac1, weigh(a.tripId, { ticketNo: 'TK-100' }));
    expect(() => ctx.reg.submitEvent(fac1, weigh(b.tripId, { ticketNo: 'TK-100' }))).toThrow(/ticket/);
  });
  it('rejects a pickup for a category outside the job and a disposal at another facility', () => {
    const ctx = setup();
    const { tripId } = newTrip(ctx);
    expect(() => ctx.reg.submitEvent(trans, pickup(ctx, tripId, { category: 'metal_wood' }))).toThrow(/not part of this job/);
    ctx.reg.submitEvent(trans, pickup(ctx, tripId));
    ctx.reg.submitEvent(fac1, weigh(tripId));
    expect(() => ctx.reg.submitEvent({ id: 'fa-2', role: 'facility', partyId: 'FAC-2' }, dispose(tripId, { facilityId: 'FAC-2' }, 'K-FAC2'))).toThrow(/differs/);
  });
});

describe('sweeps and human review', () => {
  it('flags missing steps once and lets an authority clear or escalate', () => {
    const ctx = setup();
    const a = newTrip(ctx);
    ctx.reg.submitEvent(trans, pickup(ctx, a.tripId));
    const b = newTrip(ctx);
    ctx.reg.submitEvent(trans, pickup(ctx, b.tripId, { at: at(8, 5) }));
    ctx.reg.submitEvent(fac1, weigh(b.tripId));
    ctx.clock.t = Date.parse('2026-12-09T23:00:00Z');
    expect(ctx.reg.sweep(authority, {})).toEqual({ added: 2 });
    expect(ctx.reg.sweep(authority, {})).toEqual({ added: 0 });
    expect(codes(ctx, a.tripId)).toEqual(['missing_weighbridge']);
    expect(codes(ctx, b.tripId)).toEqual(['missing_disposal']);
    expect(() => ctx.reg.sweep(trans, {})).toThrow(/cannot/);
    expect(() => ctx.reg.sweep(authority, { asOf: 'x' })).toThrow();
    expect(() => ctx.reg.reviewTrip(trans, a.tripId, { decision: 'clear', reason: 'not allowed' })).toThrow(/cannot/);
    expect(() => ctx.reg.reviewTrip(authority, a.tripId, { decision: 'maybe', reason: 'bad decision' })).toThrow();
    expect(() => ctx.reg.reviewTrip(authority, a.tripId, { decision: 'clear', reason: '' })).toThrow(/reason/);
    ctx.reg.reviewTrip(authority, a.tripId, { decision: 'clear', reason: 'vehicle breakdown confirmed' });
    expect(ctx.reg.tripView(authority, a.tripId).status).toBe('in_progress');
    ctx.reg.reviewTrip(authority, b.tripId, { decision: 'escalate', reason: 'no disposal record found' });
    expect(ctx.reg.tripView(authority, b.tripId).status).toBe('under_review');
    expect(() => ctx.reg.reviewTrip(authority, a.tripId, { decision: 'clear', reason: 'already cleared' })).toThrow(/no open flags/);
    expect(() => ctx.reg.reviewTrip(authority, 'TRP-999999', { decision: 'clear', reason: 'unknown trip' })).toThrow(/unknown/);
  });
});

describe('public QR scan', () => {
  it('shows only stage, categories and approved facilities', () => {
    const ctx = setup();
    const { token, tripId } = newTrip(ctx);
    ctx.reg.submitEvent(trans, pickup(ctx, tripId));
    const s = ctx.reg.scan(token, { callerKey: 'device-1' });
    expect(s).toMatchObject({ recognized: true, stage: 'picked_up', status: 'in_progress', categories: ['concrete', 'soil_sand'] });
    expect(Object.keys(s).sort()).toEqual(['approvedFacilities', 'categories', 'lastUpdate', 'note', 'recognized', 'stage', 'status']);
    expect(JSON.stringify(s)).not.toMatch(/veh-|8000|SITE-9|TRN-1|gen-1/);
  });
  it('gives one neutral answer for unknown, tampered and retired tokens', () => {
    const ctx = setup();
    const { token, tripId } = newTrip(ctx);
    const neutral = ctx.reg.scan('garbage');
    const parts = token.split('.');
    const forged = [`DBR1.${parts[1]}.${parts[2]}.000000`, `DBR1.TRP-000099.${parts[2]}.${parts[3]}`, 'DBR1.a.b', `X.${parts.slice(1).join('.')}`, 42, '', 'a'.repeat(500)];
    for (const f of forged) expect(ctx.reg.scan(f)).toEqual(neutral);
    expect(neutral.recognized).toBe(false);
    const fresh = ctx.reg.reissueToken(authority, tripId, { reason: 'label torn off the load' });
    expect(fresh.token).not.toBe(token);
    expect(ctx.reg.scan(token)).toEqual(neutral);
    expect(ctx.reg.scan(fresh.token).recognized).toBe(true);
    expect(() => ctx.reg.reissueToken(trans, tripId, { reason: 'not allowed here' })).toThrow(/cannot/);
    expect(() => ctx.reg.reissueToken(authority, 'TRP-999999', { reason: 'unknown trip here' })).toThrow(/unknown/);
  });
  it('rate limits scans per caller without keeping the caller key', () => {
    const ctx = setup({ maxScansPerMinute: 3 });
    const { token } = newTrip(ctx);
    for (let i = 0; i < 3; i += 1) expect(ctx.reg.scan(token, { callerKey: '203.0.113.9' }).recognized).toBe(true);
    const limited = ctx.reg.scan(token, { callerKey: '203.0.113.9' });
    expect(limited).toMatchObject({ recognized: false, limited: true });
    expect(ctx.reg.scan(token, { callerKey: '203.0.113.10' }).recognized).toBe(true);
    ctx.clock.t += 61000;
    expect(ctx.reg.scan(token, { callerKey: '203.0.113.9' }).recognized).toBe(true);
    expect(JSON.stringify(ctx.reg.exportAudit(admin))).not.toMatch(/203\.0\.113/);
  });
  it('bounds the caller table', () => {
    const ctx = setup({ maxScanCallers: 2 });
    const { token } = newTrip(ctx);
    for (let i = 0; i < 10; i += 1) ctx.reg.scan(token, { callerKey: `caller-${i}` });
    expect(ctx.reg.scan(token, { callerKey: 'caller-0' }).recognized).toBe(true);
  });
});

describe('role based views', () => {
  it('limits trip, job and ward views', () => {
    const ctx = setup();
    const { tripId } = fullTrip(ctx);
    expect(ctx.reg.tripView(trans, tripId).vehicleRef).toBe(ctx.vehicleRef);
    expect(ctx.reg.tripView(fac1, tripId).facilityId).toBe('FAC-1');
    const asOfficer = ctx.reg.tripView(officer, tripId);
    expect(asOfficer.vehicleRef).toBeUndefined();
    expect(() => ctx.reg.tripView(trans2, tripId)).toThrow(/not permitted/);
    expect(() => ctx.reg.tripView({ id: 'wo-2', role: 'ward_officer', wards: ['W9'] }, tripId)).toThrow(/not permitted/);
    expect(() => ctx.reg.tripView(publicUser, tripId)).toThrow(/not permitted/);
    expect(() => ctx.reg.tripView(null, tripId)).toThrow(/not permitted/);
    expect(() => ctx.reg.tripView(authority, 'TRP-999999')).toThrow(/unknown/);
    expect(() => ctx.reg.jobSummary(gen2, ctx.jobId)).toThrow(/not permitted/);
    expect(ctx.reg.jobSummary(authority, ctx.jobId).trips).toBe(1);
    expect(() => ctx.reg.jobSummary(gen, 'JOB-99999')).toThrow(/unknown/);
    expect(() => ctx.reg.verifyTrip(trans, tripId)).toThrow(/cannot/);
    expect(() => ctx.reg.verifyTrip(auditor, 'TRP-999999')).toThrow(/unknown/);
  });
  it('suppresses small cells in the public ward summary', () => {
    const ctx = setup();
    fullTrip(ctx);
    const pub = ctx.reg.wardSummary(null, 'W1', { publicView: true });
    expect(pub.rows[0]).toMatchObject({ category: 'concrete', trips: null, tonnes: null, display: 'fewer than 5 trips' });
    expect(pub.personalDataIncluded).toBe(false);
    const staff = ctx.reg.wardSummary(officer, 'W1');
    expect(staff.rows[0]).toMatchObject({ trips: 1, tonnes: 8 });
    expect(() => ctx.reg.wardSummary({ id: 'wo-2', role: 'ward_officer', wards: ['W9'] }, 'W1')).toThrow(/not your ward/);
    expect(() => ctx.reg.wardSummary(publicUser, 'W1')).toThrow(/cannot/);
    const ctx2 = setup({ suppressBelow: 1 });
    fullTrip(ctx2);
    expect(ctx2.reg.wardSummary(null, 'W1', { publicView: true }).rows[0].trips).toBe(1);
  });
  it('exports json and csv for permitted roles only', () => {
    const ctx = setup();
    fullTrip(ctx);
    const csv = ctx.reg.exportReport(authority, { ward: 'W1', format: 'csv' }).body.split('\n');
    expect(csv[0]).toBe('tripId,jobId,ward,stage,status,category,declaredKg,netKg,facilityId,flags');
    expect(csv[1]).toMatch(/^TRP-000001,JOB-00001,W1,disposed,recorded_complete,concrete,8000,8000,FAC-1,$/);
    expect(JSON.parse(ctx.reg.exportReport(auditor, { format: 'json' }).body).advisory).toBe(true);
    expect(() => ctx.reg.exportReport(gen, {})).toThrow(/cannot/);
    expect(() => ctx.reg.exportReport(authority, { format: 'xml' })).toThrow();
  });
});

describe('weight anomaly detection against the fixed baseline', () => {
  const tight = [0.99, 1.01, 1.0, 0.98, 1.02, 1.0, 0.99, 1.01, 1.0, 1.0, 0.98, 1.02].map((ratio, i) => ({ id: `t${String(i).padStart(2, '0')}`, category: 'concrete', ratio, anomalous: false }));
  it('the robust rule catches a subtle outlier that the fixed tolerance misses', () => {
    const data = [...tight, { id: 'zz1', category: 'concrete', ratio: 1.15, anomalous: true }];
    const r = evaluateAnomalyDetection(data);
    expect(r.baselineFixed).toMatchObject({ tp: 0, fp: 0, fn: 1, recall: 0 });
    expect(r.robustZ).toMatchObject({ tp: 1, fn: 0, recall: 1 });
    expect(r.robustZ.recallInterval.low).toBeLessThan(1);
    expect(r.note).toMatch(/Synthetic/);
    expect(evaluateAnomalyDetection(data)).toEqual(r);
  });
  it('both catch gross outliers and report precision with intervals', () => {
    const data = [...tight, { id: 'zz1', category: 'concrete', ratio: 1.9, anomalous: true }, { id: 'zz2', category: 'concrete', ratio: 0.4, anomalous: true }];
    const r = evaluateAnomalyDetection(data);
    expect(r.baselineFixed).toMatchObject({ tp: 2, fp: 0, fn: 0, precision: 1, recall: 1 });
    expect(r.robustZ.tp).toBe(2);
    expect(r.robustZ.precisionInterval.n).toBe(r.robustZ.tp + r.robustZ.fp);
  });
  it('falls back to the fixed rule for small or flat groups and says why', () => {
    const small = detectWeightAnomalies([{ id: 'a', category: 'soil_sand', ratio: 1.4 }, { id: 'b', category: 'soil_sand', ratio: 1.0 }]);
    expect(small[0]).toMatchObject({ flagged: true, method: 'fixed', fallbackReason: 'group_too_small' });
    const flat = detectWeightAnomalies(Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, category: 'mixed', ratio: 1 })));
    expect(flat.every((x) => x.method === 'fixed' && x.fallbackReason === 'no_spread' && !x.flagged)).toBe(true);
  });
  it('validates input and ignores unusable rows', () => {
    expect(() => detectWeightAnomalies('x')).toThrow();
    expect(() => detectWeightAnomalies([], { method: 'magic' })).toThrow();
    expect(() => evaluateAnomalyDetection([])).toThrow();
    expect(detectWeightAnomalies([{ id: 'a', category: 'mixed', ratio: -1 }, null, { id: 'b', category: 'mixed', ratio: NaN }])).toEqual([]);
  });
  it('feeds ratios from completed trips', () => {
    const ctx = setup();
    fullTrip(ctx);
    expect(ctx.reg.weightRatios(authority)).toEqual([{ id: 'TRP-000001', category: 'concrete', ratio: 1 }]);
    expect(() => ctx.reg.weightRatios(gen)).toThrow(/cannot/);
  });
});

describe('audit', () => {
  it('chains every action including rejections and denials, without secrets', () => {
    const ctx = setup();
    const { tripId } = newTrip(ctx);
    try {
      ctx.reg.submitEvent(trans, { ...pickup(ctx, tripId), signature: 'f'.repeat(64) });
    } catch {
      /* expected */
    }
    try {
      ctx.reg.tripView(publicUser, tripId);
    } catch {
      /* expected */
    }
    const log = ctx.reg.exportAudit(auditor);
    expect(log.some((e) => e.outcome === 'rejected' && e.detail.code === 'bad_signature')).toBe(true);
    expect(log.some((e) => e.outcome === 'denied')).toBe(true);
    expect(verifyAuditChain(log)).toEqual({ valid: true, brokenAt: null });
    const forged = log.map((e) => ({ ...e }));
    forged[1].actorId = 'someone-else';
    expect(verifyAuditChain(forged).valid).toBe(false);
    const text = JSON.stringify(log);
    for (const s of Object.values(SECRETS)) expect(text).not.toContain(s);
    expect(() => ctx.reg.exportAudit(authority)).toThrow(/cannot/);
  });
  it('verifies the chain of a complete trip for admins and auditors', () => {
    const ctx = setup();
    const { tripId } = fullTrip(ctx);
    expect(ctx.reg.verifyTrip(admin, tripId).valid).toBe(true);
  });
  it('rejects invalid clocks', () => {
    const reg = createDebrisTraceability({ now: () => Number.NaN, tokenSalt: TOKEN_SALT, vehicleSalt: VEHICLE_SALT });
    expect(() => reg.registerFacility(admin, { id: 'F', type: 'landfill', ward: 'W1', acceptedCategories: ['mixed'], dailyCapacityTonnes: 1, validUntil: '2027-01-01' })).toThrow(/clock/);
  });
});
