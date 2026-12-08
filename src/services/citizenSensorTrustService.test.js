import { describe, expect, it } from 'vitest';
import {
  ROLE_PERMISSIONS,
  SENSOR_TYPES,
  SensorTrustError,
  chainDigest,
  createSensorNetwork,
  linearFit,
  madOutliers,
  median,
} from './citizenSensorTrustService';

// Everything here is SYNTHETIC: invented sensors, readings and reference values.
const NOW = Date.parse('2026-12-08T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const MIN = 60000;

const gateway = { id: 'gw', role: 'gateway' };
const admin = { id: 'adm', role: 'network_admin' };
const eng = { id: 'eng-1', role: 'calibration_engineer' };
const reviewer = { id: 'rev-1', role: 'calibration_reviewer' };
const officer = { id: 'off-1', role: 'air_officer' };
const analyst = { id: 'ana-1', role: 'analyst' };
const auditor = { id: 'aud', role: 'auditor' };
const owner = (id) => ({ id, role: 'owner' });

// Deterministic "true" PM2.5 signal and a raw sensor reading of it: raw = 1.25 * truth + 4 + tiny wiggle.
const truth = (k) => 30 + 10 * Math.sin(k / 10);
const rawOf = (k) => 1.25 * truth(k) + 4 + 0.2 * Math.sin(k * 1.7);

function net() {
  return createSensorNetwork({ now: () => iso(NOW) });
}

function addSensor(n, id, ownerRef = `own-${id}`) {
  n.registerSensor(admin, { sensorId: id, type: 'pm25', ownerRef, lat: 10.0123, lng: 20.0456 });
}

function feed(n, id, { count = 144, raw = rawOf, startK = 0 } = {}) {
  for (let i = 0; i < count; i += 1) {
    const t = NOW - (count - i) * 10 * MIN;
    const r = n.ingest(gateway, { sensorId: id, value: raw(startK + i), unit: 'ug/m3', ts: iso(t) });
    if (!r.accepted) throw new Error(`feed rejected ${r.reason}`);
  }
}

const calPairs = () => Array.from({ length: 12 }, (_, k) => ({ raw: rawOf(k * 3), reference: truth(k * 3) }));

function calibrate(n, id) {
  const p = n.proposeCalibration(eng, id, calPairs(), { referenceStationId: 'ref-1' });
  n.approveCalibration(reviewer, p.id, true, 'Fit and collocation log checked.');
  return p;
}

const refSeries = (offsetFn = () => 0) => Array.from({ length: 144 }, (_, i) => ({ ts: iso(NOW - (144 - i) * 10 * MIN), value: truth(i) + offsetFn(i) }));

function readySensor(n, id) {
  addSensor(n, id);
  calibrate(n, id);
  feed(n, id);
}

describe('statistics helpers', () => {
  it('median, MAD outliers and linear fit', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNaN();
    expect(madOutliers([10, 11, 10, 12, 11, 10, 95])).toEqual([false, false, false, false, false, false, true]);
    expect(madOutliers([1, 2, 3])).toEqual([false, false, false]);
    const f = linearFit([0, 1, 2, 3], [1, 3, 5, 7]);
    expect(f.gain).toBeCloseTo(2, 10);
    expect(f.offset).toBeCloseTo(1, 10);
    expect(f.r2).toBeCloseTo(1, 10);
    expect(() => linearFit([1, 1, 1], [1, 2, 3])).toThrow(/do not vary/);
    expect(() => linearFit([1], [1])).toThrow(SensorTrustError);
  });
});

