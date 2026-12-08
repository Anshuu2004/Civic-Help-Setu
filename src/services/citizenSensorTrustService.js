/**
 * Citizen-reported sensor network calibration and trust scoring (#2835).
 *
 * Ingests readings from APPROVED low-cost environmental sensors, applies a reviewed
 * calibration, detects outliers, flat-lining, spikes and drift against a reference,
 * and scores data quality with an uncertainty range. Official advisories need
 * calibrated, trusted sensors and a named human approver; this module only ever
 * produces a DRAFT (`officialAdvisoryIssued: false`).
 *
 * Pure in-process library: no storage, network or learned model. Tolerances in
 * SENSOR_TYPES are SYNTHETIC placeholders; an operator must set real ones from the
 * sensor datasheets and the reference method.
 */

export const SCHEMA_VERSION = 'sensor-trust/1';
export const SCORING_VERSION = '2026.12.08-synthetic';

export class SensorTrustError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'SensorTrustError';
    this.code = code;
  }
}

/** Synthetic per-type limits. `base` is the assumed instrument uncertainty in `unit`. */
export const SENSOR_TYPES = Object.freeze({
  pm25: { unit: 'ug/m3', min: 0, max: 1000, maxStep: 200, biasTol: 10, driftTolPerDay: 3, base: 5 },
  temperature: { unit: 'C', min: -50, max: 60, maxStep: 10, biasTol: 2, driftTolPerDay: 0.5, base: 0.5 },
  humidity: { unit: '%', min: 0, max: 100, maxStep: 30, biasTol: 8, driftTolPerDay: 2, base: 3 },
  noise: { unit: 'dB', min: 20, max: 140, maxStep: 40, biasTol: 5, driftTolPerDay: 1, base: 2 },
});

export const DEFAULTS = Object.freeze({
  maxReadingsPerSensor: 2000,
  minIntervalSec: 30,
  futureSkewSec: 300,
  expectedIntervalMin: 10,
  windowHours: 24,
  flatlineRun: 6,
  madZ: 3.5,
  calibrationValidDays: 90,
  minCalibrationPairs: 8,
  minCalibrationR2: 0.8,
  minTrustedSensors: 3,
  advisoryMinScore: 70,
  retentionDays: 90,
  pairWindowMin: 10,
});

const ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/* ------------------------------------------------------------------ stats */

export function median(values) {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Robust outlier flags using the median absolute deviation (modified z-score). */
export function madOutliers(values, threshold = DEFAULTS.madZ) {
  if (values.length < 5) return values.map(() => false);
  const med = median(values);
  const mad = median(values.map((v) => Math.abs(v - med)));
  if (mad === 0) return values.map((v) => v !== med);
  return values.map((v) => Math.abs((0.6745 * (v - med)) / mad) > threshold);
}

/** Least squares y = gain * x + offset, with r2 and rmse. */
export function linearFit(xs, ys) {
  const n = xs.length;
  if (n < 2 || n !== ys.length) throw new SensorTrustError('Need at least two paired values.');
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0) throw new SensorTrustError('The raw values do not vary, so no calibration can be fitted.', 'degenerate_fit');
  const gain = sxy / sxx;
  const offset = my - gain * mx;
  let sse = 0;
  for (let i = 0; i < n; i += 1) sse += (ys[i] - (gain * xs[i] + offset)) ** 2;
  return { gain, offset, r2: syy === 0 ? 1 : 1 - sse / syy, rmse: Math.sqrt(sse / n), n };
}

/* ------------------------------------------------------------ audit chain */

function hash32(text, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return h >>> 0;
}

/** Tamper-evident (not cryptographic) digest for the audit chain. */
export function chainDigest(text) {
  return hash32(text, 0x811c9dc5).toString(16).padStart(8, '0') + hash32(text, 0x9747b28c).toString(16).padStart(8, '0');
}

export const ROLE_PERMISSIONS = Object.freeze({
  gateway: ['ingest'],
  network_admin: ['register', 'suspend', 'purge', 'view'],
  calibration_engineer: ['propose_calibration', 'view'],
  calibration_reviewer: ['approve_calibration', 'resolve_dispute', 'view'],
  air_officer: ['approve_advisory', 'view'],
  owner: ['dispute', 'delete_own'],
  analyst: ['view', 'draft_advisory'],
  auditor: ['export'],
});
const can = (actor, perm) => Boolean(actor && ROLE_PERMISSIONS[actor.role]?.includes(perm));

