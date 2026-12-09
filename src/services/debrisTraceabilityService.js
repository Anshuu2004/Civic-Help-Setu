/**
 * Construction debris transport and disposal traceability (#2774).
 *
 * A pure, deterministic, dependency-free core. It reuses sha256Hex and canonicalStringify
 * from privacyIntegrityService and hmacSha256Hex from assetMaintenancePassportService. No
 * storage, network or UI. Nothing imports it yet.
 *
 *  - A generator asks for a debris job (opaque site reference, ward, categories with
 *    estimated tonnes). An authority approves it, naming the approved facilities and the
 *    transporter. Each load is a trip with an opaque QR token.
 *  - A trip has three signed events: pickup (transporter key), weighbridge receipt
 *    (the facility's weighbridge key) and disposal acceptance (the facility key). The
 *    registry checks the signature, the key's role and validity, the order, replay and
 *    the facility rules, then appends the event to the trip's hash chain. Problems that
 *    are facts about the world (an unapproved facility, a weight mismatch, a late
 *    delivery) are recorded as flags, not dropped. Problems with the message itself (bad
 *    signature, wrong key, out of order, replay) are rejected and audited.
 *  - Vehicle plates are never stored: a salted hash gives an opaque vehicle reference.
 *    No personal data is accepted. The public QR scan shows only the stage, categories
 *    and approved facilities, and unknown or retired tokens get a neutral answer.
 *  - Flags are advisory prompts for authority review. Nothing here penalises anyone.
 *  - Robust-z weight anomaly detection is compared with a fixed-tolerance baseline by
 *    `evaluateAnomalyDetection` (precision and recall with Wilson intervals).
 *
 * Signatures are symmetric (the registry holds the secrets it verifies with). Public
 * offline verification would need asymmetric signatures, which this module does not
 * provide. Fixtures used by the tests are synthetic.
 */

import { canonicalStringify, sha256Hex } from './privacyIntegrityService.js';
import { hmacSha256Hex } from './assetMaintenancePassportService.js';

export const SCHEMA_VERSION = 1;
export const RULE_VERSION = 'dtr-rules-1';
export const GENESIS_HASH = '0'.repeat(64);
export const TOKEN_PREFIX = 'DBR1';
export const CATEGORIES = Object.freeze(['concrete', 'soil_sand', 'brick_masonry', 'metal_wood', 'mixed']);
export const FACILITY_TYPES = Object.freeze(['recycling_plant', 'landfill', 'reuse_site']);
export const PARTY_TYPES = Object.freeze(['transporter', 'weighbridge', 'facility']);
export const EVENT_TYPES = Object.freeze(['pickup', 'weighbridge', 'disposal']);
export const ROLES = Object.freeze(['public', 'generator', 'transporter', 'facility', 'ward_officer', 'authority', 'auditor', 'admin']);

const HOUR_MS = 3600000;
const DAY_MS = 86400000;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const WARD_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/;
const NONCE_RE = /^[A-Za-z0-9]{8,32}$/;
const TICKET_RE = /^[A-Za-z0-9-]{3,32}$/;

export const DEFAULT_CONFIG = Object.freeze({
  weightTolerance: 0.25,
  disposalTolerance: 0.05,
  overQuantityTolerance: 0.1,
  maxTransitHours: 12,
  maxDisposalHours: 24,
  maxTripKg: 40000,
  maxTripsPerJob: 500,
  maxJobs: 20000,
  clockSkewMinutes: 5,
  maxScansPerMinute: 20,
  maxScanCallers: 5000,
  suppressBelow: 5,
  robustZThreshold: 3.5,
  minGroupForRobust: 8,
});

export class DebrisTraceError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'DebrisTraceError';
    this.code = code;
  }
}

export function validateConfig(overrides = {}) {
  if (!overrides || typeof overrides !== 'object') throw new DebrisTraceError('config must be an object', 'invalid_config');
  const cfg = { ...DEFAULT_CONFIG, ...overrides };
  for (const k of ['weightTolerance', 'disposalTolerance', 'overQuantityTolerance']) {
    if (typeof cfg[k] !== 'number' || !(cfg[k] > 0 && cfg[k] <= 1)) throw new DebrisTraceError(`${k} must be in (0, 1]`, 'invalid_config');
  }
  for (const k of ['maxTransitHours', 'maxDisposalHours', 'maxTripKg', 'maxTripsPerJob', 'maxJobs', 'clockSkewMinutes', 'maxScansPerMinute', 'maxScanCallers', 'suppressBelow', 'minGroupForRobust']) {
    if (!Number.isInteger(cfg[k]) || cfg[k] < 1) throw new DebrisTraceError(`${k} must be a positive integer`, 'invalid_config');
  }
  if (typeof cfg.robustZThreshold !== 'number' || cfg.robustZThreshold <= 0) throw new DebrisTraceError('robustZThreshold must be positive', 'invalid_config');
  return cfg;
}

/* ------------------------------------------------------------ helpers */

const iso = (ms) => new Date(ms).toISOString();
const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);

function parseTime(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(s)) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function parseDay(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const ms = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(ms) && dayKey(ms) === s ? ms : null;
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function wilsonInterval(k, n, z = 1.96) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || n <= 0 || k < 0 || k > n) return { low: 0, high: 1, n: Math.max(0, n || 0) };
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { low: round(Math.max(0, centre - half), 4), high: round(Math.min(1, centre + half), 4), n };
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Signs an event payload with a party key. Used by field devices and by tests. */
export function signEvent(secret, keyId, payload) {
  return { payload, keyId, signature: hmacSha256Hex(secret, canonicalStringify({ keyId, payload })) };
}