describe('registration and ingest', () => {
  it('registers with a coarse location and no contact data', () => {
    const n = net();
    addSensor(n, 's1');
    expect(JSON.stringify(n.exportAudit(auditor))).not.toContain('10.0123');
    expect(() => addSensor(n, 's1')).toThrow(/already/);
    expect(() => n.registerSensor(admin, { sensorId: 's2', type: 'radon', ownerRef: 'o', lat: 0, lng: 0 })).toThrow(/type/);
    expect(() => n.registerSensor(admin, { sensorId: 's3', type: 'pm25', ownerRef: 'a@b.com', lat: 0, lng: 0 })).toThrow(/pseudonymous/);
    expect(() => n.registerSensor(admin, { sensorId: 's4', type: 'pm25', ownerRef: 'o', lat: 99, lng: 0 })).toThrow(/location/);
    expect(() => n.registerSensor(gateway, { sensorId: 's5' })).toThrow(/Not permitted/);
  });

  it('rejects bad readings with a reason and counts them', () => {
    const n = net();
    addSensor(n, 's1');
    const ok = { sensorId: 's1', value: 30, unit: 'ug/m3', ts: iso(NOW - 5 * MIN) };
    expect(n.ingest(gateway, ok).accepted).toBe(true);
    const why = (over) => n.ingest(gateway, { ...ok, ...over }).reason;
    expect(why({ sensorId: 'ghost' })).toBe('unknown_sensor');
    expect(why({ unit: 'ppm' })).toBe('wrong_unit');
    expect(why({ value: '30' })).toBe('not_a_number');
    expect(why({ value: NaN })).toBe('not_a_number');
    expect(why({ value: -1 })).toBe('out_of_physical_range');
    expect(why({ value: 1001 })).toBe('out_of_physical_range');
    expect(why({ ts: 'yesterday' })).toBe('bad_timestamp');
    expect(why({ ts: iso(NOW + 3600000) })).toBe('timestamp_in_future');
    expect(why({})).toBe('duplicate');
    expect(why({ ts: iso(NOW - 6 * MIN) })).toBe('out_of_order');
    expect(why({ ts: iso(NOW - 5 * MIN + 10000) })).toBe('rate_limited');
    expect(n.ingest(gateway, null).reason).toBe('unknown_sensor');
    expect(n.metrics()).toMatchObject({ accepted: 1, rejected: 12, sensors: 1 });
  });

  it('only the gateway role can ingest; boundary values are accepted', () => {
    const n = net();
    addSensor(n, 's1');
    expect(() => n.ingest(analyst, { sensorId: 's1' })).toThrow(/Not permitted/);
    expect(n.ingest(gateway, { sensorId: 's1', value: 0, unit: 'ug/m3', ts: iso(NOW - 20 * MIN) }).accepted).toBe(true);
    expect(n.ingest(gateway, { sensorId: 's1', value: 1000, unit: 'ug/m3', ts: iso(NOW - 10 * MIN) }).accepted).toBe(true);
  });

  it('suspended sensors are refused', () => {
    const n = net();
    addSensor(n, 's1');
    n.suspendSensor(admin, 's1', 'Suspected tampering at the site.');
    expect(n.ingest(gateway, { sensorId: 's1', value: 30, unit: 'ug/m3', ts: iso(NOW - MIN) }).reason).toBe('sensor_suspended');
  });
});

describe('calibration workflow', () => {
  it('fits gain and offset, needs a different approver, and applies to new readings', () => {
    const n = net();
    addSensor(n, 's1');
    const p = n.proposeCalibration(eng, 's1', calPairs(), { referenceStationId: 'ref-1' });
    expect(p.gain).toBeCloseTo(0.8, 1);
    expect(p.r2).toBeGreaterThan(0.99);
    expect(n.ingest(gateway, { sensorId: 's1', value: 54, unit: 'ug/m3', ts: iso(NOW - 20 * MIN) }).calibrated).toBe(false);
    expect(() => n.approveCalibration({ id: 'eng-1', role: 'calibration_reviewer' }, p.id, true, 'approving my own work')).toThrow(/Not permitted/);
    expect(() => n.approveCalibration(eng, p.id, true, 'engineer role cannot approve')).toThrow(/Not permitted/);
    n.approveCalibration(reviewer, p.id, true, 'Fit and collocation log checked.');
    const r = n.ingest(gateway, { sensorId: 's1', value: 54, unit: 'ug/m3', ts: iso(NOW - 10 * MIN) });
    expect(r.calibrated).toBe(true);
    expect(r.calibratedValue).toBeCloseTo(0.8 * 54 - 3.2, 0);
    expect(() => n.approveCalibration(reviewer, p.id, true, 'second decision attempt')).toThrow(/already/);
  });

  it('refuses weak, short, implausible and degenerate calibrations', () => {
    const n = net();
    addSensor(n, 's1');
    const meta = { referenceStationId: 'ref-1' };
    expect(() => n.proposeCalibration(eng, 's1', calPairs().slice(0, 3), meta)).toThrow(/At least/);
    const noisy = calPairs().map((p, i) => ({ ...p, reference: i % 2 ? 5 : 80 }));
    expect(() => n.proposeCalibration(eng, 's1', noisy, meta)).toThrow(/too weak/);
    const flat = calPairs().map((p) => ({ ...p, raw: 10 }));
    expect(() => n.proposeCalibration(eng, 's1', flat, meta)).toThrow(/do not vary/);
    const steep = Array.from({ length: 10 }, (_, k) => ({ raw: k + 1, reference: (k + 1) * 9 }));
    expect(() => n.proposeCalibration(eng, 's1', steep, meta)).toThrow(/implausible/);
    expect(() => n.proposeCalibration(eng, 's1', calPairs(), {})).toThrow(/referenceStationId/);
    expect(() => n.proposeCalibration(eng, 's1', [{ raw: 'x', reference: 1 }, ...calPairs()], meta)).toThrow(/numbers/);
  });

  it('a rejected proposal changes nothing; rollback restores the previous calibration', () => {
    const n = net();
    addSensor(n, 's1');
    const p1 = calibrate(n, 's1');
    const p2 = n.proposeCalibration(eng, 's1', calPairs(), { referenceStationId: 'ref-1' });
    n.approveCalibration(reviewer, p2.id, false, 'Reference log was incomplete.');
    expect(n.assess(analyst, 's1').calibration.valid).toBe(true);
    const p3 = n.proposeCalibration(eng, 's1', calPairs().map((p) => ({ ...p, reference: p.reference + 1 })), { referenceStationId: 'ref-1' });
    n.approveCalibration(reviewer, p3.id, true, 'Second collocation run checked.');
    n.rollbackCalibration(reviewer, 's1', 'Second run used a faulty reference.');
    expect(n.assess(analyst, 's1').calibration.valid).toBe(true);
    expect(p1.id).not.toBe(p3.id);
    expect(() => n.rollbackCalibration(analyst, 's1', 'not allowed to do this')).toThrow(/Not permitted/);
  });
});

