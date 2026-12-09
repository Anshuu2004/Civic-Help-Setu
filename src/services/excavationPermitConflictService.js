/**
 * Roadwork excavation permit conflict detector (#2773).
 *
 * A pure, deterministic, dependency-free core (it only reuses sha256Hex and
 * canonicalStringify from privacyIntegrityService). No storage, network or UI. Nothing
 * imports it yet.
 *
 *  - Permits and planned works carry a point or polyline footprint (with a width), a
 *    ward, a road id, a utility type and an inclusive date range.
 *  - `findConflicts` compares a record with the others by geometry and time:
 *      spatiotemporal_overlap   footprints touch while dates overlap
 *      utility_clearance        different utilities closer than a configured clearance
 *      resurfacing_moratorium   a cut into a recently resurfaced road
 *      duplicate_application    the same applicant filing the same work twice
 *      coordination_opportunity nearby works just before or after each other (info only)
 *    A uniform grid index keeps candidate search near linear, and the tests compare it
 *    with a brute-force scan.
 *  - The detector never approves anything. Any conflict above `info` requires authority
 *    review; approving over a `review` conflict needs the reviewer to acknowledge each
 *    conflict id, and approving over a `block` conflict needs an authority head with a
 *    written override reason. Emergency works downgrade a block to a review.
 *  - A rescheduling helper finds the earliest conflict-free start and is compared with a
 *    naive "start after the last conflict" baseline with a seeded bootstrap interval.
 *  - Role based access, a dispute and correction path, a hash-chained audit log, source
 *    freshness flags and a last-good fallback when an external plan feed fails.
 *
 * Distances use a local flat-earth approximation around each pair, which is accurate
 * to well under a metre at city scale. Clearance values and the utility incompatibility
 * matrix in DEFAULT_CONFIG are placeholders for tests, not a statement of any local
 * code; a deployment must set them from the authority's own rules.
 *
 * Fixtures used by the tests are synthetic.
 */

import { canonicalStringify, sha256Hex } from './privacyIntegrityService.js';

export const SCHEMA_VERSION = 1;
export const RULE_VERSION = 'epc-rules-1';
export const GENESIS_HASH = '0'.repeat(64);
export const UTILITY_TYPES = Object.freeze(['water', 'sewer', 'power', 'telecom', 'gas', 'drainage', 'roads', 'other']);
export const WORK_TYPES = Object.freeze(['trench', 'pit', 'boring', 'pole_work', 'resurfacing', 'other']);
export const ROLES = Object.freeze(['public', 'applicant', 'ward_officer', 'reviewer', 'authority_head', 'auditor', 'admin']);
export const SEVERITIES = Object.freeze(['info', 'review', 'block']);

const DAY_MS = 86400000;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const WARD_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,15}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SEVERITY_RANK = { info: 1, review: 2, block: 3 };
const LIVE_STATES = ['approved', 'active'];
const DEAD_STATES = ['rejected', 'cancelled'];

export const DEFAULT_CONFIG = Object.freeze({
  maxDurationDays: 180,
  maxLeadDays: 365,
  defaultWidthM: 1,
  maxWidthM: 50,
  maxGeometryPoints: 100,
  gridCellDeg: 0.002,
  clearanceM: 3,
  opportunityBufferM: 15,
  opportunityWindowDays: 30,
  coordinationWindowDays: 14,
  moratoriumDays: 730,
  staleDays: 30,
  // Pairs of utility types that need coordination when close. Placeholder values.
  incompatibleUtilities: Object.freeze([
    ['gas', 'power'], ['gas', 'telecom'], ['gas', 'water'], ['sewer', 'water'], ['power', 'water'],
  ]),
  maxRecords: 20000,
  sourceTimeoutMs: 5000,
  rescheduleHorizonDays: 120,
});

export class PermitConflictError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'PermitConflictError';
    this.code = code;
  }
}

export function validateConfig(overrides = {}) {
  if (!overrides || typeof overrides !== 'object') throw new PermitConflictError('config must be an object', 'invalid_config');
  const cfg = { ...DEFAULT_CONFIG, ...overrides };
  for (const k of ['maxDurationDays', 'maxLeadDays', 'maxGeometryPoints', 'coordinationWindowDays', 'opportunityWindowDays', 'moratoriumDays', 'staleDays', 'maxRecords', 'sourceTimeoutMs', 'rescheduleHorizonDays']) {
    if (!Number.isInteger(cfg[k]) || cfg[k] < 1) throw new PermitConflictError(`${k} must be a positive integer`, 'invalid_config');
  }
  for (const k of ['defaultWidthM', 'maxWidthM', 'gridCellDeg', 'clearanceM', 'opportunityBufferM']) {
    if (typeof cfg[k] !== 'number' || !Number.isFinite(cfg[k]) || cfg[k] <= 0) throw new PermitConflictError(`${k} must be a positive number`, 'invalid_config');
  }
  if (cfg.defaultWidthM > cfg.maxWidthM) throw new PermitConflictError('defaultWidthM exceeds maxWidthM', 'invalid_config');
  if (!Array.isArray(cfg.incompatibleUtilities) || !cfg.incompatibleUtilities.every((p) => Array.isArray(p) && p.length === 2 && p.every((u) => UTILITY_TYPES.includes(u)))) {
    throw new PermitConflictError('incompatibleUtilities must be pairs of known utility types', 'invalid_config');
  }
  return cfg;
}

/* ---------------------------------------------------------------- helpers */

const iso = (ms) => new Date(ms).toISOString();
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