/* ----------------------------------------------------------------- network */

export function createSensorNetwork(options = {}) {
  const now = options.now ?? (() => new Date().toISOString());
  const cfg = { ...DEFAULTS, ...options };
  const sensors = new Map();
  const readings = new Map(); // sensorId -> [{ t, raw, cal }]
  const proposals = new Map();
  const disputes = new Map();
  const drafts = new Map();
  const events = [];
  const counters = { accepted: 0, rejected: 0 };
  let seq = 0;

  const nowMs = () => Date.parse(now());
  function log(type, actor, detail = {}) {
    const prev = events.length ? events[events.length - 1].digest : 'genesis';
    const body = { seq: (seq += 1), at: now(), type, actorId: actor?.id ?? 'system', actorRole: actor?.role ?? 'system', detail };
    events.push({ ...body, prev, digest: chainDigest(prev + JSON.stringify(body)) });
  }
  const deny = (actor, action) => {
    log('access_denied', actor, { action });
    throw new SensorTrustError('Not permitted.', 'forbidden');
  };
  const need = (actor, perm) => { if (!can(actor, perm)) deny(actor, perm); };
  const getSensor = (id) => {
    const s = sensors.get(id);
    if (!s) throw new SensorTrustError('Sensor not found.', 'not_found');
    return s;
  };
  const calibrationValid = (s) => Boolean(s.calibration) && nowMs() < Date.parse(s.calibration.validUntil);
  const text = (v, min = 10) => {
    if (typeof v !== 'string' || v.trim().length < min) throw new SensorTrustError(`A text of at least ${min} characters is required.`);
    return v.replace(/\d{5,}/g, '[number]').slice(0, 500);
  };

  const api = {
    /** Only registered, approved sensors can send data. Location is stored at ~1 km precision. */
    registerSensor(actor, input) {
      need(actor, 'register');
      const { sensorId, type, ownerRef, lat, lng } = input ?? {};
      if (typeof sensorId !== 'string' || !ID_RE.test(sensorId)) throw new SensorTrustError('sensorId has an invalid format.');
      if (!SENSOR_TYPES[type]) throw new SensorTrustError('Unknown sensor type.');
      if (sensors.has(sensorId)) throw new SensorTrustError('Sensor already registered.', 'duplicate');
      if (typeof ownerRef !== 'string' || !ID_RE.test(ownerRef)) throw new SensorTrustError('ownerRef must be a pseudonymous id, not a name or contact.');
      if (!isNum(lat) || !isNum(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new SensorTrustError('Invalid location.');
      sensors.set(sensorId, {
        sensorId, type, ownerRef, cell: { lat: round(lat, 2), lng: round(lng, 2) },
        status: 'pending_calibration', calibration: null, hold: null, registeredAt: now(), schemaVersion: SCHEMA_VERSION,
      });
      readings.set(sensorId, []);
      log('sensor_registered', actor, { sensorId, type });
      return { sensorId, status: 'pending_calibration' };
    },

    suspendSensor(actor, sensorId, reason) {
      need(actor, 'suspend');
      const s = getSensor(sensorId);
      s.status = 'suspended';
      s.hold = { reason: text(reason), by: actor.id, at: now() };
      log('sensor_suspended', actor, { sensorId });
    },

    /** Validates and stores one reading. Bad readings are rejected with a reason, never silently dropped. */
    ingest(actor, reading) {
      need(actor, 'ingest');
      const reject = (reason) => {
        counters.rejected += 1;
        return { accepted: false, reason };
      };
      const { sensorId, value, unit, ts } = reading ?? {};
      const s = typeof sensorId === 'string' ? sensors.get(sensorId) : null;
      if (!s) return reject('unknown_sensor');
      if (s.status === 'suspended') return reject('sensor_suspended');
      const spec = SENSOR_TYPES[s.type];
      if (unit !== spec.unit) return reject('wrong_unit');
      if (!isNum(value)) return reject('not_a_number');
      if (value < spec.min || value > spec.max) return reject('out_of_physical_range');
      const t = Date.parse(ts);
      if (Number.isNaN(t)) return reject('bad_timestamp');
      if (t > nowMs() + cfg.futureSkewSec * 1000) return reject('timestamp_in_future');
      const list = readings.get(sensorId);
      const last = list[list.length - 1];
      if (last && t === last.t) return reject('duplicate');
      if (last && t < last.t) return reject('out_of_order');
      if (last && t - last.t < cfg.minIntervalSec * 1000) return reject('rate_limited');
      const cal = s.calibration ? s.calibration.gain * value + s.calibration.offset : null;
      list.push({ t, raw: value, cal });
      if (list.length > cfg.maxReadingsPerSensor) list.shift();
      counters.accepted += 1;
      return { accepted: true, calibratedValue: cal === null ? null : round(cal, 3), calibrated: cal !== null };
    },

    /**
     * Fits a calibration from paired (raw, reference) values and proposes it. It has no
     * effect until a different person approves it.
     */
    proposeCalibration(actor, sensorId, pairs, meta = {}) {
      need(actor, 'propose_calibration');
      getSensor(sensorId);
      if (!Array.isArray(pairs) || pairs.length < cfg.minCalibrationPairs) throw new SensorTrustError(`At least ${cfg.minCalibrationPairs} paired values are required.`, 'too_few_pairs');
      if (pairs.some((p) => !p || !isNum(p.raw) || !isNum(p.reference))) throw new SensorTrustError('Pairs must be numbers.');
      const fit = linearFit(pairs.map((p) => p.raw), pairs.map((p) => p.reference));
      if (fit.r2 < cfg.minCalibrationR2) throw new SensorTrustError(`Calibration fit is too weak (r2 ${round(fit.r2)}).`, 'weak_fit');
      if (fit.gain < 0.2 || fit.gain > 5) throw new SensorTrustError('Calibration gain is implausible.', 'implausible_gain');
      const id = `cal-${String(proposals.size + 1).padStart(4, '0')}`;
      const p = {
        id, sensorId, gain: fit.gain, offset: fit.offset, r2: fit.r2, rmse: fit.rmse, n: fit.n,
        referenceStationId: typeof meta.referenceStationId === 'string' && ID_RE.test(meta.referenceStationId) ? meta.referenceStationId : null,
        method: typeof meta.method === 'string' ? meta.method.slice(0, 120) : 'collocation',
        proposedBy: actor.id, proposedAt: now(), status: 'pending',
      };
      if (!p.referenceStationId) throw new SensorTrustError('referenceStationId is required.');
      proposals.set(id, p);
      log('calibration_proposed', actor, { id, sensorId, n: fit.n, r2: round(fit.r2, 3) });
      return { id, gain: round(fit.gain, 4), offset: round(fit.offset, 4), r2: round(fit.r2, 3), rmse: round(fit.rmse, 3), status: 'pending' };
    },

    approveCalibration(actor, proposalId, approve, rationale) {
      need(actor, 'approve_calibration');
      const p = proposals.get(proposalId);
      if (!p) throw new SensorTrustError('Proposal not found.', 'not_found');
      if (p.status !== 'pending') throw new SensorTrustError('Proposal already decided.', 'bad_state');
      if (p.proposedBy === actor.id) deny(actor, 'approve_own_calibration');
      p.reviewNote = text(rationale);
      p.status = approve ? 'approved' : 'rejected';
      if (approve) {
        const s = getSensor(p.sensorId);
        const prior = s.calibration;
        s.calibration = {
          proposalId, gain: p.gain, offset: p.offset, rmse: p.rmse, r2: p.r2, n: p.n, referenceStationId: p.referenceStationId,
          calibratedAt: now(), validUntil: new Date(nowMs() + cfg.calibrationValidDays * 86400000).toISOString(), previous: prior ? prior.proposalId : null,
        };
        if (s.status === 'pending_calibration') s.status = 'calibrated';
      }
      log('calibration_decided', actor, { proposalId, approve: Boolean(approve) });
      return { id: proposalId, status: p.status };
    },

    /** Restores the previous calibration if the current one is bad. Needs a reviewer. */
    rollbackCalibration(actor, sensorId, reason) {
      need(actor, 'approve_calibration');
      const s = getSensor(sensorId);
      const prevId = s.calibration?.previous;
      if (!prevId) {
        s.calibration = null;
        s.status = 'pending_calibration';
      } else {
        const p = proposals.get(prevId);
        s.calibration = { proposalId: prevId, gain: p.gain, offset: p.offset, rmse: p.rmse, r2: p.r2, n: p.n, referenceStationId: p.referenceStationId, calibratedAt: now(), validUntil: new Date(nowMs() + cfg.calibrationValidDays * 86400000).toISOString(), previous: null };
      }
      log('calibration_rolled_back', actor, { sensorId, reason: text(reason) });
    },

    /**
     * Quality and trust for one sensor. `reference` is an array of { ts, value } from a
     * collocated or nearby official instrument, in the same unit. Without it, accuracy is
     * unknown and the score is capped at 69.
     */
    assess(actor, sensorId, { reference = [], windowHours = cfg.windowHours } = {}) {
      need(actor, 'view');
      const s = getSensor(sensorId);
      const spec = SENSOR_TYPES[s.type];
      const end = nowMs();
      const start = end - windowHours * 3600000;
      const rows = readings.get(sensorId).filter((r) => r.t >= start && r.t <= end);
      const values = rows.map((r) => (r.cal === null ? r.raw : r.cal));
      const flags = [];

      const expected = Math.max(1, (windowHours * 60) / cfg.expectedIntervalMin);
      const completeness = Math.min(1, rows.length / expected);
      const outlierFlags = madOutliers(values, cfg.madZ);
      const outlierRate = values.length ? outlierFlags.filter(Boolean).length / values.length : 0;
      let spikes = 0;
      for (let i = 1; i < rows.length; i += 1) {
        if (rows[i].t - rows[i - 1].t <= 15 * 60000 && Math.abs(values[i] - values[i - 1]) > spec.maxStep) spikes += 1;
      }
      let run = 1;
      let maxRun = 1;
      for (let i = 1; i < values.length; i += 1) {
        run = values[i] === values[i - 1] ? run + 1 : 1;
        if (run > maxRun) maxRun = run;
      }
      const flatlined = maxRun >= cfg.flatlineRun;

      // accuracy against the reference
      const pairs = [];
      for (const ref of reference) {
        const rt = Date.parse(ref?.ts);
        if (Number.isNaN(rt) || !isNum(ref?.value)) continue;
        let best = null;
        for (let i = 0; i < rows.length; i += 1) {
          const d = Math.abs(rows[i].t - rt);
          if (d <= cfg.pairWindowMin * 60000 && (!best || d < best.d)) best = { d, v: values[i] };
        }
        if (best) pairs.push({ t: rt, resid: best.v - ref.value });
      }
      let bias = null;
      let driftPerDay = null;
      let rmse = null;
      if (pairs.length >= 5) {
        bias = pairs.reduce((a, p) => a + p.resid, 0) / pairs.length;
        rmse = Math.sqrt(pairs.reduce((a, p) => a + p.resid ** 2, 0) / pairs.length);
        const t0 = pairs[0].t;
        const spanDays = (pairs[pairs.length - 1].t - t0) / 86400000;
        if (spanDays > 0) {
          try {
            driftPerDay = linearFit(pairs.map((p) => (p.t - t0) / 86400000), pairs.map((p) => p.resid)).gain;
          } catch { driftPerDay = 0; }
        }
      }

      const calOk = calibrationValid(s);
      const calAgeDays = s.calibration ? (end - Date.parse(s.calibration.calibratedAt)) / 86400000 : null;
      const calibrationScore = !s.calibration ? 0 : calOk ? 1 - 0.3 * Math.min(1, calAgeDays / cfg.calibrationValidDays) : 0.3;
      const outlierScore = 1 - Math.min(1, outlierRate * 5);
      const stabilityScore = (flatlined ? 0 : 1) * (1 - Math.min(1, spikes / Math.max(1, values.length) * 10));
      let accuracyScore = null;
      if (bias !== null) {
        const biasPart = 1 - Math.min(1, Math.abs(bias) / spec.biasTol);
        const driftPart = driftPerDay === null ? 1 : 1 - Math.min(1, Math.abs(driftPerDay) / spec.driftTolPerDay);
        accuracyScore = Math.min(biasPart, driftPart);
      }

      const parts = [['calibration', 0.3, calibrationScore], ['completeness', 0.15, completeness], ['outliers', 0.15, outlierScore], ['stability', 0.1, stabilityScore]];
      if (accuracyScore !== null) parts.push(['accuracy', 0.3, accuracyScore]);
      const wsum = parts.reduce((a, p) => a + p[1], 0);
      let score = (parts.reduce((a, p) => a + p[1] * p[2], 0) / wsum) * 100;
      if (accuracyScore === null) {
        score = Math.min(score, 69);
        flags.push('no_reference_data');
      }
      if (!s.calibration) flags.push('uncalibrated');
      else if (!calOk) flags.push('calibration_expired');
      if (flatlined) flags.push('flatline');
      if (spikes > 0) flags.push('spikes');
      if (outlierRate > 0.1) flags.push('many_outliers');
      if (completeness < 0.5) flags.push('sparse_data');
      if (bias !== null && Math.abs(bias) > spec.biasTol) flags.push('bias_high');
      if (driftPerDay !== null && Math.abs(driftPerDay) > spec.driftTolPerDay) flags.push('drift_high');
      if (s.status === 'suspended') {
        flags.push('suspended');
        score = 0;
      }
      if (!s.calibration) score = Math.min(score, 39);
      score = Math.round(score);

      const uncertainty = accuracyScore === null
        ? spec.base * 3
        : Math.sqrt((rmse ?? 0) ** 2 + (bias ?? 0) ** 2 + spec.base ** 2);
      const grade = score >= 80 ? 'high' : score >= 60 ? 'medium' : score >= 40 ? 'low' : 'unusable';
      const level = values.length ? median(values) : null;

      return {
        schemaVersion: SCHEMA_VERSION,
        scoringVersion: SCORING_VERSION,
        sensorId,
        type: s.type,
        unit: spec.unit,
        score,
        grade,
        flags,
        components: Object.fromEntries(parts.map((p) => [p[0], round(p[2], 3)])),
        metrics: { readings: values.length, completeness: round(completeness, 3), outlierRate: round(outlierRate, 3), spikes, longestRun: maxRun, pairs: pairs.length, bias: bias === null ? null : round(bias, 3), driftPerDay: driftPerDay === null ? null : round(driftPerDay, 3) },
        medianValue: level === null ? null : round(level, 2),
        uncertainty: round(uncertainty, 2),
        uncertaintyNote: accuracyScore === null ? 'Heuristic range: no reference data was supplied.' : 'Combines reference error, bias and instrument base uncertainty.',
        calibration: s.calibration ? { valid: calOk, calibratedAt: s.calibration.calibratedAt, validUntil: s.calibration.validUntil, n: s.calibration.n, r2: round(s.calibration.r2, 3) } : null,
        advisory: true,
        explanation: explain(grade, flags),
      };
    },

    /** Owner or network admin can contest a quality hold; a reviewer decides. */
    fileDispute(actor, sensorId, reason) {
      need(actor, 'dispute');
      const s = getSensor(sensorId);
      if (s.ownerRef !== actor.id) deny(actor, 'dispute_not_owner');
      const id = `dsp-${String(disputes.size + 1).padStart(4, '0')}`;
      disputes.set(id, { id, sensorId, reason: text(reason), by: actor.id, status: 'open' });
      log('dispute_filed', actor, { id, sensorId });
      return { id, status: 'open' };
    },

    resolveDispute(actor, id, uphold, rationale) {
      need(actor, 'resolve_dispute');
      const d = disputes.get(id);
      if (!d) throw new SensorTrustError('Dispute not found.', 'not_found');
      if (d.status !== 'open') throw new SensorTrustError('Dispute already resolved.', 'bad_state');
      d.rationale = text(rationale);
      d.status = uphold ? 'upheld' : 'rejected';
      const s = getSensor(d.sensorId);
      if (uphold && s.status === 'suspended') {
        s.status = s.calibration ? 'calibrated' : 'pending_calibration';
        s.hold = null;
      }
      log('dispute_resolved', actor, { id, upheld: Boolean(uphold) });
      return { id, status: d.status };
    },

    /**
     * Draft of an area reading from trusted sensors only. It is labelled indicative and
     * needs a named officer before anything is published. Nothing is published here.
     */
    draftAdvisory(actor, { type, sensorIds, references = {} }) {
      need(actor, 'draft_advisory');
      if (!SENSOR_TYPES[type]) throw new SensorTrustError('Unknown sensor type.');
      if (!Array.isArray(sensorIds) || sensorIds.length === 0) throw new SensorTrustError('sensorIds is required.');
      const viewer = { id: actor.id, role: 'analyst' };
      const used = [];
      const excluded = [];
      for (const id of [...new Set(sensorIds)]) {
        const s = sensors.get(id);
        if (!s || s.type !== type) { excluded.push({ sensorId: id, why: 'unknown_or_wrong_type' }); continue; }
        const a = api.assess(viewer, id, { reference: references[id] ?? [] });
        if (!calibrationValid(s)) excluded.push({ sensorId: id, why: 'needs_calibration' });
        else if (a.score < cfg.advisoryMinScore) excluded.push({ sensorId: id, why: 'trust_below_threshold', score: a.score });
        else if (a.medianValue === null) excluded.push({ sensorId: id, why: 'no_data' });
        else used.push(a);
      }
      const id = `adv-${String(drafts.size + 1).padStart(4, '0')}`;
      const base = { id, type, unit: SENSOR_TYPES[type].unit, scoringVersion: SCORING_VERSION, excluded, officialAdvisoryIssued: false, requiresHumanApproval: true };
      let draft;
      if (used.length < cfg.minTrustedSensors) {
        draft = { ...base, status: 'insufficient_trusted_sensors', usedSensors: used.map((u) => u.sensorId), explanation: `Fewer than ${cfg.minTrustedSensors} calibrated, trusted sensors are available, so no area value is given.` };
      } else {
        const vals = used.map((u) => u.medianValue);
        const unc = Math.sqrt(used.reduce((a, u) => a + u.uncertainty ** 2, 0) / used.length);
        draft = {
          ...base, status: 'draft_pending_approval', usedSensors: used.map((u) => u.sensorId),
          indicativeValue: round(median(vals), 2), range: { low: round(Math.min(...vals), 2), high: round(Math.max(...vals), 2) }, uncertainty: round(unc, 2),
          explanation: 'Indicative value from calibrated community sensors. It is not an official reading until an officer approves it.',
        };
      }
      drafts.set(id, { ...draft });
      log('advisory_drafted', actor, { id, status: draft.status, used: draft.usedSensors.length });
      return draft;
    },

    approveAdvisory(actor, id, approve, rationale) {
      need(actor, 'approve_advisory');
      const d = drafts.get(id);
      if (!d) throw new SensorTrustError('Draft not found.', 'not_found');
      if (d.status !== 'draft_pending_approval') throw new SensorTrustError('Only a complete draft can be approved.', 'bad_state');
      d.rationale = text(rationale);
      d.status = approve ? 'approved_for_publication' : 'rejected';
      d.approvedBy = actor.id;
      log('advisory_decided', actor, { id, approve: Boolean(approve) });
      return { ...d };
    },

    /** Owner removes their sensor and its readings. */
    deleteOwnSensor(actor, sensorId) {
      need(actor, 'delete_own');
      const s = getSensor(sensorId);
      if (s.ownerRef !== actor.id) deny(actor, 'delete_not_owner');
      sensors.delete(sensorId);
      readings.delete(sensorId);
      log('sensor_deleted', actor, { sensorId });
    },

    purgeOldReadings(actor) {
      need(actor, 'purge');
      const cutoff = nowMs() - cfg.retentionDays * 86400000;
      let removed = 0;
      for (const [id, list] of readings) {
        const keep = list.filter((r) => r.t >= cutoff);
        removed += list.length - keep.length;
        readings.set(id, keep);
      }
      log('retention_purge', actor, { removed, retentionDays: cfg.retentionDays });
      return { removed };
    },

    exportAudit(actor) {
      need(actor, 'export');
      log('audit_exported', actor, { count: events.length });
      return events.map((e) => JSON.parse(JSON.stringify(e)));
    },

    verifyChain() {
      let prev = 'genesis';
      for (const e of events) {
        const { prev: p, digest, ...body } = e;
        if (p !== prev || chainDigest(prev + JSON.stringify(body)) !== digest) return { ok: false, brokenAt: e.seq };
        prev = digest;
      }
      return { ok: true, length: events.length };
    },

    /** Operational counters for dashboards. */
    metrics: () => ({ ...counters, sensors: sensors.size, openDisputes: [...disputes.values()].filter((d) => d.status === 'open').length }),
  };
  return api;
}

function explain(grade, flags) {
  const map = {
    uncalibrated: 'has no approved calibration',
    calibration_expired: 'its calibration has expired',
    no_reference_data: 'it could not be compared with an official instrument',
    flatline: 'it reports the same value repeatedly',
    spikes: 'it shows sudden jumps',
    many_outliers: 'many readings are far from its usual values',
    sparse_data: 'it sent few readings',
    bias_high: 'it differs from the reference by more than allowed',
    drift_high: 'it is drifting away from the reference',
    suspended: 'it is suspended',
  };
  const reasons = flags.map((f) => map[f]).filter(Boolean);
  const head = `Data quality is ${grade}. This is a guide for staff, not a verdict on the sensor owner.`;
  return reasons.length ? `${head} Reasons: ${reasons.join('; ')}.` : head;
}