export function normalizePlate(plate) {
  if (typeof plate !== 'string') return null;
  const p = plate.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z0-9]{4,12}$/.test(p) ? p : null;
}

/* ----------------------------------------------------- anomaly detection */

/**
 * Flags trips whose net/declared weight ratio is unusual. trips: [{ id, category, ratio }].
 * method 'fixed' uses |ratio - 1| > tolerance. method 'robust_z' uses median and MAD of
 * log ratio within each category, and falls back to the fixed rule for categories with
 * fewer than minGroupForRobust trips (the fallback is stated in the output).
 */
export function detectWeightAnomalies(trips, { method = 'robust_z', config = DEFAULT_CONFIG } = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  if (!Array.isArray(trips)) throw new DebrisTraceError('trips must be an array');
  if (!['fixed', 'robust_z'].includes(method)) throw new DebrisTraceError('method must be fixed or robust_z');
  const valid = trips.filter((t) => t && Number.isFinite(t.ratio) && t.ratio > 0);
  const groups = new Map();
  for (const t of valid) {
    if (!groups.has(t.category)) groups.set(t.category, []);
    groups.get(t.category).push(t);
  }
  const out = [];
  for (const [category, list] of [...groups.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const useRobust = method === 'robust_z' && list.length >= cfg.minGroupForRobust;
    const logs = list.map((t) => Math.log(t.ratio));
    const med = median(logs);
    const mad = median(logs.map((x) => Math.abs(x - med)));
    for (const t of list) {
      if (useRobust && mad > 0) {
        const z = (0.6745 * (Math.log(t.ratio) - med)) / mad;
        out.push({ id: t.id, category, flagged: Math.abs(z) > cfg.robustZThreshold, score: round(z, 3), method: 'robust_z' });
      } else {
        const dev = Math.abs(t.ratio - 1);
        const why = method === 'robust_z' ? (list.length < cfg.minGroupForRobust ? 'group_too_small' : 'no_spread') : 'requested';
        out.push({ id: t.id, category, flagged: dev > cfg.weightTolerance, score: round(dev, 3), method: 'fixed', fallbackReason: why });
      }
    }
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Labelled trips: [{ id, category, ratio, anomalous }]. Compares the two methods. */
export function evaluateAnomalyDetection(labelled, opts = {}) {
  if (!Array.isArray(labelled) || !labelled.length) throw new DebrisTraceError('labelled trips are required');
  const truth = new Map(labelled.map((t) => [t.id, !!t.anomalous]));
  const score = (method) => {
    const res = detectWeightAnomalies(labelled, { method, config: opts.config });
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const r of res) {
      const t = truth.get(r.id);
      if (r.flagged && t) tp += 1;
      else if (r.flagged && !t) fp += 1;
      else if (!r.flagged && t) fn += 1;
    }
    const precision = tp + fp ? tp / (tp + fp) : null;
    const recall = tp + fn ? tp / (tp + fn) : null;
    return {
      tp, fp, fn,
      precision: precision === null ? null : round(precision, 4),
      recall: recall === null ? null : round(recall, 4),
      precisionInterval: wilsonInterval(tp, tp + fp),
      recallInterval: wilsonInterval(tp, tp + fn),
    };
  };
  return { trips: labelled.length, baselineFixed: score('fixed'), robustZ: score('robust_z'), note: 'Synthetic labelled data only. Intervals describe sampling uncertainty, not real-world accuracy.' };
}

/* ----------------------------------------------------------- registry */

const PERMS = Object.freeze({
  public: [],
  generator: ['request_job', 'view_own_job'],
  transporter: ['register_vehicle', 'create_trip', 'submit_event', 'view_own_trip'],
  facility: ['submit_event', 'view_own_trip'],
  ward_officer: ['view_ward'],
  authority: ['approve_job', 'view_all', 'review_trip', 'sweep', 'export', 'reissue_token', 'view_ward'],
  auditor: ['view_all', 'read_audit', 'export', 'view_ward'],
  admin: ['approve_job', 'view_all', 'review_trip', 'sweep', 'export', 'reissue_token', 'view_ward', 'read_audit', 'manage_registry'],
});
const hasPerm = (role, p) => Object.prototype.hasOwnProperty.call(PERMS, role) && PERMS[role].includes(p);

export function createDebrisTraceability({ config = {}, now = () => Date.now(), tokenSalt, vehicleSalt } = {}) {
  const cfg = validateConfig(config);
  if (typeof tokenSalt !== 'string' || tokenSalt.length < 16) throw new DebrisTraceError('tokenSalt of at least 16 characters is required', 'invalid_config');
  if (typeof vehicleSalt !== 'string' || vehicleSalt.length < 16) throw new DebrisTraceError('vehicleSalt of at least 16 characters is required', 'invalid_config');

  const facilities = new Map();
  const keys = new Map();
  const vehicles = new Map(); // vehicleRef -> { transporterId }
  const jobs = new Map();
  const trips = new Map();
  const tokens = new Map(); // token -> tripId
  const usedNonces = new Set();
  const tickets = new Set();
  const scans = new Map(); // hashed caller -> timestamps
  const audit = [];
  let jobSeq = 0;
  let tripSeq = 0;

  const nowMs = () => {
    const v = now();
    if (!Number.isFinite(v)) throw new DebrisTraceError('clock returned an invalid time', 'invalid_clock');
    return v;
  };

  function record(actor, action, target, detail = {}, outcome = 'ok') {
    const prev = audit.length ? audit[audit.length - 1].hash : GENESIS_HASH;
    const body = {
      seq: audit.length + 1,
      at: iso(nowMs()),
      actorId: actor && typeof actor.id === 'string' && ID_RE.test(actor.id) ? actor.id : 'unknown',
      role: actor && ROLES.includes(actor.role) ? actor.role : 'none',
      action,
      target: target || null,
      outcome,
      detail,
      ruleVersion: RULE_VERSION,
      prevHash: prev,
    };
    audit.push({ ...body, hash: sha256Hex(canonicalStringify(body)) });
  }
  const deny = (actor, action, target, message) => {
    record(actor, action, target, {}, 'denied');
    throw new DebrisTraceError(message, 'forbidden');
  };
  const need = (actor, perm, target = null) => {
    if (!actor || !ROLES.includes(actor.role) || !hasPerm(actor.role, perm)) deny(actor, perm, target, `role cannot perform ${perm}`);
  };
  const reason = (r, min = 5) => {
    if (typeof r !== 'string' || r.trim().length < min || r.length > 300) throw new DebrisTraceError(`a reason of ${min} to 300 characters is required`);
    return r.trim();
  };

  /* ------------- registry management ------------- */
  function registerFacility(actor, f) {
    need(actor, 'manage_registry');
    if (!f || typeof f !== 'object') throw new DebrisTraceError('facility must be an object');
    for (const k of Object.keys(f)) if (!['id', 'type', 'ward', 'acceptedCategories', 'dailyCapacityTonnes', 'validUntil'].includes(k)) throw new DebrisTraceError(`field ${k} is not allowed`, 'unknown_field');
    if (typeof f.id !== 'string' || !ID_RE.test(f.id)) throw new DebrisTraceError('bad facility id');
    if (!FACILITY_TYPES.includes(f.type)) throw new DebrisTraceError('bad facility type');
    if (typeof f.ward !== 'string' || !WARD_RE.test(f.ward)) throw new DebrisTraceError('bad ward');
    if (!Array.isArray(f.acceptedCategories) || !f.acceptedCategories.length || !f.acceptedCategories.every((c) => CATEGORIES.includes(c))) throw new DebrisTraceError('bad acceptedCategories');
    if (typeof f.dailyCapacityTonnes !== 'number' || !(f.dailyCapacityTonnes > 0 && f.dailyCapacityTonnes <= 100000)) throw new DebrisTraceError('bad dailyCapacityTonnes');
    const validUntil = parseDay(f.validUntil);
    if (validUntil === null) throw new DebrisTraceError('bad validUntil');
    if (facilities.has(f.id)) throw new DebrisTraceError('facility already exists', 'duplicate');
    facilities.set(f.id, { id: f.id, type: f.type, ward: f.ward, acceptedCategories: [...new Set(f.acceptedCategories)].sort(), dailyCapacityKg: Math.round(f.dailyCapacityTonnes * 1000), validUntilMs: validUntil, status: 'active' });
    record(actor, 'register_facility', f.id);
    return { id: f.id };
  }

  function setFacilityStatus(actor, id, { status, reason: r }) {
    need(actor, 'manage_registry', id);
    const f = facilities.get(id);
    if (!f) throw new DebrisTraceError('unknown facility', 'not_found');
    if (!['active', 'suspended'].includes(status)) throw new DebrisTraceError('status must be active or suspended');
    f.status = status;
    record(actor, 'facility_status', id, { status, reason: reason(r) });
    return { id, status };
  }

  function registerKey(actor, k) {
    need(actor, 'manage_registry');
    if (!k || typeof k !== 'object') throw new DebrisTraceError('key must be an object');
    if (typeof k.keyId !== 'string' || !ID_RE.test(k.keyId) || keys.has(k.keyId)) throw new DebrisTraceError('bad or duplicate keyId');
    if (!PARTY_TYPES.includes(k.partyType)) throw new DebrisTraceError('bad partyType');
    if (typeof k.partyId !== 'string' || !ID_RE.test(k.partyId)) throw new DebrisTraceError('bad partyId');
    if (typeof k.secret !== 'string' || k.secret.length < 16) throw new DebrisTraceError('secret must be at least 16 characters');
    const from = parseDay(k.validFrom);
    const until = parseDay(k.validUntil);
    if (from === null || until === null || until < from) throw new DebrisTraceError('bad validity window');
    keys.set(k.keyId, { keyId: k.keyId, partyType: k.partyType, partyId: k.partyId, secret: k.secret, fromMs: from, untilMs: until + DAY_MS - 1, revokedFromMs: null });
    record(actor, 'register_key', k.keyId, { partyType: k.partyType });
    return { keyId: k.keyId };
  }

  function revokeKey(actor, keyId, { effectiveAt, reason: r }) {
    need(actor, 'manage_registry', keyId);
    const k = keys.get(keyId);
    if (!k) throw new DebrisTraceError('unknown key', 'not_found');
    const t = parseTime(effectiveAt);
    if (t === null) throw new DebrisTraceError('effectiveAt must be an ISO time');
    k.revokedFromMs = k.revokedFromMs === null ? t : Math.min(k.revokedFromMs, t);
    record(actor, 'revoke_key', keyId, { reason: reason(r) });
    return { keyId, revokedFrom: iso(k.revokedFromMs) };
  }

  function registerVehicle(actor, { plate }) {
    need(actor, 'register_vehicle');
    const p = normalizePlate(plate);
    if (!p) throw new DebrisTraceError('plate must be 4 to 12 letters or digits');
    const ref = `veh-${sha256Hex(`${vehicleSalt}|${p}`).slice(0, 12)}`;
    vehicles.set(ref, { transporterId: actor.partyId || actor.id });
    record(actor, 'register_vehicle', ref);
    return { vehicleRef: ref };
  }

  /* ------------- jobs ------------- */
  function requestJob(actor, req) {
    need(actor, 'request_job');
    if (!req || typeof req !== 'object') throw new DebrisTraceError('job request must be an object');
    for (const k of Object.keys(req)) if (!['siteRef', 'ward', 'categories', 'validFrom', 'validUntil'].includes(k)) throw new DebrisTraceError(`field ${k} is not allowed`, 'unknown_field');
    if (typeof req.siteRef !== 'string' || !ID_RE.test(req.siteRef)) throw new DebrisTraceError('bad siteRef');
    if (typeof req.ward !== 'string' || !WARD_RE.test(req.ward)) throw new DebrisTraceError('bad ward');
    if (!Array.isArray(req.categories) || !req.categories.length || req.categories.length > CATEGORIES.length) throw new DebrisTraceError('bad categories');
    const seen = new Set();
    const cats = req.categories.map((c) => {
      if (!c || !CATEGORIES.includes(c.category) || seen.has(c.category)) throw new DebrisTraceError('bad or repeated category');
      if (typeof c.estimatedTonnes !== 'number' || !(c.estimatedTonnes > 0 && c.estimatedTonnes <= 100000)) throw new DebrisTraceError('bad estimatedTonnes');
      seen.add(c.category);
      return { category: c.category, estimatedKg: Math.round(c.estimatedTonnes * 1000) };
    });
    const from = parseDay(req.validFrom);
    const until = parseDay(req.validUntil);
    if (from === null || until === null || until < from || until - from > 365 * DAY_MS) throw new DebrisTraceError('bad validity window');
    if (jobs.size >= cfg.maxJobs) throw new DebrisTraceError('job capacity reached', 'capacity');
    jobSeq += 1;
    const job = {
      id: `JOB-${String(jobSeq).padStart(5, '0')}`, siteRef: req.siteRef, requestedBy: actor.id, ward: req.ward, categories: cats,
      fromMs: from, untilMs: until + DAY_MS - 1, status: 'requested', facilityIds: [], transporterId: null, trips: [], decision: null,
    };
    jobs.set(job.id, job);
    record(actor, 'request_job', job.id, { ward: job.ward });
    return { id: job.id, status: job.status };
  }

  function approveJob(actor, jobId, { decision, facilityIds, transporterId, reason: r }) {
    need(actor, 'approve_job', jobId);
    const job = jobs.get(jobId);
    if (!job) throw new DebrisTraceError('unknown job', 'not_found');
    if (job.status !== 'requested') throw new DebrisTraceError('job is not awaiting a decision', 'bad_state');
    const why = reason(r);
    if (decision === 'reject') {
      job.status = 'rejected';
      job.decision = { by: actor.id, at: iso(nowMs()), reason: why };
      record(actor, 'reject_job', jobId);
      return { id: jobId, status: job.status };
    }
    if (decision !== 'approve') throw new DebrisTraceError('decision must be approve or reject');
    if (!Array.isArray(facilityIds) || !facilityIds.length) throw new DebrisTraceError('at least one facility is required');
    if (typeof transporterId !== 'string' || !ID_RE.test(transporterId)) throw new DebrisTraceError('bad transporterId');
    for (const fid of facilityIds) {
      const f = facilities.get(fid);
      if (!f || f.status !== 'active') throw new DebrisTraceError(`facility ${fid} is not active`, 'bad_facility');
      if (f.validUntilMs < job.untilMs) throw new DebrisTraceError(`facility ${fid} approval ends before the job does`, 'bad_facility');
    }
    for (const c of job.categories) {
      if (!facilityIds.some((fid) => facilities.get(fid).acceptedCategories.includes(c.category))) throw new DebrisTraceError(`no approved facility accepts ${c.category}`, 'bad_facility');
    }
    job.facilityIds = [...new Set(facilityIds)].sort();
    job.transporterId = transporterId;
    job.status = 'approved';
    job.decision = { by: actor.id, at: iso(nowMs()), reason: why };
    record(actor, 'approve_job', jobId, { facilities: job.facilityIds.length });
    return { id: jobId, status: job.status };
  }

  /* ------------- trips and tokens ------------- */
  const tokenFor = (tripId, nonce) => `${TOKEN_PREFIX}.${tripId}.${nonce}.${sha256Hex(`${TOKEN_PREFIX}|${tripId}|${nonce}|${tokenSalt}`).slice(0, 6)}`;

  function issueToken(trip) {
    const nonce = sha256Hex(`${tokenSalt}|${trip.id}|${trip.tokenGen}`).slice(0, 8);
    const token = tokenFor(trip.id, nonce);
    tokens.set(token, trip.id);
    trip.token = token;
    return token;
  }

  function createTrip(actor, jobId, { vehicleRef }) {
    need(actor, 'create_trip', jobId);
    const job = jobs.get(jobId);
    if (!job) throw new DebrisTraceError('unknown job', 'not_found');
    if (job.status !== 'approved') throw new DebrisTraceError('job is not approved', 'bad_state');
    if ((actor.partyId || actor.id) !== job.transporterId) deny(actor, 'create_trip', jobId, 'this job is assigned to another transporter');
    const veh = vehicles.get(vehicleRef);
    if (!veh || veh.transporterId !== job.transporterId) throw new DebrisTraceError('unknown vehicle for this transporter', 'bad_vehicle');
    const t = nowMs();
    if (t < job.fromMs || t > job.untilMs) throw new DebrisTraceError('job is outside its validity window', 'bad_state');
    if (job.trips.length >= cfg.maxTripsPerJob) throw new DebrisTraceError('trip limit reached for this job', 'capacity');
    tripSeq += 1;
    const trip = { id: `TRP-${String(tripSeq).padStart(6, '0')}`, jobId, vehicleRef, stage: 'created', events: [], flags: [], review: null, tokenGen: 0, token: null, createdMs: t, declaredKg: null, netKg: null, category: null, facilityId: null, lastAtMs: t };
    trips.set(trip.id, trip);
    job.trips.push(trip.id);
    const token = issueToken(trip);
    record(actor, 'create_trip', trip.id, { jobId });
    return { tripId: trip.id, token };
  }

  function reissueToken(actor, tripId, { reason: r }) {
    need(actor, 'reissue_token', tripId);
    const trip = trips.get(tripId);
    if (!trip) throw new DebrisTraceError('unknown trip', 'not_found');
    tokens.delete(trip.token);
    trip.tokenGen += 1;
    const token = issueToken(trip);
    record(actor, 'reissue_token', tripId, { reason: reason(r) });
    return { tripId, token };
  }

  /* ------------- events ------------- */
  const flag = (trip, code, eventSeq, detail) => {
    if (!trip.flags.some((f) => f.code === code && f.eventSeq === eventSeq)) trip.flags.push({ code, eventSeq, detail, severity: 'review', status: 'open' });
  };

  function reject(actor, code, message, target) {
    record(actor, 'submit_event', target || null, { code }, 'rejected');
    throw new DebrisTraceError(message, code);
  }

  function checkPayload(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return 'malformed';
    const common = ['tripId', 'type', 'at', 'nonce'];
    const extra = { pickup: ['declaredKg', 'category', 'vehicleRef'], weighbridge: ['facilityId', 'grossKg', 'tareKg', 'ticketNo'], disposal: ['facilityId', 'acceptedKg'] }[p.type];
    if (!extra) return 'bad_type';
    const allowed = new Set([...common, ...extra]);
    for (const k of Object.keys(p)) if (!allowed.has(k)) return 'unknown_field';
    for (const k of allowed) if (p[k] === undefined) return 'missing_field';
    if (typeof p.tripId !== 'string' || !ID_RE.test(p.tripId)) return 'bad_trip';
    if (parseTime(p.at) === null) return 'bad_time';
    if (typeof p.nonce !== 'string' || !NONCE_RE.test(p.nonce)) return 'bad_nonce';
    const posInt = (v, max) => Number.isInteger(v) && v > 0 && v <= max;
    if (p.type === 'pickup') {
      if (!posInt(p.declaredKg, cfg.maxTripKg)) return 'bad_weight';
      if (!CATEGORIES.includes(p.category)) return 'bad_category';
      if (typeof p.vehicleRef !== 'string' || !ID_RE.test(p.vehicleRef)) return 'bad_vehicle';
    } else if (p.type === 'weighbridge') {
      if (typeof p.facilityId !== 'string' || !ID_RE.test(p.facilityId)) return 'bad_facility';
      if (!Number.isInteger(p.grossKg) || !Number.isInteger(p.tareKg) || p.tareKg < 0 || p.grossKg <= p.tareKg || p.grossKg > 200000) return 'bad_weight';
      if (p.grossKg - p.tareKg > cfg.maxTripKg) return 'bad_weight';
      if (typeof p.ticketNo !== 'string' || !TICKET_RE.test(p.ticketNo)) return 'bad_ticket';
    } else {
      if (typeof p.facilityId !== 'string' || !ID_RE.test(p.facilityId)) return 'bad_facility';
      if (!posInt(p.acceptedKg, cfg.maxTripKg)) return 'bad_weight';
    }
    return null;
  }

  function submitEvent(actor, signed) {
    need(actor, 'submit_event');
    if (!signed || typeof signed !== 'object' || typeof signed.keyId !== 'string' || typeof signed.signature !== 'string') reject(actor, 'malformed', 'event must be { payload, keyId, signature }');
    const bad = checkPayload(signed.payload);
    if (bad) reject(actor, bad, `invalid event: ${bad}`);
    const p = signed.payload;
    const key = keys.get(signed.keyId);
    if (!key) reject(actor, 'unknown_key', 'unknown key', p.tripId);
    const expected = hmacSha256Hex(key.secret, canonicalStringify({ keyId: signed.keyId, payload: p }));
    if (!safeEqual(expected, signed.signature)) reject(actor, 'bad_signature', 'signature does not verify', p.tripId);
    const trip = trips.get(p.tripId);
    if (!trip) reject(actor, 'unknown_trip', 'unknown trip', p.tripId);
    const job = jobs.get(trip.jobId);
    const at = parseTime(p.at);
    const t = nowMs();
    if (at > t + cfg.clockSkewMinutes * 60000) reject(actor, 'future_time', 'event time is in the future', trip.id);
    if (at < job.fromMs || at > job.untilMs) reject(actor, 'outside_job_window', 'event is outside the job validity window', trip.id);
    if (at < key.fromMs || at > key.untilMs) reject(actor, 'key_not_valid', 'key was not valid at the event time', trip.id);
    // Role and party binding.
    const wantParty = { pickup: 'transporter', weighbridge: 'weighbridge', disposal: 'facility' }[p.type];
    const wantId = p.type === 'pickup' ? job.transporterId : p.facilityId;
    if (key.partyType !== wantParty || key.partyId !== wantId) reject(actor, 'wrong_key_role', 'this key cannot sign this event', trip.id);
    if (key.revokedFromMs !== null && at >= key.revokedFromMs) reject(actor, 'key_revoked', 'key was revoked at the event time', trip.id);
    // Replay and idempotency.
    const nonceKey = `${signed.keyId}:${p.nonce}`;
    const existing = trip.events.find((e) => e.payload.type === p.type);
    if (existing) {
      if (existing.nonceKey === nonceKey && canonicalStringify(existing.payload) === canonicalStringify(p)) return { tripId: trip.id, seq: existing.seq, duplicate: true, flags: trip.flags.map((f) => f.code) };
      reject(actor, 'duplicate_event', `trip already has a ${p.type} event`, trip.id);
    }
    if (usedNonces.has(nonceKey)) reject(actor, 'nonce_reused', 'nonce was already used', trip.id);
    // Order.
    const order = { pickup: 'created', weighbridge: 'picked_up', disposal: 'weighed' };
    if (trip.stage !== order[p.type]) reject(actor, 'out_of_order', `a ${p.type} event cannot follow stage ${trip.stage}`, trip.id);
    if (at < trip.lastAtMs - cfg.clockSkewMinutes * 60000 && p.type !== 'pickup') reject(actor, 'time_before_previous', 'event is dated before the previous event', trip.id);

    const seq = trip.events.length + 1;
    const flagsBefore = trip.flags.length;
    const f = facilities.get(p.facilityId);
    if (p.type === 'pickup') {
      const cat = job.categories.find((c) => c.category === p.category);
      if (!cat) reject(actor, 'category_not_in_job', 'category is not part of this job', trip.id);
      if (p.vehicleRef !== trip.vehicleRef) flag(trip, 'vehicle_mismatch', seq, 'pickup names a different vehicle from the trip');
      trip.declaredKg = p.declaredKg;
      trip.category = p.category;
      const total = job.trips.reduce((s, id) => s + (trips.get(id).declaredKg || 0), 0);
      const authorised = job.categories.reduce((s, c) => s + c.estimatedKg, 0);
      if (total > authorised * (1 + cfg.overQuantityTolerance)) flag(trip, 'over_quantity', seq, `declared total ${total} kg exceeds the authorised ${authorised} kg`);
    } else if (p.type === 'weighbridge') {
      if (tickets.has(`${p.facilityId}:${p.ticketNo}`)) reject(actor, 'duplicate_ticket', 'weighbridge ticket number was already used at this facility', trip.id);
      const net = p.grossKg - p.tareKg;
      trip.netKg = net;
      trip.facilityId = p.facilityId;
      if (!job.facilityIds.includes(p.facilityId)) flag(trip, 'unauthorized_facility', seq, 'facility is not on the approved list for this job');
      if (!f) flag(trip, 'unknown_facility', seq, 'facility is not in the registry');
      else {
        if (f.status !== 'active') flag(trip, 'facility_suspended', seq, 'facility was suspended');
        if (!f.acceptedCategories.includes(trip.category)) flag(trip, 'category_not_accepted', seq, 'facility does not accept this category');
        const day = dayKey(at);
        const dayKg = [...trips.values()].filter((x) => x.facilityId === p.facilityId && x.netKg && x.id !== trip.id && x.events.some((e) => e.payload.type === 'weighbridge' && dayKey(parseTime(e.payload.at)) === day)).reduce((s, x) => s + x.netKg, 0);
        if (dayKg + net > f.dailyCapacityKg) flag(trip, 'facility_over_capacity', seq, 'daily capacity exceeded');
      }
      if (Math.abs(net - trip.declaredKg) / trip.declaredKg > cfg.weightTolerance) flag(trip, 'weight_mismatch', seq, `net ${net} kg against declared ${trip.declaredKg} kg`);
      const pickupAt = parseTime(trip.events[0].payload.at);
      if (at - pickupAt > cfg.maxTransitHours * HOUR_MS) flag(trip, 'delayed_transit', seq, `${round((at - pickupAt) / HOUR_MS, 1)} hours from pickup`);
      tickets.add(`${p.facilityId}:${p.ticketNo}`);
    } else {
      if (p.facilityId !== trip.facilityId) reject(actor, 'facility_mismatch', 'disposal facility differs from the weighbridge facility', trip.id);
      if (Math.abs(p.acceptedKg - trip.netKg) / trip.netKg > cfg.disposalTolerance) flag(trip, 'disposal_mismatch', seq, `accepted ${p.acceptedKg} kg against weighed ${trip.netKg} kg`);
      const wAt = parseTime(trip.events[1].payload.at);
      if (at - wAt > cfg.maxDisposalHours * HOUR_MS) flag(trip, 'delayed_disposal', seq, 'disposal confirmation came late');
    }
    if (key.revokedFromMs !== null) flag(trip, 'key_later_revoked', seq, 'signing key was revoked after this event');
    const prevHash = trip.events.length ? trip.events[trip.events.length - 1].hash : GENESIS_HASH;
    const body = { seq, type: p.type, keyId: signed.keyId, payload: p, recordedAt: iso(t), prevHash };
    const entry = { ...body, nonceKey, hash: sha256Hex(canonicalStringify(body)) };
    trip.events.push(entry);
    usedNonces.add(nonceKey);
    trip.stage = { pickup: 'picked_up', weighbridge: 'weighed', disposal: 'disposed' }[p.type];
    trip.lastAtMs = at;
    record(actor, 'submit_event', trip.id, { type: p.type, newFlags: trip.flags.length - flagsBefore });
    return { tripId: trip.id, seq, duplicate: false, stage: trip.stage, flags: trip.flags.map((x) => x.code) };
  }

  /** Flags trips with missing steps. Idempotent. */
  function sweep(actor, { asOf } = {}) {
    need(actor, 'sweep');
    const t = asOf === undefined ? nowMs() : parseTime(asOf);
    if (t === null) throw new DebrisTraceError('asOf must be an ISO time');
    let added = 0;
    for (const trip of trips.values()) {
      const before = trip.flags.length;
      if (trip.stage === 'picked_up' && t - trip.lastAtMs > cfg.maxTransitHours * HOUR_MS) flag(trip, 'missing_weighbridge', 0, 'no weighbridge receipt within the transit limit');
      if (trip.stage === 'weighed' && t - trip.lastAtMs > cfg.maxDisposalHours * HOUR_MS) flag(trip, 'missing_disposal', 0, 'no disposal confirmation within the limit');
      added += trip.flags.length - before;
    }
    record(actor, 'sweep', null, { added });
    return { added };
  }

  function reviewTrip(actor, tripId, { decision, reason: r }) {
    need(actor, 'review_trip', tripId);
    const trip = trips.get(tripId);
    if (!trip) throw new DebrisTraceError('unknown trip', 'not_found');
    if (!['clear', 'escalate'].includes(decision)) throw new DebrisTraceError('decision must be clear or escalate');
    const why = reason(r);
    if (!trip.flags.some((f) => f.status === 'open')) throw new DebrisTraceError('trip has no open flags', 'bad_state');
    for (const f of trip.flags) if (f.status === 'open') f.status = decision === 'clear' ? 'cleared' : 'escalated';
    trip.review = { decision, by: actor.id, at: iso(nowMs()), reason: why };
    record(actor, 'review_trip', tripId, { decision });
    return { tripId, decision };
  }

  /* ------------- views ------------- */
  const tripStatus = (trip) => (trip.flags.some((f) => f.status !== 'cleared') ? 'under_review' : trip.stage === 'disposed' ? 'recorded_complete' : 'in_progress');

  function tripView(actor, tripId) {
    const trip = trips.get(tripId);
    if (!trip) throw new DebrisTraceError('unknown trip', 'not_found');
    const job = jobs.get(trip.jobId);
    const full = hasPerm(actor && actor.role, 'view_all');
    const ward = actor && actor.role === 'ward_officer' && Array.isArray(actor.wards) && actor.wards.includes(job.ward);
    const owner = actor && ((actor.role === 'transporter' && (actor.partyId || actor.id) === job.transporterId) || (actor.role === 'facility' && (actor.partyId || actor.id) === trip.facilityId));
    if (!actor || !ROLES.includes(actor.role) || !(full || ward || owner)) deny(actor, 'view_trip', tripId, 'not permitted to view this trip');
    record(actor, 'view_trip', tripId);
    return {
      id: trip.id, jobId: trip.jobId, ward: job.ward, stage: trip.stage, status: tripStatus(trip), category: trip.category,
      declaredKg: trip.declaredKg, netKg: trip.netKg, facilityId: trip.facilityId,
      vehicleRef: full || owner ? trip.vehicleRef : undefined,
      flags: trip.flags.map((f) => ({ code: f.code, detail: f.detail, status: f.status, eventSeq: f.eventSeq })),
      events: trip.events.map((e) => ({ seq: e.seq, type: e.type, at: e.payload.at, recordedAt: e.recordedAt, hash: e.hash })),
      review: trip.review,
      advisory: true,
    };
  }

  function verifyTrip(actor, tripId) {
    need(actor, 'read_audit', tripId);
    const trip = trips.get(tripId);
    if (!trip) throw new DebrisTraceError('unknown trip', 'not_found');
    let prev = GENESIS_HASH;
    for (let i = 0; i < trip.events.length; i += 1) {
      const e = trip.events[i];
      const body = { seq: e.seq, type: e.type, keyId: e.keyId, payload: e.payload, recordedAt: e.recordedAt, prevHash: e.prevHash };
      if (body.prevHash !== prev || body.seq !== i + 1 || sha256Hex(canonicalStringify(body)) !== e.hash) return { valid: false, brokenAt: i + 1 };
      prev = e.hash;
    }
    return { valid: true, brokenAt: null };
  }

  function jobSummary(actor, jobId) {
    const job = jobs.get(jobId);
    if (!job) throw new DebrisTraceError('unknown job', 'not_found');
    const own = actor && actor.role === 'generator' && actor.id === job.requestedBy;
    if (!actor || !(own || hasPerm(actor.role, 'view_all'))) deny(actor, 'view_job', jobId, 'not permitted to view this job');
    const ts = job.trips.map((id) => trips.get(id));
    record(actor, 'view_job', jobId);
    return {
      id: job.id, status: job.status, ward: job.ward, categories: job.categories.map((c) => ({ category: c.category, estimatedTonnes: c.estimatedKg / 1000 })),
      approvedFacilities: job.facilityIds.map((id) => ({ id, type: facilities.get(id).type })),
      trips: ts.length,
      byStage: ts.reduce((m, x) => ({ ...m, [x.stage]: (m[x.stage] || 0) + 1 }), {}),
      deliveredTonnes: round(ts.reduce((s, x) => s + (x.stage === 'disposed' ? x.netKg : 0), 0) / 1000, 3),
      underReview: ts.filter((x) => tripStatus(x) === 'under_review').length,
      advisory: true,
    };
  }

  function scan(token, { callerKey } = {}) {
    const neutral = { recognized: false, message: 'This code is not recognised or is no longer valid.' };
    if (typeof callerKey === 'string' && callerKey.length > 0 && callerKey.length <= 128) {
      const h = sha256Hex(`${tokenSalt}|caller|${callerKey}`).slice(0, 16);
      const t = nowMs();
      const list = (scans.get(h) || []).filter((x) => t - x < 60000);
      if (list.length >= cfg.maxScansPerMinute) {
        scans.set(h, list);
        return { recognized: false, limited: true, message: 'Too many scans. Please wait a minute and try again.' };
      }
      list.push(t);
      scans.delete(h);
      scans.set(h, list);
      while (scans.size > cfg.maxScanCallers) scans.delete(scans.keys().next().value);
    }
    if (typeof token !== 'string' || token.length > 100) return neutral;
    const parts = token.split('.');
    if (parts.length !== 4 || parts[0] !== TOKEN_PREFIX) return neutral;
    const expected = tokenFor(parts[1], parts[2]);
    if (!safeEqual(expected, token) || !tokens.has(token)) return neutral;
    const trip = trips.get(tokens.get(token));
    const job = jobs.get(trip.jobId);
    return {
      recognized: true,
      stage: trip.stage,
      status: tripStatus(trip),
      categories: job.categories.map((c) => c.category),
      approvedFacilities: job.facilityIds.map((id) => ({ id, type: facilities.get(id).type })),
      lastUpdate: iso(trip.lastAtMs),
      note: 'Recorded movements only. A flag is a prompt for review, not a finding.',
    };
  }

  function wardSummary(actor, ward, { publicView = false } = {}) {
    if (!publicView) {
      need(actor, 'view_ward', ward);
      if (actor.role === 'ward_officer' && !(Array.isArray(actor.wards) && actor.wards.includes(ward))) deny(actor, 'view_ward', ward, 'not your ward');
    }
    const byCategory = new Map();
    for (const trip of trips.values()) {
      const job = jobs.get(trip.jobId);
      if (job.ward !== ward || trip.stage !== 'disposed') continue;
      const e = byCategory.get(trip.category) || { trips: 0, kg: 0, flagged: 0 };
      e.trips += 1;
      e.kg += trip.netKg;
      if (trip.flags.length) e.flagged += 1;
      byCategory.set(trip.category, e);
    }
    const rows = [...byCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([category, e]) => {
      const hide = publicView && e.trips < cfg.suppressBelow;
      return { category, trips: hide ? null : e.trips, tonnes: hide ? null : round(e.kg / 1000, 3), flaggedTrips: hide ? null : e.flagged, display: hide ? `fewer than ${cfg.suppressBelow} trips` : 'shown' };
    });
    return { ward, rows, personalDataIncluded: false };
  }

  const csvCell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  function exportReport(actor, { ward, format = 'json' } = {}) {
    need(actor, 'export', ward || null);
    if (!['json', 'csv'].includes(format)) throw new DebrisTraceError('format must be json or csv');
    const rows = [...trips.values()]
      .filter((x) => !ward || jobs.get(x.jobId).ward === ward)
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((x) => ({ tripId: x.id, jobId: x.jobId, ward: jobs.get(x.jobId).ward, stage: x.stage, status: tripStatus(x), category: x.category || '', declaredKg: x.declaredKg ?? '', netKg: x.netKg ?? '', facilityId: x.facilityId || '', flags: x.flags.map((f) => f.code).join(';') }));
    record(actor, 'export', ward || null, { format, rows: rows.length });
    if (format === 'json') return { format, body: canonicalStringify({ schemaVersion: SCHEMA_VERSION, ruleVersion: RULE_VERSION, advisory: true, rows }) };
    const cols = ['tripId', 'jobId', 'ward', 'stage', 'status', 'category', 'declaredKg', 'netKg', 'facilityId', 'flags'];
    return { format, body: [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') };
  }

  /** Ratio data for the anomaly detector, from completed trips. */
  function weightRatios(actor) {
    need(actor, 'view_all');
    return [...trips.values()].filter((x) => x.netKg && x.declaredKg).map((x) => ({ id: x.id, category: x.category, ratio: x.netKg / x.declaredKg }));
  }

  function exportAudit(actor) {
    need(actor, 'read_audit');
    return audit.map((e) => ({ ...e }));
  }

  return {
    config: cfg,
    registerFacility,
    setFacilityStatus,
    registerKey,
    revokeKey,
    registerVehicle,
    requestJob,
    approveJob,
    createTrip,
    reissueToken,
    submitEvent,
    sweep,
    reviewTrip,
    tripView,
    verifyTrip,
    jobSummary,
    scan,
    wardSummary,
    exportReport,
    weightRatios,
    exportAudit,
  };
}

export function verifyAuditChain(entries) {
  let prev = GENESIS_HASH;
  for (let i = 0; i < entries.length; i += 1) {
    const { hash, ...body } = entries[i];
    if (body.prevHash !== prev || body.seq !== i + 1 || sha256Hex(canonicalStringify(body)) !== hash) return { valid: false, brokenAt: i + 1 };
    prev = hash;
  }
  return { valid: true, brokenAt: null };
}