describe('quality detection and trust score', () => {
  it('a calibrated, complete, reference-checked sensor scores high with small uncertainty', () => {
    const n = net();
    readySensor(n, 's1');
    const a = n.assess(analyst, 's1', { reference: refSeries() });
    expect(a.score).toBeGreaterThanOrEqual(85);
    expect(a.grade).toBe('high');
    expect(a.flags).toEqual([]);
    expect(a.metrics.pairs).toBeGreaterThan(100);
    expect(a.uncertainty).toBeLessThan(8);
    expect(a.advisory).toBe(true);
  });

  it('an uncalibrated sensor is capped as unusable for official use', () => {
    const n = net();
    addSensor(n, 's1');
    feed(n, 's1');
    const a = n.assess(analyst, 's1', { reference: refSeries() });
    expect(a.flags).toContain('uncalibrated');
    expect(a.score).toBeLessThanOrEqual(39);
    expect(a.grade).toBe('unusable');
  });

  it('without reference data the score is capped at 69 and uncertainty is a labelled heuristic', () => {
    const n = net();
    readySensor(n, 's1');
    const a = n.assess(analyst, 's1');
    expect(a.score).toBeLessThanOrEqual(69);
    expect(a.flags).toContain('no_reference_data');
    expect(a.uncertainty).toBe(SENSOR_TYPES.pm25.base * 3);
    expect(a.uncertaintyNote).toMatch(/Heuristic/);
  });

  it('detects a flat-lined (stuck) sensor', () => {
    const n = net();
    addSensor(n, 's1');
    calibrate(n, 's1');
    feed(n, 's1', { raw: () => 40 });
    const a = n.assess(analyst, 's1', { reference: refSeries() });
    expect(a.flags).toContain('flatline');
    expect(a.metrics.longestRun).toBe(144);
    expect(a.score).toBeLessThan(80);
  });

  it('detects spikes and outliers', () => {
    const n = net();
    addSensor(n, 's1');
    calibrate(n, 's1');
    feed(n, 's1', { raw: (k) => (k % 8 === 5 ? 900 : rawOf(k)) });
    const a = n.assess(analyst, 's1', { reference: refSeries() });
    expect(a.flags).toEqual(expect.arrayContaining(['spikes', 'many_outliers']));
    expect(a.grade).not.toBe('high');
  });

  it('detects a constant bias against the reference', () => {
    const n = net();
    readySensor(n, 's1');
    const a = n.assess(analyst, 's1', { reference: refSeries(() => -25) });
    expect(a.flags).toContain('bias_high');
    expect(a.metrics.bias).toBeGreaterThan(20);
    expect(a.grade).not.toBe('high');
    expect(a.uncertainty).toBeGreaterThan(20);
  });

  it('detects drift: the residual grows over the day', () => {
    const n = net();
    readySensor(n, 's1');
    const a = n.assess(analyst, 's1', { reference: refSeries((i) => -(i / 144) * 12) });
    expect(a.metrics.driftPerDay).toBeGreaterThan(8);
    expect(a.flags).toContain('drift_high');
  });

  it('flags sparse data', () => {
    const n = net();
    addSensor(n, 's1');
    calibrate(n, 's1');
    feed(n, 's1', { count: 20 });
    expect(n.assess(analyst, 's1').flags).toContain('sparse_data');
    const empty = net();
    addSensor(empty, 's2');
    const a = empty.assess(analyst, 's2');
    expect(a.medianValue).toBeNull();
    expect(a.score).toBeLessThanOrEqual(39);
  });

  it('flags an expired calibration', () => {
    let clock = NOW;
    const n = createSensorNetwork({ now: () => iso(clock) });
    addSensor(n, 's1');
    calibrate(n, 's1');
    clock = NOW + 100 * 86400000;
    expect(n.assess(analyst, 's1').flags).toContain('calibration_expired');
  });

  it('is deterministic and explains in plain words', () => {
    const n = net();
    readySensor(n, 's1');
    const r = refSeries();
    const a = n.assess(analyst, 's1', { reference: r });
    expect(JSON.stringify(a)).toBe(JSON.stringify(n.assess(analyst, 's1', { reference: r })));
    expect(a.explanation).toMatch(/not a verdict on the sensor owner/);
    expect(n.assess(analyst, 's1').explanation).toMatch(/official instrument/);
  });

  it('ignores malformed reference rows', () => {
    const n = net();
    readySensor(n, 's1');
    const r = [{ ts: 'x', value: 1 }, { ts: iso(NOW), value: 'a' }, null, ...refSeries()];
    expect(n.assess(analyst, 's1', { reference: r }).metrics.pairs).toBeGreaterThan(100);
  });
});

