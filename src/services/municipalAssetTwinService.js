/**
 * Municipal asset digital twin: geospatial asset records with condition and repair
 * history (#2772).
 *
 * A pure, deterministic, dependency-free core (it only reuses sha256Hex and
 * canonicalStringify from privacyIntegrityService). No storage, network or UI.
 * Nothing imports it yet.
 *
 *  - An asset record holds a type, ward, owning department, a point or line geometry,
 *    an install date and a status. Every change to those fields is a versioned,
 *    reasoned entry in the asset's history; nothing is overwritten.
 *  - Inspections (condition grade 1 to 5), repairs (work type, cost, contractor
 *    reference), corrections and ownership transfers are appended to a per-asset hash
 *    chain. Photos are stored as redacted-content hashes only, never as files or URLs.
 *  - Ownership is enforced: only the owning department edits an asset or records a
 *    repair; field inspectors may add inspections in their wards (flagged when they come
 *    from another department); a transfer needs the owner to request it and the
 *    receiving department to accept it (an admin can force it with a reason).
 *  - A rule-based condition index is computed from the latest inspection, age against
 *    service life and recent repairs. It comes with a confidence value, the evidence
 *    behind it and a freshness label. An optional linear-trend forecast is compared
 *    with a persistence baseline by a seeded holdout evaluation.
 *  - Output is advisory. Nothing here approves spending, closes a road or raises a
 *    penalty. Costs and contractor references are visible only to roles that need them.
 *
 * Fixtures used by the tests are synthetic.
 */

import { canonicalStringify, sha256Hex } from './privacyIntegrityService.js';

export const SCHEMA_VERSION = 1;
export const RULE_VERSION = 'twin-rules-1';
export const GENESIS_HASH = '0'.repeat(64);
export const ASSET_TYPES = Object.freeze([
  'road_segment', 'drain', 'culvert', 'streetlight', 'bus_stop', 'bench', 'water_main', 'footpath', 'public_toilet',
]);
export const WORK_TYPES = Object.freeze(['patching', 'resurfacing', 'cleaning', 'replacement', 'electrical', 'structural', 'minor']);
export const ROLES = Object.freeze(['public', 'field_inspector', 'ward_officer', 'dept_editor', 'auditor', 'admin']);
export const BANDS = Object.freeze(['critical', 'poor', 'fair', 'good']);

const DAY_MS = 86400000;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const WARD_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const SOURCE_KINDS = ['field_inspection', 'work_order', 'import', 'desk_entry'];
const ASSET_FIELDS = new Set(['id', 'type', 'ward', 'ownerDeptId', 'geometry', 'geometryAccuracyM', 'installedOn', 'status']);
const MUTABLE_FIELDS = ['type', 'ward', 'geometry', 'geometryAccuracyM', 'installedOn', 'status'];

export const DEFAULT_CONFIG = Object.freeze({
  serviceLifeYears: Object.freeze({
    road_segment: 15, drain: 30, culvert: 50, streetlight: 12, bus_stop: 20, bench: 10, water_main: 40, footpath: 15, public_toilet: 25,
  }),
  inspectionIntervalDays: Object.freeze({
    road_segment: 180, drain: 365, culvert: 365, streetlight: 180, bus_stop: 365, bench: 365, water_main: 365, footpath: 365, public_toilet: 180,
  }),
  inspectionWeight: 0.7,
  repairWindowDays: 365,
  repairPenaltyEach: 5,
  repairPenaltyMax: 15,
  freshDays: 1,
  maxAssets: 50000,
  maxEventsPerAsset: 2000,
  maxGeometryPoints: 200,
  maxCostMinor: 100000000000,
});

export class AssetTwinError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'AssetTwinError';
    this.code = code;
  }
}

export function validateConfig(overrides = {}) {
  if (!overrides || typeof overrides !== 'object') throw new AssetTwinError('config must be an object', 'invalid_config');
  const cfg = {
    ...DEFAULT_CONFIG,
    ...overrides,
    serviceLifeYears: { ...DEFAULT_CONFIG.serviceLifeYears, ...(overrides.serviceLifeYears || {}) },
    inspectionIntervalDays: { ...DEFAULT_CONFIG.inspectionIntervalDays, ...(overrides.inspectionIntervalDays || {}) },
  };
  for (const t of ASSET_TYPES) {
    if (!(cfg.serviceLifeYears[t] > 0 && cfg.serviceLifeYears[t] <= 200)) throw new AssetTwinError(`serviceLifeYears.${t} is invalid`, 'invalid_config');
    if (!Number.isInteger(cfg.inspectionIntervalDays[t]) || cfg.inspectionIntervalDays[t] < 1 || cfg.inspectionIntervalDays[t] > 3650) {
      throw new AssetTwinError(`inspectionIntervalDays.${t} is invalid`, 'invalid_config');
    }
  }
  if (!(cfg.inspectionWeight > 0 && cfg.inspectionWeight <= 1)) throw new AssetTwinError('inspectionWeight must be in (0, 1]', 'invalid_config');
  for (const k of ['repairWindowDays', 'freshDays', 'maxAssets', 'maxEventsPerAsset', 'maxGeometryPoints']) {
    if (!Number.isInteger(cfg[k]) || cfg[k] < 1) throw new AssetTwinError(`${k} must be a positive integer`, 'invalid_config');
  }
  for (const k of ['repairPenaltyEach', 'repairPenaltyMax']) {
    if (typeof cfg[k] !== 'number' || cfg[k] < 0 || cfg[k] > 50) throw new AssetTwinError(`${k} must be between 0 and 50`, 'invalid_config');
  }
  return cfg;
}