export function parseDay(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return null;
  const ms = Date.parse(`${s}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== s) return null;
  return ms;
}
const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);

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

export function normalizeFootprint(g, maxPoints = 100) {
  if (!g || typeof g !== 'object' || Array.isArray(g)) return null;
  const okPos = (p) =>
    Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v)) &&
    p[0] >= -180 && p[0] <= 180 && p[1] >= -90 && p[1] <= 90;
  const r6 = (p) => [round(p[0], 6), round(p[1], 6)];
  if (g.type === 'Point') return okPos(g.coordinates) ? { type: 'Point', coordinates: r6(g.coordinates) } : null;
  if (g.type === 'LineString') {
    const c = g.coordinates;
    if (!Array.isArray(c) || c.length < 2 || c.length > maxPoints || !c.every(okPos)) return null;
    return { type: 'LineString', coordinates: c.map(r6) };
  }
  return null;
}

const points = (g) => (g.type === 'Point' ? [g.coordinates] : g.coordinates);

/** A footprint may span at most 0.2 degrees (about 22 km) so the grid stays bounded. */
function extentOk(g) {
  const pts = points(g);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return Math.max(...xs) - Math.min(...xs) <= 0.2 && Math.max(...ys) - Math.min(...ys) <= 0.2;
}

function project(pointsLngLat, lat0, lng0) {
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  return pointsLngLat.map(([lng, lat]) => [(lng - lng0) * kx, (lat - lat0) * 110540]);
}

function distPointSeg(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function segmentsIntersect(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a);
  const d2 = o(c, d, b);
  const d3 = o(a, b, c);
  const d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Minimum distance in metres between two footprints. */
export function footprintDistanceM(g1, g2) {
  const p1 = points(g1);
  const p2 = points(g2);
  const all = [...p1, ...p2];
  const lat0 = all.reduce((s, p) => s + p[1], 0) / all.length;
  const lng0 = all.reduce((s, p) => s + p[0], 0) / all.length;
  const a = project(p1, lat0, lng0);
  const b = project(p2, lat0, lng0);
  const segs = (pts) => (pts.length === 1 ? [[pts[0], pts[0]]] : pts.slice(0, -1).map((p, i) => [p, pts[i + 1]]));
  let best = Infinity;
  for (const [a1, a2] of segs(a)) {
    for (const [b1, b2] of segs(b)) {
      if (segmentsIntersect(a1, a2, b1, b2)) return 0;
      best = Math.min(best, distPointSeg(a1, b1, b2), distPointSeg(a2, b1, b2), distPointSeg(b1, a1, a2), distPointSeg(b2, a1, a2));
    }
  }
  return best;
}

/* ------------------------------------------------------------ conflict rules */

const isIncompatible = (cfg, u, v) => u !== v && cfg.incompatibleUtilities.some(([x, y]) => (x === u && y === v) || (x === v && y === u));

function overlapDays(a, b) {
  const lo = Math.max(a.startMs, b.startMs);
  const hi = Math.min(a.endMs, b.endMs);
  return hi >= lo ? Math.round((hi - lo) / DAY_MS) + 1 : 0;
}
function gapDays(a, b) {
  if (overlapDays(a, b) > 0) return 0;
  return Math.round((a.startMs > b.endMs ? a.startMs - b.endMs : b.startMs - a.endMs) / DAY_MS);
}

/**
 * Pure conflict detection of `target` against `others`.
 * Records: { id, kind: permit|planned_work|resurfacing, state, utilityType, applicantOrgId,
 *            ward, roadId, footprint, widthM, startMs, endMs, completedOnMs, isEmergency }.
 * `staleIds` marks records whose source data is stale.
 */
export function findConflicts(target, others, cfg = DEFAULT_CONFIG, { staleIds = new Set() } = {}) {
  const out = [];
  for (const o of others) {
    if (o.id === target.id || DEAD_STATES.includes(o.state)) continue;
    if (target.kind === 'resurfacing') continue;
    const dist = footprintDistanceM(target.footprint, o.footprint);
    const gap = dist - target.widthM / 2 - o.widthM / 2;
    const flags = [];
    if (staleIds.has(o.id) || staleIds.has(target.id)) flags.push('stale_source');
    const base = { otherId: o.id, distanceM: round(Math.max(0, dist), 2), gapM: round(Math.max(0, gap), 2), flags };
    if (o.kind === 'resurfacing') {
      const until = o.completedOnMs + cfg.moratoriumDays * DAY_MS;
      if (target.kind === 'permit' && target.workType !== 'resurfacing' && gap <= 0 && target.startMs < until) {
        out.push({
          ...base,
          type: 'resurfacing_moratorium',
          severity: target.isEmergency ? 'review' : 'block',
          detail: `road resurfaced on ${dayStr(o.completedOnMs)}; cuts are restricted until ${dayStr(until)}${target.isEmergency ? ' (emergency works: authority review)' : ''}`,
        });
      }
      continue;
    }
    if (o.state === 'completed') continue;
    const ov = overlapDays(target, o);
    const live = LIVE_STATES.includes(o.state) || o.kind === 'planned_work';
    const duplicate = target.kind === 'permit' && o.kind === 'permit' && target.applicantOrgId === o.applicantOrgId && target.utilityType === o.utilityType && gap <= 0 && ov > 0;
    if (duplicate) {
      out.push({ ...base, type: 'duplicate_application', severity: 'review', detail: `same applicant and utility, ${ov} overlapping day${ov === 1 ? '' : 's'}`, overlapDays: ov });
    } else if (gap <= 0 && ov > 0) {
      out.push({
        ...base,
        type: 'spatiotemporal_overlap',
        severity: live ? 'block' : 'review',
        detail: `footprints touch and dates overlap by ${ov} day${ov === 1 ? '' : 's'} with a ${o.kind === 'planned_work' ? 'planned work' : `${o.state} permit`}`,
        overlapDays: ov,
      });
    }
    if (isIncompatible(cfg, target.utilityType, o.utilityType) && gap <= cfg.clearanceM && (ov > 0 || gapDays(target, o) <= cfg.coordinationWindowDays)) {
      out.push({
        ...base,
        type: 'utility_clearance',
        severity: 'review',
        detail: `${target.utilityType} work within ${round(Math.max(0, gap), 1)} m of ${o.utilityType} (clearance ${cfg.clearanceM} m, placeholder value)`,
      });
    }
    if (gap > 0 && gap <= cfg.opportunityBufferM && ov === 0 && gapDays(target, o) <= cfg.opportunityWindowDays && !isIncompatible(cfg, target.utilityType, o.utilityType)) {
      out.push({ ...base, type: 'coordination_opportunity', severity: 'info', detail: `nearby work ${gapDays(target, o)} days apart; consider combining the road cut` });
    }
  }
  out.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || (a.type < b.type ? -1 : a.type > b.type ? 1 : 0) || (a.otherId < b.otherId ? -1 : 1));
  return out;
}

/** Brute-force reference used by tests and by small registries. */
export function findAllConflicts(records, cfg = DEFAULT_CONFIG) {
  const out = new Map();
  for (const r of records) out.set(r.id, findConflicts(r, records, cfg));
  return out;
}

/* ----------------------------------------------------------- grid index */

export function createGridIndex(cellDeg = 0.002, marginM = 40) {
  const cells = new Map();
  const where = new Map();
  const cellsFor = (rec) => {
    const pts = points(rec.footprint);
    const latMargin = (marginM + rec.widthM) / 110540;
    const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const lngMargin = (marginM + rec.widthM) / (111320 * Math.max(0.05, Math.cos((lat0 * Math.PI) / 180)));
    const minLng = Math.min(...pts.map((p) => p[0])) - lngMargin;
    const maxLng = Math.max(...pts.map((p) => p[0])) + lngMargin;
    const minLat = Math.min(...pts.map((p) => p[1])) - latMargin;
    const maxLat = Math.max(...pts.map((p) => p[1])) + latMargin;
    const keys = [];
    for (let x = Math.floor(minLng / cellDeg); x <= Math.floor(maxLng / cellDeg); x += 1) {
      for (let y = Math.floor(minLat / cellDeg); y <= Math.floor(maxLat / cellDeg); y += 1) keys.push(`${x}:${y}`);
    }
    return keys;
  };
  return {
    add(rec) {
      const keys = cellsFor(rec);
      where.set(rec.id, keys);
      for (const k of keys) {
        if (!cells.has(k)) cells.set(k, new Set());
        cells.get(k).add(rec.id);
      }
    },
    remove(id) {
      for (const k of where.get(id) || []) cells.get(k)?.delete(id);
      where.delete(id);
    },
    candidates(rec) {
      const ids = new Set();
      for (const k of cellsFor(rec)) for (const id of cells.get(k) || []) ids.add(id);
      ids.delete(rec.id);
      return ids;
    },
  };
}

/* ---------------------------------------------------------- rescheduling */

function shifted(rec, startMs) {
  const len = rec.endMs - rec.startMs;
  return { ...rec, startMs, endMs: startMs + len };
}
const blocks = (cs) => cs.some((c) => c.severity === 'block' || c.severity === 'review');

/** Earliest start, searching day by day from the original start, with no block or review conflict. */
export function earliestFeasibleStart(target, others, cfg = DEFAULT_CONFIG) {
  for (let d = 0; d <= cfg.rescheduleHorizonDays; d += 1) {
    const cand = shifted(target, target.startMs + d * DAY_MS);
    if (!blocks(findConflicts(cand, others, cfg))) return { startMs: cand.startMs, delayDays: d };
  }
  return null;
}

/** Baseline: start the day after the latest end among the conflicting records, no further checking. */
export function baselineStart(target, others, cfg = DEFAULT_CONFIG) {
  const cs = findConflicts(target, others, cfg).filter((c) => c.severity !== 'info');
  if (!cs.length) return { startMs: target.startMs, delayDays: 0 };
  const byId = new Map(others.map((o) => [o.id, o]));
  let latest = target.startMs;
  for (const c of cs) {
    const o = byId.get(c.otherId);
    const end = o.kind === 'resurfacing' ? o.completedOnMs + cfg.moratoriumDays * DAY_MS : o.endMs;
    latest = Math.max(latest, end + DAY_MS);
  }
  return { startMs: latest, delayDays: Math.round((latest - target.startMs) / DAY_MS) };
}

/**
 * Compares the search with the baseline on cases { target, others }. Reports the mean
 * delay of each, how often the baseline start is itself still in conflict, and a seeded
 * bootstrap interval for the mean delay difference.
 */
export function evaluateRescheduling(cases, cfg = DEFAULT_CONFIG, { bootstrap = 400, seed = 5 } = {}) {
  if (!Array.isArray(cases) || !cases.length) throw new PermitConflictError('cases must be a non-empty array');
  const rows = cases.map((c) => {
    const e = earliestFeasibleStart(c.target, c.others, cfg);
    const b = baselineStart(c.target, c.others, cfg);
    const baselineStillConflicts = blocks(findConflicts(shifted(c.target, b.startMs), c.others, cfg));
    return { search: e ? e.delayDays : null, base: b.delayDays, baselineStillConflicts };
  });
  const solved = rows.filter((r) => r.search !== null);
  const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const diffs = solved.map((r) => r.search - r.base);
  const rnd = mulberry32(seed);
  const boots = [];
  for (let i = 0; i < bootstrap && diffs.length; i += 1) {
    let s = 0;
    for (let k = 0; k < diffs.length; k += 1) s += diffs[Math.floor(rnd() * diffs.length)];
    boots.push(s / diffs.length);
  }
  boots.sort((a, b) => a - b);
  return {
    cases: rows.length,
    solved: solved.length,
    searchMeanDelayDays: round(mean(solved.map((r) => r.search)), 2),
    baselineMeanDelayDays: round(mean(solved.map((r) => r.base)), 2),
    meanDelayDifference: round(mean(diffs), 2),
    differenceInterval95: boots.length ? { low: round(boots[Math.floor(0.025 * (boots.length - 1))], 2), high: round(boots[Math.ceil(0.975 * (boots.length - 1))], 2) } : null,
    baselineStillConflictingShare: round(rows.filter((r) => r.baselineStillConflicts).length / rows.length, 3),
    note: 'Negative difference means the search needs fewer delay days than the baseline. Synthetic cases only show the harness works.',
  };
}

/* ------------------------------------------------------------- the registry */

const PERMS = Object.freeze({
  public: ['view_public'],
  applicant: ['view_public', 'submit', 'view_own'],
  ward_officer: ['view_public', 'view_ward'],
  reviewer: ['view_public', 'view_ward', 'view_all', 'review', 'decide', 'register_planned', 'record_resurfacing', 'resolve_dispute', 'export', 'sync_external'],
  authority_head: ['view_public', 'view_ward', 'view_all', 'review', 'decide', 'register_planned', 'record_resurfacing', 'resolve_dispute', 'export', 'sync_external', 'override_block'],
  auditor: ['view_public', 'view_ward', 'view_all', 'read_audit', 'export'],
  admin: ['view_public', 'view_ward', 'view_all', 'review', 'decide', 'register_planned', 'record_resurfacing', 'resolve_dispute', 'export', 'sync_external', 'override_block', 'read_audit'],
});
const hasPerm = (role, p) => Object.prototype.hasOwnProperty.call(PERMS, role) && PERMS[role].includes(p);

export function createPermitRegistry({ config = {}, now = () => Date.now() } = {}) {
  const cfg = validateConfig(config);
  const records = new Map();
  const disputes = new Map();
  const suppressed = new Map(); // conflictId -> { disputeId, by, at }
  const sources = new Map();
  const audit = [];
  const grid = createGridIndex(cfg.gridCellDeg, cfg.clearanceM + cfg.opportunityBufferM + 10);
  let seq = 0;
  let disputeSeq = 0;

  const nowMs = () => {
    const v = now();
    if (!Number.isFinite(v)) throw new PermitConflictError('clock returned an invalid time', 'invalid_clock');
    return v;
  };
  const todayMs = () => Math.floor(nowMs() / DAY_MS) * DAY_MS;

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

  function need(actor, perm, target = null) {
    if (!actor || !ROLES.includes(actor.role) || !hasPerm(actor.role, perm)) {
      record(actor, perm, target, {}, 'denied');
      throw new PermitConflictError(`role cannot perform ${perm}`, 'forbidden');
    }
  }
  const deny = (actor, action, target, message) => {
    record(actor, action, target, {}, 'denied');
    throw new PermitConflictError(message, 'forbidden');
  };
  const inWards = (actor, ward) => Array.isArray(actor.wards) && actor.wards.includes(ward);

  const getRec = (id) => {
    const r = records.get(id);
    if (!r) throw new PermitConflictError('unknown record', 'not_found');
    return r;
  };

  function canSee(actor, rec) {
    if (hasPerm(actor.role, 'view_all')) return true;
    if (actor.role === 'ward_officer') return inWards(actor, rec.ward);
    if (actor.role === 'applicant') return rec.applicantOrgId === actor.orgId;
    return false;
  }

  function staleIdSet() {
    const set = new Set();
    for (const r of records.values()) {
      if (r.source && r.source.fetchedAtMs !== undefined && nowMs() - r.source.fetchedAtMs > cfg.staleDays * DAY_MS) set.add(r.id);
    }
    return set;
  }

  /* ------------- validation ------------- */
  function validatePermit(raw, actor, { allowPast = false } = {}) {
    const allowed = ['utilityType', 'workType', 'ward', 'roadId', 'footprint', 'widthM', 'depthM', 'startDate', 'endDate', 'isEmergency', 'emergencyReason'];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new PermitConflictError('permit must be an object');
    for (const k of Object.keys(raw)) if (!allowed.includes(k)) throw new PermitConflictError(`field ${k} is not allowed`, 'unknown_field');
    if (!UTILITY_TYPES.includes(raw.utilityType)) throw new PermitConflictError('bad utilityType');
    if (!WORK_TYPES.includes(raw.workType)) throw new PermitConflictError('bad workType');
    if (typeof raw.ward !== 'string' || !WARD_RE.test(raw.ward)) throw new PermitConflictError('bad ward');
    if (typeof raw.roadId !== 'string' || !ID_RE.test(raw.roadId)) throw new PermitConflictError('bad roadId');
    const footprint = normalizeFootprint(raw.footprint, cfg.maxGeometryPoints);
    if (!footprint || !extentOk(footprint)) throw new PermitConflictError('bad footprint');
    const widthM = raw.widthM === undefined ? cfg.defaultWidthM : raw.widthM;
    if (typeof widthM !== 'number' || !(widthM > 0 && widthM <= cfg.maxWidthM)) throw new PermitConflictError('bad widthM');
    if (raw.depthM !== undefined && !(typeof raw.depthM === 'number' && raw.depthM > 0 && raw.depthM <= 50)) throw new PermitConflictError('bad depthM');
    const startMs = parseDay(raw.startDate);
    const endMs = parseDay(raw.endDate);
    if (startMs === null || endMs === null) throw new PermitConflictError('dates must be YYYY-MM-DD');
    if (endMs < startMs) throw new PermitConflictError('endDate is before startDate');
    if ((endMs - startMs) / DAY_MS + 1 > cfg.maxDurationDays) throw new PermitConflictError(`duration exceeds ${cfg.maxDurationDays} days`);
    if (!allowPast && startMs < todayMs() - DAY_MS) throw new PermitConflictError('startDate is in the past');
    if (startMs > todayMs() + cfg.maxLeadDays * DAY_MS) throw new PermitConflictError('startDate is too far ahead');
    const isEmergency = raw.isEmergency === true;
    if (isEmergency && (typeof raw.emergencyReason !== 'string' || raw.emergencyReason.trim().length < 10 || raw.emergencyReason.length > 200)) {
      throw new PermitConflictError('emergency works need a reason of 10 to 200 characters');
    }
    if (!actor.orgId || !ID_RE.test(String(actor.orgId))) throw new PermitConflictError('applicant needs an orgId');
    return {
      kind: 'permit',
      utilityType: raw.utilityType,
      workType: raw.workType,
      ward: raw.ward,
      roadId: raw.roadId,
      footprint,
      widthM,
      depthM: raw.depthM === undefined ? null : raw.depthM,
      startMs,
      endMs,
      isEmergency,
      emergencyReason: isEmergency ? raw.emergencyReason.trim() : null,
    };
  }

  function insert(rec) {
    if (records.size >= cfg.maxRecords) throw new PermitConflictError('registry capacity reached', 'capacity');
    records.set(rec.id, rec);
    grid.add(rec);
  }

  function conflictsOf(rec) {
    const cands = [...grid.candidates(rec)].map((id) => records.get(id)).filter(Boolean);
    const stale = staleIdSet();
    return findConflicts(rec, cands, cfg, { staleIds: stale }).map((c) => {
      const id = `cf-${sha256Hex(`${c.type}|${rec.id}|${rec.revision}|${c.otherId}|${records.get(c.otherId).revision}`).slice(0, 12)}`;
      return { ...c, id, targetId: rec.id, overridden: suppressed.has(id) };
    });
  }

  function activeConflicts(rec) {
    return conflictsOf(rec).filter((c) => !c.overridden);
  }

  const summarise = (cs) => ({
    total: cs.length,
    block: cs.filter((c) => c.severity === 'block').length,
    review: cs.filter((c) => c.severity === 'review').length,
    info: cs.filter((c) => c.severity === 'info').length,
    requiresAuthorityReview: cs.some((c) => c.severity !== 'info'),
  });

  function viewConflict(actor, c) {
    const other = records.get(c.otherId);
    const base = { id: c.id, type: c.type, severity: c.severity, detail: c.detail, distanceM: c.distanceM, overridden: c.overridden, flags: c.flags, overlapDays: c.overlapDays };
    if (hasPerm(actor.role, 'view_all') || actor.role === 'ward_officer') {
      return { ...base, otherId: other.id, otherOrgId: other.applicantOrgId || null, otherState: other.state };
    }
    // Applicants see what they need to coordinate, not who or which record.
    return { ...base, other: { kind: other.kind, utilityType: other.utilityType, startDate: other.startMs ? dayStr(other.startMs) : null, endDate: other.endMs ? dayStr(other.endMs) : null, ward: other.ward } };
  }

  /* ------------- workflow ------------- */
  function submitPermit(actor, raw) {
    need(actor, 'submit');
    const v = validatePermit(raw, actor);
    seq += 1;
    const rec = {
      ...v,
      id: `EP-${String(seq).padStart(5, '0')}`,
      state: 'submitted',
      applicantOrgId: actor.orgId,
      submittedBy: actor.id,
      submittedAtMs: nowMs(),
      revision: 1,
      history: [],
      source: { system: 'internal' },
    };
    insert(rec);
    rec.history.push({ at: iso(nowMs()), actorId: actor.id, event: 'submitted' });
    const cs = activeConflicts(rec);
    record(actor, 'submit', rec.id, { conflicts: summarise(cs) });
    return { id: rec.id, state: rec.state, conflicts: cs.map((c) => viewConflict(actor, c)), ...summarise(cs) };
  }

  function amendPermit(actor, id, raw) {
    need(actor, 'submit', id);
    const rec = getRec(id);
    if (rec.applicantOrgId !== actor.orgId || rec.kind !== 'permit') deny(actor, 'amend', id, 'not your permit');
    if (!['submitted', 'needs_changes'].includes(rec.state)) throw new PermitConflictError('only submitted or needs_changes permits can be amended', 'bad_state');
    const v = validatePermit(raw, actor);
    grid.remove(id);
    Object.assign(rec, v, { revision: rec.revision + 1, state: 'submitted' });
    grid.add(rec);
    rec.history.push({ at: iso(nowMs()), actorId: actor.id, event: 'amended' });
    const cs = activeConflicts(rec);
    record(actor, 'amend', id, { revision: rec.revision, conflicts: summarise(cs) });
    return { id, revision: rec.revision, conflicts: cs.map((c) => viewConflict(actor, c)), ...summarise(cs) };
  }

  function cancelPermit(actor, id) {
    need(actor, 'submit', id);
    const rec = getRec(id);
    if (rec.applicantOrgId !== actor.orgId || rec.kind !== 'permit') deny(actor, 'cancel', id, 'not your permit');
    if (DEAD_STATES.includes(rec.state) || rec.state === 'completed') throw new PermitConflictError('permit is already closed', 'bad_state');
    rec.state = 'cancelled';
    rec.history.push({ at: iso(nowMs()), actorId: actor.id, event: 'cancelled' });
    record(actor, 'cancel', id);
    return { id, state: rec.state };
  }

  function startReview(actor, id) {
    need(actor, 'review', id);
    const rec = getRec(id);
    if (rec.state !== 'submitted') throw new PermitConflictError('only submitted permits can enter review', 'bad_state');
    rec.state = 'under_review';
    rec.history.push({ at: iso(nowMs()), actorId: actor.id, event: 'review_started' });
    record(actor, 'start_review', id);
    return { id, state: rec.state };
  }

  function requestChanges(actor, id, { reason }) {
    need(actor, 'review', id);
    const rec = getRec(id);
    if (rec.state !== 'under_review') throw new PermitConflictError('permit is not under review', 'bad_state');
    if (typeof reason !== 'string' || reason.trim().length < 5 || reason.length > 300) throw new PermitConflictError('a reason of 5 to 300 characters is required');
    rec.state = 'needs_changes';
    rec.history.push({ at: iso(nowMs()), actorId: actor.id, event: 'changes_requested', reason: reason.trim() });
    record(actor, 'request_changes', id);
    return { id, state: rec.state };
  }

  /**
   * Approve or reject. Approval needs every non-info, non-overridden conflict id to be
   * acknowledged; any block needs override_block and a written reason.
   */
  function decide(actor, id, { decision, reason, acknowledgedConflictIds = [], overrideReason } = {}) {
    need(actor, 'decide', id);
    const rec = getRec(id);
    if (rec.kind !== 'permit' || rec.state !== 'under_review') throw new PermitConflictError('permit is not under review', 'bad_state');
    if (rec.submittedBy === actor.id) deny(actor, 'decide', id, 'a reviewer cannot decide a permit they submitted');
    if (!['approve', 'reject'].includes(decision)) throw new PermitConflictError('decision must be approve or reject');
    if (typeof reason !== 'string' || reason.trim().length < 5 || reason.length > 300) throw new PermitConflictError('a reason of 5 to 300 characters is required');
    if (decision === 'reject') {
      rec.state = 'rejected';
      rec.history.push({ at: iso(nowMs()), actorId: actor.id, event: 'rejected', reason: reason.trim() });
      record(actor, 'reject', id);
      return { id, state: rec.state };
    }
    const open = activeConflicts(rec).filter((c) => c.severity !== 'info');
    const unack = open.filter((c) => !acknowledgedConflictIds.includes(c.id));
    if (unack.length) throw new PermitConflictError(`acknowledge every conflict first: ${unack.map((c) => c.id).join(', ')}`, 'unacknowledged_conflicts');
    const hasBlock = open.some((c) => c.severity === 'block');
    if (hasBlock) {
      if (!hasPerm(actor.role, 'override_block')) deny(actor, 'decide', id, 'a block conflict needs an authority head');
      if (typeof overrideReason !== 'string' || overrideReason.trim().length < 20 || overrideReason.length > 300) {
        throw new PermitConflictError('overriding a block conflict needs a written reason of 20 to 300 characters');
      }
    }
    rec.state = 'approved';
    rec.history.push({
      at: iso(nowMs()), actorId: actor.id, event: 'approved', reason: reason.trim(),
      acknowledged: open.map((c) => c.id), override: hasBlock ? overrideReason.trim() : null,
    });
    record(actor, 'approve', id, { acknowledged: open.length, overrode: hasBlock });
    return { id, state: rec.state, acknowledged: open.length, overrode: hasBlock };
  }

  function markCompleted(actor, id, { completedOn }) {
    need(actor, 'decide', id);
    const rec = getRec(id);
    if (!LIVE_STATES.includes(rec.state)) throw new PermitConflictError('only approved or active permits can be completed', 'bad_state');
    const ms = parseDay(completedOn);
    if (ms === null || ms > nowMs() + DAY_MS) throw new PermitConflictError('bad completedOn');
    rec.state = 'completed';
    rec.completedOnMs = ms;
    rec.history.push({ at: iso(nowMs()), actorId: actor.id, event: 'completed' });
    record(actor, 'complete', id);
    return { id, state: rec.state };
  }

  function registerPlannedWork(actor, raw) {
    need(actor, 'register_planned');
    const v = validatePermit(raw, { ...actor, orgId: actor.orgId || 'AUTHORITY' }, { allowPast: true });
    seq += 1;
    const rec = {
      ...v,
      kind: 'planned_work',
      id: `PW-${String(seq).padStart(5, '0')}`,
      state: 'approved',
      applicantOrgId: actor.orgId || 'AUTHORITY',
      submittedBy: actor.id,
      submittedAtMs: nowMs(),
      revision: 1,
      history: [{ at: iso(nowMs()), actorId: actor.id, event: 'registered' }],
      source: { system: 'internal' },
    };
    insert(rec);
    record(actor, 'register_planned', rec.id, { ward: rec.ward });
    return { id: rec.id };
  }

  function recordResurfacing(actor, raw) {
    need(actor, 'record_resurfacing');
    if (!raw || typeof raw !== 'object') throw new PermitConflictError('record must be an object');
    for (const k of Object.keys(raw)) if (!['ward', 'roadId', 'footprint', 'widthM', 'completedOn'].includes(k)) throw new PermitConflictError(`field ${k} is not allowed`, 'unknown_field');
    if (typeof raw.ward !== 'string' || !WARD_RE.test(raw.ward)) throw new PermitConflictError('bad ward');
    if (typeof raw.roadId !== 'string' || !ID_RE.test(raw.roadId)) throw new PermitConflictError('bad roadId');
    const footprint = normalizeFootprint(raw.footprint, cfg.maxGeometryPoints);
    if (!footprint || !extentOk(footprint)) throw new PermitConflictError('bad footprint');
    const widthM = raw.widthM === undefined ? 6 : raw.widthM;
    if (typeof widthM !== 'number' || !(widthM > 0 && widthM <= cfg.maxWidthM)) throw new PermitConflictError('bad widthM');
    const done = parseDay(raw.completedOn);
    if (done === null || done > nowMs() + DAY_MS) throw new PermitConflictError('bad completedOn');
    seq += 1;
    const rec = {
      kind: 'resurfacing', id: `RS-${String(seq).padStart(5, '0')}`, state: 'completed', utilityType: 'roads', workType: 'resurfacing',
      applicantOrgId: actor.orgId || 'AUTHORITY', ward: raw.ward, roadId: raw.roadId, footprint, widthM, completedOnMs: done, revision: 1,
      history: [{ at: iso(nowMs()), actorId: actor.id, event: 'recorded' }], source: { system: 'internal' },
    };
    insert(rec);
    record(actor, 'record_resurfacing', rec.id, { ward: rec.ward });
    return { id: rec.id };
  }

  /* ------------- disputes ------------- */
  function fileDispute(actor, conflictId, { reason }) {
    need(actor, 'submit', conflictId);
    if (typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 300) throw new PermitConflictError('a reason of 10 to 300 characters is required');
    let found = null;
    for (const rec of records.values()) {
      if (rec.kind !== 'permit' || rec.applicantOrgId !== actor.orgId) continue;
      const c = conflictsOf(rec).find((x) => x.id === conflictId);
      if (c) {
        found = c;
        break;
      }
    }
    if (!found) throw new PermitConflictError('conflict not found on your permits', 'not_found');
    if (found.overridden) throw new PermitConflictError('conflict is already overridden', 'bad_state');
    disputeSeq += 1;
    const d = { id: `dsp-${disputeSeq}`, conflictId, severity: found.severity, reason: reason.trim(), filedBy: actor.id, status: 'open', resolution: null };
    disputes.set(d.id, d);
    record(actor, 'file_dispute', d.id, { conflictId });
    return { ...d };
  }

  function resolveDispute(actor, disputeId, { decision, note }) {
    need(actor, 'resolve_dispute', disputeId);
    const d = disputes.get(disputeId);
    if (!d) throw new PermitConflictError('unknown dispute', 'not_found');
    if (d.status !== 'open') throw new PermitConflictError('dispute already resolved', 'bad_state');
    if (!['accept', 'reject'].includes(decision)) throw new PermitConflictError('decision must be accept or reject');
    if (typeof note !== 'string' || note.trim().length < 5) throw new PermitConflictError('a note is required');
    if (d.severity === 'block' && decision === 'accept' && !hasPerm(actor.role, 'override_block')) deny(actor, 'resolve_dispute', disputeId, 'overriding a block conflict needs an authority head');
    d.status = decision === 'accept' ? 'accepted' : 'rejected';
    d.resolution = { by: actor.id, at: iso(nowMs()), note: note.trim() };
    if (decision === 'accept') suppressed.set(d.conflictId, { disputeId, by: actor.id, at: iso(nowMs()) });
    record(actor, 'resolve_dispute', disputeId, { decision });
    return { ...d };
  }

  /* ------------- reads ------------- */
  function getConflicts(actor, id) {
    const rec = getRec(id);
    if (!ROLES.includes(actor && actor.role) || !(hasPerm(actor.role, 'view_all') || hasPerm(actor.role, 'view_ward') || hasPerm(actor.role, 'view_own')) || !canSee(actor, rec)) {
      deny(actor, 'view', id, 'not permitted to view this record');
    }
    const cs = conflictsOf(rec).map((c) => viewConflict(actor, c));
    record(actor, 'view_conflicts', id);
    return { id, state: rec.state, revision: rec.revision, conflicts: cs, ...summarise(conflictsOf(rec).filter((c) => !c.overridden)), advisory: true, ruleVersion: RULE_VERSION };
  }

  function suggestReschedule(actor, id) {
    const rec = getRec(id);
    if (!(hasPerm(actor.role, 'view_all') || (actor.role === 'applicant' && rec.applicantOrgId === actor.orgId))) deny(actor, 'reschedule', id, 'not permitted');
    const others = [...records.values()].filter((o) => o.id !== id);
    const e = earliestFeasibleStart(rec, others, cfg);
    const b = baselineStart(rec, others, cfg);
    record(actor, 'suggest_reschedule', id);
    return {
      id,
      suggestion: e ? { startDate: dayStr(e.startMs), endDate: dayStr(e.startMs + (rec.endMs - rec.startMs)), delayDays: e.delayDays } : null,
      baselineStartDate: dayStr(b.startMs),
      advisory: true,
      note: e ? 'Resubmit with these dates; the new dates are checked again and still need authority review.' : `No conflict-free start within ${cfg.rescheduleHorizonDays} days.`,
    };
  }

  function listWard(actor, ward, { states } = {}) {
    need(actor, 'view_ward', ward);
    if (actor.role === 'ward_officer' && !inWards(actor, ward)) deny(actor, 'view_ward', ward, 'not your ward');
    const rows = [...records.values()]
      .filter((r) => r.ward === ward && (!states || states.includes(r.state)))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((r) => ({ id: r.id, kind: r.kind, state: r.state, utilityType: r.utilityType, roadId: r.roadId, startDate: r.startMs ? dayStr(r.startMs) : null, endDate: r.endMs ? dayStr(r.endMs) : null, ...summarise(activeConflicts(r)) }));
    record(actor, 'list_ward', ward, { rows: rows.length });
    return { ward, rows };
  }

  function publicNotices({ ward, asOf } = {}) {
    const t = asOf === undefined ? todayMs() : parseDay(asOf);
    if (t === null) throw new PermitConflictError('asOf must be YYYY-MM-DD');
    return [...records.values()]
      .filter((r) => (r.kind === 'permit' || r.kind === 'planned_work') && LIVE_STATES.includes(r.state) && r.endMs >= t && (!ward || r.ward === ward))
      .sort((a, b) => a.startMs - b.startMs || (a.id < b.id ? -1 : 1))
      .map((r) => ({ ward: r.ward, roadId: r.roadId, utilityType: r.utilityType, startDate: dayStr(r.startMs), endDate: dayStr(r.endMs), status: r.startMs <= t ? 'in_progress' : 'scheduled' }));
  }

  const csvCell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  function exportReport(actor, { ward, format = 'json' } = {}) {
    need(actor, 'export', ward || null);
    if (!['json', 'csv'].includes(format)) throw new PermitConflictError('format must be json or csv');
    const rows = [...records.values()]
      .filter((r) => !ward || r.ward === ward)
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((r) => {
        const s = summarise(activeConflicts(r));
        return { id: r.id, kind: r.kind, state: r.state, ward: r.ward, roadId: r.roadId, utilityType: r.utilityType, startDate: r.startMs ? dayStr(r.startMs) : '', endDate: r.endMs ? dayStr(r.endMs) : '', block: s.block, review: s.review, info: s.info };
      });
    record(actor, 'export', ward || null, { format, rows: rows.length });
    if (format === 'json') return { format, body: canonicalStringify({ schemaVersion: SCHEMA_VERSION, ruleVersion: RULE_VERSION, ward: ward || null, advisory: true, rows }) };
    const cols = ['id', 'kind', 'state', 'ward', 'roadId', 'utilityType', 'startDate', 'endDate', 'block', 'review', 'info'];
    return { format, body: [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') };
  }

  /* ------------- external plans with fallback ------------- */
  async function syncExternalPlans(actor, adapter) {
    need(actor, 'sync_external');
    const name = adapter && adapter.name;
    if (typeof name !== 'string' || !ID_RE.test(name)) throw new PermitConflictError('adapter needs a valid name');
    let timer;
    try {
      const rows = await Promise.race([
        Promise.resolve().then(() => adapter.fetch()),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new PermitConflictError('source timed out', 'timeout')), cfg.sourceTimeoutMs);
        }),
      ]);
      if (!Array.isArray(rows)) throw new PermitConflictError('adapter returned a non-array', 'bad_source_data');
      const staged = [];
      rows.forEach((raw, index) => {
        try {
          const v = validatePermit(raw, { orgId: name }, { allowPast: true });
          staged.push(v);
        } catch (e) {
          staged.push({ error: e.code || 'error', index });
        }
      });
      // Replace this source's previous plans only after the new batch parsed.
      for (const r of [...records.values()]) {
        if (r.source && r.source.system === name) {
          grid.remove(r.id);
          records.delete(r.id);
        }
      }
      let accepted = 0;
      const fetchedAtMs = nowMs();
      for (const v of staged) {
        if (v.error) continue;
        seq += 1;
        insert({
          ...v, kind: 'planned_work', id: `XP-${String(seq).padStart(5, '0')}`, state: 'approved', applicantOrgId: name, submittedBy: name,
          submittedAtMs: fetchedAtMs, revision: 1, history: [], source: { system: name, fetchedAtMs },
        });
        accepted += 1;
      }
      sources.set(name, { ok: true, lastGoodAtMs: fetchedAtMs, errorCode: null });
      record(actor, 'sync_external', name, { accepted, rejected: staged.length - accepted });
      return { source: name, ok: true, accepted, rejected: staged.length - accepted };
    } catch (e) {
      const prior = sources.get(name) || {};
      sources.set(name, { ...prior, ok: false, errorCode: e.code || 'source_error' });
      record(actor, 'sync_external', name, { code: e.code || 'source_error' }, 'error');
      return { source: name, ok: false, errorCode: e.code || 'source_error', servingLastGood: !!prior.lastGoodAtMs };
    } finally {
      clearTimeout(timer);
    }
  }

  function sourceStatus() {
    return [...sources.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([name, s]) => ({
      source: name,
      ok: s.ok,
      errorCode: s.errorCode,
      lastGoodAt: s.lastGoodAtMs ? iso(s.lastGoodAtMs) : null,
      stale: s.lastGoodAtMs ? nowMs() - s.lastGoodAtMs > cfg.staleDays * DAY_MS : true,
      degraded: !s.ok,
    }));
  }

  function exportAudit(actor) {
    need(actor, 'read_audit');
    return audit.map((e) => ({ ...e }));
  }

  return {
    config: cfg,
    submitPermit,
    amendPermit,
    cancelPermit,
    startReview,
    requestChanges,
    decide,
    markCompleted,
    registerPlannedWork,
    recordResurfacing,
    fileDispute,
    resolveDispute,
    getConflicts,
    suggestReschedule,
    listWard,
    publicNotices,
    exportReport,
    syncExternalPlans,
    sourceStatus,
    exportAudit,
    size: () => records.size,
    /** For tests: the candidate ids the grid returns versus a full scan. */
    _debugCandidates: (id) => [...grid.candidates(getRec(id))].sort(),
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