describe('advisory gate and human approval', () => {
  function trustedNetwork(count) {
    const n = net();
    for (let i = 1; i <= count; i += 1) readySensor(n, `t${i}`);
    return n;
  }
  const refs = (ids) => Object.fromEntries(ids.map((id) => [id, refSeries()]));

  it('needs at least three calibrated trusted sensors', () => {
    const n = trustedNetwork(2);
    const d = n.draftAdvisory(analyst, { type: 'pm25', sensorIds: ['t1', 't2'], references: refs(['t1', 't2']) });
    expect(d.status).toBe('insufficient_trusted_sensors');
    expect(d.indicativeValue).toBeUndefined();
    expect(d.officialAdvisoryIssued).toBe(false);
  });

  it('builds an indicative draft from trusted sensors and excludes the rest with reasons', () => {
    const n = trustedNetwork(3);
    addSensor(n, 'raw1');
    feed(n, 'raw1');
    addSensor(n, 'stuck');
    calibrate(n, 'stuck');
    feed(n, 'stuck', { raw: () => 40 });
    const ids = ['t1', 't2', 't3', 'raw1', 'stuck', 'ghost'];
    const d = n.draftAdvisory(analyst, { type: 'pm25', sensorIds: ids, references: refs(ids) });
    expect(d.status).toBe('draft_pending_approval');
    expect(d.usedSensors).toEqual(['t1', 't2', 't3']);
    expect(d.excluded.map((e) => e.why).sort()).toEqual(['needs_calibration', 'trust_below_threshold', 'unknown_or_wrong_type']);
    expect(d.indicativeValue).toBeGreaterThan(20);
    expect(d.range.low).toBeLessThanOrEqual(d.range.high);
    expect(d.uncertainty).toBeGreaterThan(0);
    expect(d.requiresHumanApproval).toBe(true);
    expect(d.explanation).toMatch(/not an official reading/);
  });

  it('sensors without reference data cannot support an advisory', () => {
    const n = trustedNetwork(3);
    const d = n.draftAdvisory(analyst, { type: 'pm25', sensorIds: ['t1', 't2', 't3'] });
    expect(d.status).toBe('insufficient_trusted_sensors');
  });

  it('only an air officer approves; incomplete drafts cannot be approved', () => {
    const n = trustedNetwork(3);
    const ids = ['t1', 't2', 't3'];
    const d = n.draftAdvisory(analyst, { type: 'pm25', sensorIds: ids, references: refs(ids) });
    expect(() => n.approveAdvisory(analyst, d.id, true, 'approving my own draft')).toThrow(/Not permitted/);
    expect(() => n.approveAdvisory(officer, d.id, true, 'short')).toThrow(/at least/);
    expect(n.draftAdvisory(analyst, { type: 'pm25', sensorIds: ids, references: refs(ids) }).status).toBe('draft_pending_approval');
    const ok = n.approveAdvisory(officer, d.id, true, 'Values consistent with the reference station.');
    expect(ok.status).toBe('approved_for_publication');
    expect(ok.approvedBy).toBe('off-1');
    expect(() => n.approveAdvisory(officer, d.id, false, 'second decision attempt')).toThrow(/complete draft/);
    const bad = n.draftAdvisory(analyst, { type: 'pm25', sensorIds: ['t1'] });
    expect(() => n.approveAdvisory(officer, bad.id, true, 'not enough sensors here')).toThrow(/complete draft/);
  });

  it('validates draft input', () => {
    const n = trustedNetwork(1);
    expect(() => n.draftAdvisory(analyst, { type: 'radon', sensorIds: ['t1'] })).toThrow(/type/);
    expect(() => n.draftAdvisory(analyst, { type: 'pm25', sensorIds: [] })).toThrow(/sensorIds/);
    expect(() => n.draftAdvisory(gateway, { type: 'pm25', sensorIds: ['t1'] })).toThrow(/Not permitted/);
  });
});