/* ---------------------------------------------------------------- helpers */

const iso = (ms) => new Date(ms).toISOString();
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

function parseDay(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return null;
  const ms = Date.parse(`${s}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== s) return null;
  return ms;
}

function haversineM(a, b) {
  const R = 6371008.8;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeGeometry(g, maxPoints = 200) {
  if (!g || typeof g !== 'object' || Array.isArray(g)) return null;
  const okPos = (p) =>
    Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number' &&
    Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[0] >= -180 && p[0] <= 180 && p[1] >= -90 && p[1] <= 90;
  const r6 = (p) => [round(p[0], 6), round(p[1], 6)];
  if (g.type === 'Point') return okPos(g.coordinates) ? { type: 'Point', coordinates: r6(g.coordinates) } : null;
  if (g.type === 'LineString') {
    const c = g.coordinates;
    if (!Array.isArray(c) || c.length < 2 || c.length > maxPoints || !c.every(okPos)) return null;
    return { type: 'LineString', coordinates: c.map(r6) };
  }
  return null;
}

export function geometryCentre(g) {
  if (g.type === 'Point') return { lng: g.coordinates[0], lat: g.coordinates[1] };
  const n = g.coordinates.length;
  return {
    lng: round(g.coordinates.reduce((s, p) => s + p[0], 0) / n, 6),
    lat: round(g.coordinates.reduce((s, p) => s + p[1], 0) / n, 6),
  };
}

const T_TABLE = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228 };

/**
 * Least-squares linear trend of inspection grade against day. Needs 3 points with at
 * least two distinct days. Returns the prediction at atDay with a t-based prediction
 * interval, or { fallback: 'persistence' } when the data cannot support a trend.
 */
export function forecastGrade(points, atDay) {
  const pts = (points || []).filter((p) => Number.isFinite(p.day) && Number.isFinite(p.grade)).sort((a, b) => a.day - b.day);
  const last = pts.length ? pts[pts.length - 1].grade : null;
  const distinct = new Set(pts.map((p) => p.day)).size;
  if (pts.length < 3 || distinct < 2) {
    return { method: 'persistence', grade: last, interval: null, n: pts.length, reason: 'fewer than 3 inspections on 2 distinct days' };
  }
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.day, 0) / n;
  const my = pts.reduce((s, p) => s + p.grade, 0) / n;
  const sxx = pts.reduce((s, p) => s + (p.day - mx) ** 2, 0);
  const sxy = pts.reduce((s, p) => s + (p.day - mx) * (p.grade - my), 0);
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const sse = pts.reduce((s, p) => s + (p.grade - (intercept + slope * p.day)) ** 2, 0);
  const df = n - 2;
  const se = Math.sqrt(sse / df);
  const t = T_TABLE[df] || 2.0;
  const raw = intercept + slope * atDay;
  const half = t * se * Math.sqrt(1 + 1 / n + (atDay - mx) ** 2 / sxx);
  return {
    method: 'linear_trend',
    grade: round(clamp(raw, 1, 5), 3),
    interval: { low: round(clamp(raw - half, 1, 5), 3), high: round(clamp(raw + half, 1, 5), 3) },
    slopePerYear: round(slope * 365, 4),
    n,
    note: 'Advisory. Interval assumes roughly linear wear and independent inspections.',
  };
}

/**
 * Holdout evaluation: for each history with at least 4 inspections, fit on all but the
 * last inspection and predict it. Compares the trend with the persistence baseline.
 * histories: [{ inspections: [{ day, grade }] }]
 */
export function evaluateForecast(histories, { bootstrap = 400, seed = 11 } = {}) {
  if (!Array.isArray(histories)) throw new AssetTwinError('histories must be an array');
  const rows = [];
  for (const h of histories) {
    const pts = [...(h.inspections || [])].sort((a, b) => a.day - b.day);
    if (pts.length < 4) continue;
    const train = pts.slice(0, -1);
    const target = pts[pts.length - 1];
    const f = forecastGrade(train, target.day);
    const base = train[train.length - 1].grade;
    rows.push({
      trendErr: Math.abs((f.grade ?? base) - target.grade),
      baseErr: Math.abs(base - target.grade),
      covered: f.interval ? target.grade >= f.interval.low && target.grade <= f.interval.high : null,
    });
  }
  if (!rows.length) throw new AssetTwinError('no history has 4 or more inspections', 'insufficient_data');
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const diffs = rows.map((r) => r.trendErr - r.baseErr);
  const rnd = mulberry32(seed);
  const boots = [];
  for (let b = 0; b < bootstrap; b += 1) {
    let s = 0;
    for (let i = 0; i < diffs.length; i += 1) s += diffs[Math.floor(rnd() * diffs.length)];
    boots.push(s / diffs.length);
  }
  boots.sort((a, b) => a - b);
  const withInt = rows.filter((r) => r.covered !== null);
  return {
    assetsEvaluated: rows.length,
    trendMae: round(mean(rows.map((r) => r.trendErr)), 4),
    baselineMae: round(mean(rows.map((r) => r.baseErr)), 4),
    meanErrorDifference: round(mean(diffs), 4),
    differenceInterval95: { low: round(boots[Math.floor(0.025 * (boots.length - 1))], 4), high: round(boots[Math.ceil(0.975 * (boots.length - 1))], 4) },
    intervalCoverage: withInt.length ? round(withInt.filter((r) => r.covered).length / withInt.length, 4) : null,
    note: 'Negative difference means the trend beats the persistence baseline. Synthetic or small samples only prove the harness works.',
  };
}

/* ----------------------------------------------------------------- the twin */

const PERMS = Object.freeze({
  public: ['view_public'],
  field_inspector: ['view_public', 'view_staff', 'add_inspection'],
  ward_officer: ['view_public', 'view_staff', 'export_staff'],
  dept_editor: ['view_public', 'view_staff', 'view_cost', 'export_staff', 'add_inspection', 'edit_asset', 'add_repair', 'correct_event', 'transfer', 'register'],
  auditor: ['view_public', 'view_staff', 'view_cost', 'export_staff', 'read_audit'],
  admin: ['view_public', 'view_staff', 'view_cost', 'export_staff', 'add_inspection', 'edit_asset', 'add_repair', 'correct_event', 'transfer', 'register', 'read_audit', 'force_transfer', 'load_snapshot'],
});
const hasPerm = (role, p) => Object.prototype.hasOwnProperty.call(PERMS, role) && PERMS[role].includes(p);

export function createAssetTwin({ config = {}, now = () => Date.now() } = {}) {
  const cfg = validateConfig(config);
  const assets = new Map(); // id -> { current, history: [] , transfer: null }
  const audit = [];

  const nowMs = () => {
    const v = now();
    if (!Number.isFinite(v)) throw new AssetTwinError('clock returned an invalid time', 'invalid_clock');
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

  function deny(actor, action, target, message) {
    record(actor, action, target, {}, 'denied');
    throw new AssetTwinError(message, 'forbidden');
  }

  function need(actor, perm, target = null) {
    if (!actor || !ROLES.includes(actor.role) || !hasPerm(actor.role, perm)) deny(actor, perm, target, `role cannot perform ${perm}`);
  }

  const isOwner = (actor, asset) => actor.role === 'admin' || (actor.role === 'dept_editor' && actor.deptId === asset.ownerDeptId);
  const inWards = (actor, ward) => Array.isArray(actor.wards) && actor.wards.includes(ward);

  function canViewStaff(actor, asset) {
    if (['admin', 'auditor'].includes(actor.role)) return true;
    if (actor.role === 'dept_editor') return actor.deptId === asset.ownerDeptId || inWards(actor, asset.ward);
    return inWards(actor, asset.ward);
  }

  function entry(rec, kind, payload, actor, source) {
    if (rec.history.length >= cfg.maxEventsPerAsset) throw new AssetTwinError('history capacity reached', 'capacity');
    const prev = rec.history.length ? rec.history[rec.history.length - 1].hash : GENESIS_HASH;
    const body = {
      seq: rec.history.length + 1,
      kind,
      recordedAt: iso(nowMs()),
      actorId: actor.id,
      source: source || { kind: 'desk_entry' },
      payload,
      prevHash: prev,
    };
    const e = { ...body, hash: sha256Hex(canonicalStringify(body)) };
    rec.history.push(e);
    return e;
  }

  function checkSource(source) {
    if (source === undefined) return { kind: 'desk_entry' };
    if (!source || typeof source !== 'object' || !SOURCE_KINDS.includes(source.kind)) throw new AssetTwinError('source.kind is invalid');
    if (source.ref !== undefined && (typeof source.ref !== 'string' || !ID_RE.test(source.ref))) throw new AssetTwinError('source.ref is invalid');
    return { kind: source.kind, ...(source.ref ? { ref: source.ref } : {}) };
  }

  function checkPhotos(photos) {
    if (photos === undefined) return [];
    if (!Array.isArray(photos) || photos.length > 6) throw new AssetTwinError('photos must be an array of at most 6');
    return photos.map((p) => {
      if (!p || typeof p !== 'object' || typeof p.sha256 !== 'string' || !SHA_RE.test(p.sha256)) throw new AssetTwinError('photo needs a sha256 hash');
      if (p.redacted !== true) throw new AssetTwinError('photo must be marked redacted', 'photo_not_redacted');
      for (const k of Object.keys(p)) if (!['sha256', 'redacted', 'capturedOn'].includes(k)) throw new AssetTwinError('photo has an unknown field');
      if (p.capturedOn !== undefined && parseDay(p.capturedOn) === null) throw new AssetTwinError('photo capturedOn is invalid');
      return { sha256: p.sha256, redacted: true, ...(p.capturedOn ? { capturedOn: p.capturedOn } : {}) };
    });
  }

  function checkEventDate(date, rec) {
    const ms = parseDay(date);
    if (ms === null) throw new AssetTwinError('date must be YYYY-MM-DD');
    if (ms > nowMs() + DAY_MS) throw new AssetTwinError('date is in the future');
    const inst = rec.current.installedOn ? parseDay(rec.current.installedOn) : null;
    if (inst !== null && ms < inst) throw new AssetTwinError('date is before the install date');
    return ms;
  }

  function findByClientRef(rec, clientRef) {
    return rec.history.find((h) => h.payload && h.payload.clientRef === clientRef);
  }

  function getRec(id) {
    const rec = assets.get(id);
    if (!rec) throw new AssetTwinError('unknown asset', 'not_found');
    return rec;
  }

  /* ------------- registration and change history ------------- */
  function validateAsset(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AssetTwinError('asset must be an object');
    for (const k of Object.keys(raw)) if (!ASSET_FIELDS.has(k)) throw new AssetTwinError(`field ${k} is not allowed`, 'unknown_field');
    if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) throw new AssetTwinError('bad id');
    if (!ASSET_TYPES.includes(raw.type)) throw new AssetTwinError('bad type');
    if (typeof raw.ward !== 'string' || !WARD_RE.test(raw.ward)) throw new AssetTwinError('bad ward');
    if (typeof raw.ownerDeptId !== 'string' || !ID_RE.test(raw.ownerDeptId)) throw new AssetTwinError('bad ownerDeptId');
    const geometry = normalizeGeometry(raw.geometry, cfg.maxGeometryPoints);
    if (!geometry) throw new AssetTwinError('bad geometry');
    let accuracy = null;
    if (raw.geometryAccuracyM !== undefined && raw.geometryAccuracyM !== null) {
      if (typeof raw.geometryAccuracyM !== 'number' || !(raw.geometryAccuracyM >= 0 && raw.geometryAccuracyM <= 1000)) throw new AssetTwinError('bad geometryAccuracyM');
      accuracy = round(raw.geometryAccuracyM, 1);
    }
    let installedOn = null;
    if (raw.installedOn !== undefined && raw.installedOn !== null) {
      const ms = parseDay(raw.installedOn);
      if (ms === null || ms > nowMs()) throw new AssetTwinError('bad installedOn');
      installedOn = raw.installedOn;
    }
    const status = raw.status === undefined ? 'active' : raw.status;
    if (!['active', 'decommissioned'].includes(status)) throw new AssetTwinError('bad status');
    return { id: raw.id, type: raw.type, ward: raw.ward, ownerDeptId: raw.ownerDeptId, geometry, geometryAccuracyM: accuracy, installedOn, status };
  }

  function registerAsset(actor, raw, { source } = {}) {
    need(actor, 'register', raw && raw.id);
    const a = validateAsset(raw);
    if (actor.role !== 'admin' && actor.deptId !== a.ownerDeptId) deny(actor, 'register', a.id, 'a department can only register its own assets');
    if (assets.has(a.id)) throw new AssetTwinError('asset already exists', 'duplicate');
    if (assets.size >= cfg.maxAssets) throw new AssetTwinError('asset capacity reached', 'capacity');
    const rec = { current: a, history: [], transfer: null };
    entry(rec, 'registered', { asset: a, version: 1 }, actor, checkSource(source));
    assets.set(a.id, rec);
    record(actor, 'register', a.id, { type: a.type, ward: a.ward });
    return { id: a.id, version: 1 };
  }

  function importBatch(actor, rows, { source } = {}) {
    need(actor, 'register');
    if (!Array.isArray(rows)) throw new AssetTwinError('rows must be an array');
    const src = checkSource(source || { kind: 'import' });
    const result = { registered: 0, rejected: [] };
    rows.forEach((row, index) => {
      try {
        registerAsset(actor, row, { source: src });
        result.registered += 1;
      } catch (e) {
        result.rejected.push({ index, reason: e.code || 'error' });
      }
    });
    return result;
  }

  const versionOf = (rec) => rec.history.filter((h) => h.kind === 'registered' || h.kind === 'attribute_change' || h.kind === 'transfer_accepted' || h.kind === 'transfer_forced').length;

  function updateAsset(actor, id, patch, { reason, source } = {}) {
    need(actor, 'edit_asset', id);
    const rec = getRec(id);
    if (!isOwner(actor, rec.current)) deny(actor, 'edit_asset', id, 'only the owning department can edit this asset');
    if (typeof reason !== 'string' || reason.trim().length < 5 || reason.length > 300) throw new AssetTwinError('a reason of 5 to 300 characters is required');
    if (!patch || typeof patch !== 'object') throw new AssetTwinError('patch must be an object');
    const next = { ...rec.current };
    const changed = {};
    for (const k of Object.keys(patch)) {
      if (k === 'ownerDeptId') throw new AssetTwinError('ownership changes use requestTransfer', 'use_transfer');
      if (!MUTABLE_FIELDS.includes(k)) throw new AssetTwinError(`field ${k} cannot be changed`, 'unknown_field');
      next[k] = patch[k];
    }
    const validated = validateAsset(next);
    for (const k of MUTABLE_FIELDS) {
      if (canonicalStringify(validated[k]) !== canonicalStringify(rec.current[k])) changed[k] = { before: rec.current[k], after: validated[k] };
    }
    if (!Object.keys(changed).length) throw new AssetTwinError('nothing changed', 'no_change');
    rec.current = validated;
    const version = versionOf(rec) + 1;
    entry(rec, 'attribute_change', { changed, reason: reason.trim(), version }, actor, checkSource(source));
    record(actor, 'edit_asset', id, { fields: Object.keys(changed) });
    return { id, version, changed: Object.keys(changed) };
  }

  /* ------------- inspections, repairs, corrections ------------- */
  function addInspection(actor, id, input) {
    need(actor, 'add_inspection', id);
    const rec = getRec(id);
    if (rec.current.status !== 'active') throw new AssetTwinError('asset is decommissioned', 'bad_state');
    const owner = isOwner(actor, rec.current);
    if (!owner && !inWards(actor, rec.current.ward)) deny(actor, 'add_inspection', id, 'inspector is not assigned to this ward');
    if (!input || typeof input !== 'object') throw new AssetTwinError('inspection must be an object');
    for (const k of Object.keys(input)) if (!['date', 'grade', 'defects', 'photos', 'clientRef', 'source'].includes(k)) throw new AssetTwinError(`field ${k} is not allowed`, 'unknown_field');
    if (input.clientRef !== undefined) {
      if (typeof input.clientRef !== 'string' || !ID_RE.test(input.clientRef)) throw new AssetTwinError('bad clientRef');
      const dup = findByClientRef(rec, input.clientRef);
      if (dup) return { seq: dup.seq, duplicate: true };
    }
    checkEventDate(input.date, rec);
    if (!Number.isInteger(input.grade) || input.grade < 1 || input.grade > 5) throw new AssetTwinError('grade must be an integer from 1 (good) to 5 (failed)');
    const defects = input.defects === undefined ? [] : input.defects;
    if (!Array.isArray(defects) || defects.length > 10 || !defects.every((d) => typeof d === 'string' && /^[a-z_]{2,32}$/.test(d))) throw new AssetTwinError('defects must be short lowercase codes');
    const e = entry(rec, 'inspection', {
      date: input.date,
      grade: input.grade,
      defects: [...defects].sort(),
      photos: checkPhotos(input.photos),
      crossDepartment: !owner,
      ...(input.clientRef ? { clientRef: input.clientRef } : {}),
    }, actor, checkSource(input.source || { kind: 'field_inspection' }));
    record(actor, 'add_inspection', id, { grade: input.grade });
    return { seq: e.seq, duplicate: false };
  }

  function addRepair(actor, id, input) {
    need(actor, 'add_repair', id);
    const rec = getRec(id);
    if (!isOwner(actor, rec.current)) deny(actor, 'add_repair', id, 'only the owning department can record repairs');
    if (!input || typeof input !== 'object') throw new AssetTwinError('repair must be an object');
    for (const k of Object.keys(input)) if (!['date', 'workType', 'cost', 'contractorRef', 'photos', 'clientRef', 'source'].includes(k)) throw new AssetTwinError(`field ${k} is not allowed`, 'unknown_field');
    if (input.clientRef !== undefined) {
      if (typeof input.clientRef !== 'string' || !ID_RE.test(input.clientRef)) throw new AssetTwinError('bad clientRef');
      const dup = findByClientRef(rec, input.clientRef);
      if (dup) return { seq: dup.seq, duplicate: true };
    }
    checkEventDate(input.date, rec);
    if (!WORK_TYPES.includes(input.workType)) throw new AssetTwinError('bad workType');
    let cost = null;
    if (input.cost !== undefined) {
      const c = input.cost;
      if (!c || typeof c !== 'object' || !Number.isInteger(c.amountMinor) || c.amountMinor < 0 || c.amountMinor > cfg.maxCostMinor) throw new AssetTwinError('cost.amountMinor must be a non-negative integer within limits');
      if (c.currency !== 'INR') throw new AssetTwinError('only INR is supported');
      if (!['estimate', 'actual'].includes(c.basis)) throw new AssetTwinError('cost.basis must be estimate or actual');
      cost = { amountMinor: c.amountMinor, currency: 'INR', basis: c.basis };
    }
    if (input.contractorRef !== undefined && (typeof input.contractorRef !== 'string' || !ID_RE.test(input.contractorRef))) throw new AssetTwinError('bad contractorRef');
    const e = entry(rec, 'repair', {
      date: input.date,
      workType: input.workType,
      cost,
      contractorRef: input.contractorRef || null,
      photos: checkPhotos(input.photos),
      ...(input.clientRef ? { clientRef: input.clientRef } : {}),
    }, actor, checkSource(input.source || { kind: 'work_order' }));
    record(actor, 'add_repair', id, { workType: input.workType });
    return { seq: e.seq, duplicate: false };
  }

  function correctEvent(actor, id, targetSeq, { reason, replacement } = {}) {
    need(actor, 'correct_event', id);
    const rec = getRec(id);
    if (!isOwner(actor, rec.current)) deny(actor, 'correct_event', id, 'only the owning department can correct history');
    const target = rec.history.find((h) => h.seq === targetSeq);
    if (!target || !['inspection', 'repair'].includes(target.kind)) throw new AssetTwinError('only an inspection or repair can be corrected', 'not_found');
    if (rec.history.some((h) => h.kind === 'correction' && h.payload.targetSeq === targetSeq)) throw new AssetTwinError('already corrected', 'bad_state');
    if (typeof reason !== 'string' || reason.trim().length < 5 || reason.length > 300) throw new AssetTwinError('a reason of 5 to 300 characters is required');
    const e = entry(rec, 'correction', { targetSeq, targetKind: target.kind, reason: reason.trim(), replacementProvided: !!replacement }, actor);
    record(actor, 'correct_event', id, { targetSeq });
    if (replacement) {
      const r = target.kind === 'inspection' ? addInspection(actor, id, replacement) : addRepair(actor, id, replacement);
      return { correctionSeq: e.seq, replacementSeq: r.seq };
    }
    return { correctionSeq: e.seq, replacementSeq: null };
  }

  /* ------------- ownership transfer ------------- */
  function requestTransfer(actor, id, { toDeptId, reason }) {
    need(actor, 'transfer', id);
    const rec = getRec(id);
    if (!isOwner(actor, rec.current)) deny(actor, 'transfer', id, 'only the owning department can request a transfer');
    if (typeof toDeptId !== 'string' || !ID_RE.test(toDeptId) || toDeptId === rec.current.ownerDeptId) throw new AssetTwinError('bad toDeptId');
    if (typeof reason !== 'string' || reason.trim().length < 5) throw new AssetTwinError('a reason is required');
    if (rec.transfer) throw new AssetTwinError('a transfer is already pending', 'bad_state');
    rec.transfer = { toDeptId, reason: reason.trim(), requestedBy: actor.id, requestedAt: iso(nowMs()) };
    entry(rec, 'transfer_requested', { toDeptId, reason: reason.trim() }, actor);
    record(actor, 'transfer_request', id, { toDeptId });
    return { id, pending: true };
  }

  function respondTransfer(actor, id, { accept, reason, force = false }) {
    const rec = getRec(id);
    if (!rec.transfer) throw new AssetTwinError('no transfer is pending', 'bad_state');
    const t = rec.transfer;
    if (force) {
      need(actor, 'force_transfer', id);
      if (typeof reason !== 'string' || reason.trim().length < 10) throw new AssetTwinError('forcing a transfer needs a reason of at least 10 characters');
    } else {
      need(actor, 'transfer', id);
      if (actor.role !== 'dept_editor' || actor.deptId !== t.toDeptId) deny(actor, 'transfer_respond', id, 'only the receiving department can respond');
    }
    if (typeof accept !== 'boolean') throw new AssetTwinError('accept must be true or false');
    if (!accept) {
      entry(rec, 'transfer_rejected', { toDeptId: t.toDeptId, reason: (reason || '').toString().slice(0, 300) }, actor);
      rec.transfer = null;
      record(actor, 'transfer_reject', id, {});
      return { id, ownerDeptId: rec.current.ownerDeptId };
    }
    const before = rec.current.ownerDeptId;
    rec.current = { ...rec.current, ownerDeptId: t.toDeptId };
    entry(rec, force ? 'transfer_forced' : 'transfer_accepted', { from: before, to: t.toDeptId, reason: t.reason }, actor);
    rec.transfer = null;
    record(actor, force ? 'transfer_force' : 'transfer_accept', id, { from: before, to: t.toDeptId });
    return { id, ownerDeptId: t.toDeptId };
  }

  /* ------------- condition ------------- */
  function effective(rec) {
    const corrected = new Set(rec.history.filter((h) => h.kind === 'correction').map((h) => h.payload.targetSeq));
    return rec.history.filter((h) => (h.kind === 'inspection' || h.kind === 'repair') && !corrected.has(h.seq));
  }

  function bandOf(index) {
    return index >= 75 ? 'good' : index >= 50 ? 'fair' : index >= 25 ? 'poor' : 'critical';
  }

  function assessRec(rec, asOfMs) {
    const a = rec.current;
    const events = effective(rec);
    const inspections = events.filter((e) => e.kind === 'inspection').map((e) => ({ ...e.payload, seq: e.seq, ms: parseDay(e.payload.date) })).sort((x, y) => x.ms - y.ms || x.seq - y.seq);
    const repairs = events.filter((e) => e.kind === 'repair').map((e) => ({ ...e.payload, seq: e.seq, ms: parseDay(e.payload.date) }));
    const life = cfg.serviceLifeYears[a.type];
    const interval = cfg.inspectionIntervalDays[a.type];
    const reasons = [];
    const evidence = [];
    const caveats = [];
    let ageScore = null;
    if (a.installedOn) {
      const ageYears = Math.max(0, (asOfMs - parseDay(a.installedOn)) / (365.25 * DAY_MS));
      ageScore = 100 * (1 - Math.min(1, ageYears / life));
      reasons.push(`age ${round(ageYears, 1)} years of a ${life} year service life`);
    } else {
      caveats.push('install_date_unknown');
    }
    const last = inspections.length ? inspections[inspections.length - 1] : null;
    let index;
    let confidence;
    if (last) {
      const gradeScore = ((5 - last.grade) / 4) * 100;
      evidence.push({ kind: 'inspection', seq: last.seq, date: last.date, grade: last.grade });
      reasons.push(`latest inspection on ${last.date} graded ${last.grade} of 5`);
      index = ageScore === null ? gradeScore : cfg.inspectionWeight * gradeScore + (1 - cfg.inspectionWeight) * ageScore;
      const days = Math.max(0, (asOfMs - last.ms) / DAY_MS);
      const recency = clamp(1 - days / (2 * interval), 0, 1);
      const volume = Math.min(1, inspections.length / 3);
      confidence = 0.2 + 0.8 * recency * volume;
      if (days > interval) caveats.push('inspection_overdue');
      if (inspections.length < 3) caveats.push('few_inspections');
    } else {
      index = ageScore === null ? null : ageScore;
      confidence = ageScore === null ? 0 : 0.2;
      caveats.push('never_inspected');
    }
    const recentRepairs = repairs.filter((r) => r.ms >= asOfMs - cfg.repairWindowDays * DAY_MS && r.ms <= asOfMs);
    if (index !== null && recentRepairs.length) {
      const pen = Math.min(cfg.repairPenaltyMax, recentRepairs.length * cfg.repairPenaltyEach);
      index -= pen;
      reasons.push(`${recentRepairs.length} repair${recentRepairs.length === 1 ? '' : 's'} in the last ${cfg.repairWindowDays} days (-${pen})`);
      evidence.push(...recentRepairs.map((r) => ({ kind: 'repair', seq: r.seq, date: r.date, workType: r.workType })));
    }
    if (last && repairs.some((r) => r.ms > last.ms)) {
      caveats.push('repair_after_last_inspection');
      confidence = Math.min(confidence, 0.4);
    }
    if (a.geometryAccuracyM !== null && a.geometryAccuracyM > 50) caveats.push('location_uncertain');
    if (a.status === 'decommissioned') caveats.push('decommissioned');
    const indexOut = index === null ? null : round(clamp(index, 0, 100), 1);
    const lastDate = last ? last.date : null;
    const ageDays = last ? Math.floor((asOfMs - last.ms) / DAY_MS) : null;
    return {
      assetId: a.id,
      conditionIndex: indexOut,
      band: indexOut === null ? 'unknown' : bandOf(indexOut),
      confidence: round(confidence, 2),
      freshness: ageDays === null ? 'never_inspected' : ageDays <= interval ? 'current' : 'overdue',
      lastInspectedOn: lastDate,
      daysSinceInspection: ageDays,
      reasons,
      evidence,
      caveats,
      forecast: forecastGrade(inspections.map((i) => ({ day: Math.floor(i.ms / DAY_MS), grade: i.grade })), Math.floor(asOfMs / DAY_MS) + 365),
      advisory: true,
      ruleVersion: RULE_VERSION,
    };
  }

  function assess(actor, id, { asOf } = {}) {
    need(actor, 'view_staff', id);
    const rec = getRec(id);
    if (!canViewStaff(actor, rec.current)) deny(actor, 'view_staff', id, 'not permitted to view this asset');
    const t = asOf === undefined ? nowMs() : Date.parse(asOf);
    if (!Number.isFinite(t)) throw new AssetTwinError('asOf is invalid');
    return assessRec(rec, t);
  }

  /* ------------- views ------------- */
  function staffView(actor, id) {
    need(actor, 'view_staff', id);
    const rec = getRec(id);
    if (!canViewStaff(actor, rec.current)) deny(actor, 'view_staff', id, 'not permitted to view this asset');
    const showCost = hasPerm(actor.role, 'view_cost');
    const history = rec.history.map((h) => {
      const p = { ...h.payload };
      if (!showCost && h.kind === 'repair') {
        delete p.cost;
        delete p.contractorRef;
      }
      return { seq: h.seq, kind: h.kind, recordedAt: h.recordedAt, actorId: h.actorId, source: h.source, payload: p, hash: h.hash };
    });
    let totalActual = 0;
    let totalEstimate = 0;
    for (const e of effective(rec)) {
      if (e.kind === 'repair' && e.payload.cost) {
        if (e.payload.cost.basis === 'actual') totalActual += e.payload.cost.amountMinor;
        else totalEstimate += e.payload.cost.amountMinor;
      }
    }
    record(actor, 'view_staff', id);
    return {
      asset: { ...rec.current },
      version: versionOf(rec),
      pendingTransfer: rec.transfer ? { toDeptId: rec.transfer.toDeptId } : null,
      condition: assessRec(rec, nowMs()),
      history,
      costs: showCost ? { actualMinor: totalActual, estimateMinor: totalEstimate, currency: 'INR' } : null,
    };
  }

  function publicView(id) {
    const rec = assets.get(id);
    if (!rec) return { found: false };
    const c = assessRec(rec, nowMs());
    return {
      found: true,
      id: rec.current.id,
      type: rec.current.type,
      ward: rec.current.ward,
      ownerDeptId: rec.current.ownerDeptId,
      geometry: rec.current.geometry,
      status: rec.current.status,
      conditionBand: c.band,
      lastInspectedOn: c.lastInspectedOn,
      freshness: c.freshness,
      advisory: true,
      note: 'Condition is an advisory estimate, not an official safety statement.',
    };
  }

  function query(actor, { ward, type, ownerDeptId, minBand, bbox, near, limit = 100 } = {}) {
    need(actor, 'view_staff');
    if (limit < 1 || limit > 1000 || !Number.isInteger(limit)) throw new AssetTwinError('limit must be 1 to 1000');
    if (minBand !== undefined && !BANDS.includes(minBand)) throw new AssetTwinError('bad minBand');
    if (bbox !== undefined && !(Array.isArray(bbox) && bbox.length === 4 && bbox.every(Number.isFinite) && bbox[0] <= bbox[2] && bbox[1] <= bbox[3])) throw new AssetTwinError('bad bbox');
    if (near !== undefined && !(near && Number.isFinite(near.lat) && Number.isFinite(near.lng) && near.radiusM > 0 && near.radiusM <= 100000)) throw new AssetTwinError('bad near');
    const t = nowMs();
    const rows = [];
    for (const rec of assets.values()) {
      const a = rec.current;
      if (!canViewStaff(actor, a)) continue;
      if (ward && a.ward !== ward) continue;
      if (type && a.type !== type) continue;
      if (ownerDeptId && a.ownerDeptId !== ownerDeptId) continue;
      const centre = geometryCentre(a.geometry);
      if (bbox && !(centre.lng >= bbox[0] && centre.lng <= bbox[2] && centre.lat >= bbox[1] && centre.lat <= bbox[3])) continue;
      let distance = null;
      if (near) {
        distance = haversineM(centre, near);
        if (distance > near.radiusM) continue;
      }
      const c = assessRec(rec, t);
      if (minBand && (c.band === 'unknown' || BANDS.indexOf(c.band) > BANDS.indexOf(minBand))) continue;
      rows.push({ id: a.id, type: a.type, ward: a.ward, ownerDeptId: a.ownerDeptId, band: c.band, conditionIndex: c.conditionIndex, confidence: c.confidence, freshness: c.freshness, distanceM: distance === null ? null : Math.round(distance) });
    }
    rows.sort((x, y) => (x.distanceM ?? 0) - (y.distanceM ?? 0) || (x.conditionIndex ?? 101) - (y.conditionIndex ?? 101) || (x.id < y.id ? -1 : 1));
    record(actor, 'query', ward || null, { rows: Math.min(rows.length, limit) });
    return { total: rows.length, rows: rows.slice(0, limit), truncated: rows.length > limit, advisory: true };
  }

  const csvCell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  function exportReport(actor, { ward, format = 'json' } = {}) {
    need(actor, 'export_staff', ward || null);
    if (!['json', 'csv'].includes(format)) throw new AssetTwinError('format must be json or csv');
    const q = query(actor, { ward, limit: 1000 });
    const showCost = hasPerm(actor.role, 'view_cost');
    const rows = q.rows.map((r) => {
      let cost = null;
      if (showCost) {
        const rec = assets.get(r.id);
        cost = effective(rec).reduce((s, e) => (e.kind === 'repair' && e.payload.cost && e.payload.cost.basis === 'actual' ? s + e.payload.cost.amountMinor : s), 0);
      }
      return { ...r, actualRepairCostMinor: cost };
    });
    record(actor, 'export', ward || null, { format, rows: rows.length });
    if (format === 'json') return { format, body: canonicalStringify({ schemaVersion: SCHEMA_VERSION, ruleVersion: RULE_VERSION, generatedAt: iso(nowMs()), ward: ward || null, truncated: q.truncated, rows }) };
    const cols = ['id', 'type', 'ward', 'ownerDeptId', 'band', 'conditionIndex', 'confidence', 'freshness', 'actualRepairCostMinor'];
    return { format, body: [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') };
  }

  /* ------------- integrity, snapshot, audit ------------- */
  function verifyHistory(history) {
    let prev = GENESIS_HASH;
    for (let i = 0; i < history.length; i += 1) {
      const { hash, ...body } = history[i];
      if (body.prevHash !== prev || body.seq !== i + 1 || sha256Hex(canonicalStringify(body)) !== hash) return { valid: false, brokenAt: i + 1 };
      prev = hash;
    }
    return { valid: true, brokenAt: null };
  }

  function verifyAsset(actor, id) {
    need(actor, 'read_audit', id);
    return verifyHistory(getRec(id).history);
  }

  function exportSnapshot(actor) {
    need(actor, 'read_audit');
    const body = {
      schemaVersion: SCHEMA_VERSION,
      generatedAt: iso(nowMs()),
      assets: [...assets.values()].sort((a, b) => (a.current.id < b.current.id ? -1 : 1)).map((r) => ({ current: r.current, history: r.history, transfer: r.transfer })),
    };
    return { ...body, hash: sha256Hex(canonicalStringify(body)) };
  }

  /** Atomic: validates the snapshot hash and every chain before replacing anything. */
  function loadSnapshot(actor, snapshot) {
    need(actor, 'load_snapshot');
    try {
      if (!snapshot || typeof snapshot !== 'object' || snapshot.schemaVersion !== SCHEMA_VERSION || !Array.isArray(snapshot.assets)) throw new Error('shape');
      const { hash, ...body } = snapshot;
      if (sha256Hex(canonicalStringify(body)) !== hash) throw new Error('hash');
      const staged = new Map();
      for (const r of snapshot.assets) {
        if (!verifyHistory(r.history).valid) throw new Error('chain');
        validateAsset(r.current);
        staged.set(r.current.id, { current: r.current, history: r.history, transfer: r.transfer || null });
      }
      assets.clear();
      for (const [k, v] of staged) assets.set(k, v);
    } catch {
      record(actor, 'load_snapshot', null, {}, 'error');
      throw new AssetTwinError('snapshot failed integrity checks; nothing was loaded', 'snapshot_corrupt');
    }
    record(actor, 'load_snapshot', null, { assets: assets.size });
    return { assets: assets.size };
  }

  function exportAudit(actor) {
    need(actor, 'read_audit');
    return audit.map((e) => ({ ...e }));
  }

  return {
    config: cfg,
    registerAsset,
    importBatch,
    updateAsset,
    addInspection,
    addRepair,
    correctEvent,
    requestTransfer,
    respondTransfer,
    assess,
    staffView,
    publicView,
    query,
    exportReport,
    verifyAsset,
    exportSnapshot,
    loadSnapshot,
    exportAudit,
    size: () => assets.size,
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