describe('disputes, deletion, retention, audit', () => {
  it('owner disputes a suspension; a reviewer can reinstate', () => {
    const n = net();
    addSensor(n, 's1', 'own-1');
    n.suspendSensor(admin, 's1', 'Looks stuck at one value.');
    expect(() => n.fileDispute(owner('own-2'), 's1', 'This is not my sensor, but trying.')).toThrow(/Not permitted/);
    const d = n.fileDispute(owner('own-1'), 's1', 'Sensor was in a sealed room that day.');
    expect(() => n.resolveDispute(admin, d.id, true, 'admin cannot resolve disputes')).toThrow(/Not permitted/);
    n.resolveDispute(reviewer, d.id, true, 'Site visit confirmed the sealed room.');
    expect(n.ingest(gateway, { sensorId: 's1', value: 30, unit: 'ug/m3', ts: iso(NOW - MIN) }).accepted).toBe(true);
    expect(() => n.resolveDispute(reviewer, d.id, false, 'resolving a second time')).toThrow(/already/);
    expect(() => n.fileDispute(owner('own-1'), 's1', 'x')).toThrow(/at least/);
  });

  it('owner can delete their sensor and its data, others cannot', () => {
    const n = net();
    addSensor(n, 's1', 'own-1');
    feed(n, 's1', { count: 5 });
    expect(() => n.deleteOwnSensor(owner('own-2'), 's1')).toThrow(/Not permitted/);
    n.deleteOwnSensor(owner('own-1'), 's1');
    expect(() => n.assess(analyst, 's1')).toThrow(/not found/);
    expect(n.metrics().sensors).toBe(0);
  });

  it('purges readings older than the retention window', () => {
    const n = createSensorNetwork({ now: () => iso(NOW), retentionDays: 1, maxReadingsPerSensor: 5000 });
    addSensor(n, 's1');
    n.ingest(gateway, { sensorId: 's1', value: 30, unit: 'ug/m3', ts: iso(NOW - 3 * 86400000) });
    n.ingest(gateway, { sensorId: 's1', value: 31, unit: 'ug/m3', ts: iso(NOW - 3600000) });
    expect(() => n.purgeOldReadings(analyst)).toThrow(/Not permitted/);
    expect(n.purgeOldReadings(admin)).toEqual({ removed: 1 });
  });

  it('keeps only the newest readings when the per-sensor cap is hit', () => {
    const n = createSensorNetwork({ now: () => iso(NOW), maxReadingsPerSensor: 10 });
    addSensor(n, 's1');
    feed(n, 's1', { count: 30 });
    expect(n.assess(analyst, 's1').metrics.readings).toBe(10);
  });

  it('audit export is role limited, chained and tamper evident', () => {
    const n = net();
    readySensor(n, 's1');
    expect(() => n.exportAudit(analyst)).toThrow(/Not permitted/);
    const events = n.exportAudit(auditor);
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['sensor_registered', 'calibration_proposed', 'calibration_decided']));
    expect(n.verifyChain().ok).toBe(true);
    const { prev, digest, ...body } = events[0];
    expect(chainDigest(prev + JSON.stringify({ ...body, actorId: 'evil' }))).not.toBe(digest);
    expect(JSON.stringify(events)).not.toMatch(/Fit and collocation/);
  });

  it('numbers in free text are masked and no role can both ingest and approve', () => {
    const n = net();
    addSensor(n, 's1', 'own-1');
    n.suspendSensor(admin, 's1', 'Owner phoned from 9876543210 about this.');
    const d = n.fileDispute(owner('own-1'), 's1', 'Call me on 9876543210 please.');
    expect(JSON.stringify(d)).not.toContain('9876543210');
    for (const perms of Object.values(ROLE_PERMISSIONS)) {
      expect(perms.includes('ingest') && perms.includes('approve_calibration')).toBe(false);
    }
  });
});
