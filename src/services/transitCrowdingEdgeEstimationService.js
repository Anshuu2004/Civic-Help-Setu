/**
 * Public transport crowding estimation from edge vision, without identity tracking (#2778).
 *
 * A pure, dependency-free, in-process core for the SERVER side of an edge design: a camera
 * device on an authorised transit feed counts people on the device, discards every frame and
 * sends only an aggregate count with quality metrics. This module accepts those aggregate
 * reports, rejects anything that could identify or track a person, turns counts into an
 * occupancy estimate with an uncertainty interval, and keeps a human override path.
 *
 * What it will not do, by construction:
 *   - accept frames, faces, embeddings, tracks, plates, per-person boxes or any identity field
 *   - register a feed for a prohibited purpose (face recognition, passenger tracking, fare
 *     enforcement, legal findings, fines, safety certification)
 *   - publish counts, camera ids or positions to the public (only a level band)
 *
 * Estimates are advisory planning information, never a safety certification or a finding.
 * Quality thresholds, bands and calibration defaults are SYNTHETIC placeholders; the operator
 * must set them from an evaluation on its own devices. No model is loaded or run here and no
 * OpenCV code is included: the device supplies a count and quality metrics.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService';

export const SCHEMA_VERSION = 'crowd-edge/1';
export const POLICY_VERSION = 'crowd-edge-policy/2026.12.08';

const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;

export class CrowdingError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'CrowdingError';
    this.code = code;
  }
}

export const PURPOSES = Object.freeze(['occupancy_planning', 'service_frequency_review', 'public_crowding_info']);
export const PROHIBITED_USES = Object.freeze(['face_recognition', 'passenger_tracking', 'identity_matching', 'fare_enforcement', 'legal_finding', 'fine', 'safety_certification', 'behaviour_scoring']);
export const LEVELS = Object.freeze(['light', 'busy', 'crowded', 'overcrowded']);
export const SLICE_ENUMS = Object.freeze({ lighting: ['day', 'dusk', 'night'], weather: ['clear', 'rain', 'fog'], cameraAngle: ['low', 'mid', 'high'], device: null });

export const DEFAULT_CONFIG = Object.freeze({
  windowMin: 10,
  maxReportAgeMin: 15,
  futureSkewMin: 2,
  minIntervalSec: 10,
  maxPlausibleCount: 500,
  minUsableReports: 1,
  outlierMads: 3,
  bands: Object.freeze({ busy: 0.5, crowded: 0.8, overcrowded: 1.0 }),
  quality: Object.freeze({ minBlurVariance: 60, minMeanLuma: 45, maxMeanLuma: 215, maxClippedFraction: 0.4, minShortSidePx: 480, maxOccludedFraction: 0.5 }),
  baseRelSd: 0.1,
  publicRoundMin: 5,
  retention: Object.freeze({ rawReportDays: 30, aggregateDays: 730, manualCountDays: 90 }),
  escalation: Object.freeze({ sustainedMin: 15, minConsecutive: 3, ackWithinMin: 30 }),
});

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CODE_RE = /^[a-z0-9_]{1,40}$/;
const REF_RE = /^[A-Za-z0-9_.-]{4,64}$/;
const HASH_RE = /^[a-f0-9]{64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;
const FORBIDDEN_RE = /face|embed|track|identit|plate|image|frame(?!Discarded)|bbox|box|pixel|landmark|biometric|person(?!Count)|passenger|name|phone|mobile|gait|photo|video|mac|imei/i;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round = (x, d = 3) => (x === null || x === undefined || !Number.isFinite(x) ? null : Number(x.toFixed(d)));
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const iso = (t) => new Date(t).toISOString();

export function parseUtc(value) {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 10) === value.slice(0, 10) ? t : null;
}

export function mergeConfig(o = {}) {
  const c = { ...DEFAULT_CONFIG, ...o, bands: { ...DEFAULT_CONFIG.bands, ...(o.bands || {}) }, quality: { ...DEFAULT_CONFIG.quality, ...(o.quality || {}) }, retention: { ...DEFAULT_CONFIG.retention, ...(o.retention || {}) }, escalation: { ...DEFAULT_CONFIG.escalation, ...(o.escalation || {}) } };
  for (const k of ['windowMin', 'maxReportAgeMin', 'futureSkewMin', 'minIntervalSec', 'maxPlausibleCount', 'outlierMads', 'baseRelSd', 'publicRoundMin']) {
    if (!isNum(c[k]) || c[k] < 0) throw new CrowdingError(`config.${k} must be a non-negative number`, 'invalid_config');
  }
  if (!Number.isInteger(c.minUsableReports) || c.minUsableReports < 1) throw new CrowdingError('config.minUsableReports must be a positive integer', 'invalid_config');
  if (c.windowMin < 1 || c.windowMin > 120) throw new CrowdingError('config.windowMin must be 1..120', 'invalid_config');
  if (!(c.bands.busy > 0 && c.bands.busy < c.bands.crowded && c.bands.crowded < c.bands.overcrowded)) throw new CrowdingError('config.bands must increase', 'invalid_config');
  if (c.publicRoundMin < 1) throw new CrowdingError('config.publicRoundMin must be at least 1', 'invalid_config');
  return Object.freeze(c);
}

// ---------------------------------------------------------------------------
// Roles and audit
// ---------------------------------------------------------------------------

export const ROLES = Object.freeze(['public', 'edge_device', 'operator', 'transit_analyst', 'field_observer', 'privacy_officer', 'auditor', 'admin']);
const PERMISSIONS = Object.freeze({
  public: ['view_public'],
  edge_device: ['submit_report'],
  operator: ['view_public', 'view_estimates', 'set_mode', 'acknowledge_escalation'],
  transit_analyst: ['view_public', 'view_estimates', 'run_evaluation', 'export_report'],
  field_observer: ['view_public', 'submit_manual_count'],
  privacy_officer: ['view_public', 'view_estimates', 'revoke_feed', 'view_audit'],
  auditor: ['view_public', 'view_audit'],
  admin: ['view_public', 'register_feed', 'revoke_feed', 'configure', 'view_audit'],
});
export function can(role, action) {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, role) && PERMISSIONS[role].includes(action);
}
function requireRole(role, action) {
  if (!can(role, action)) throw new CrowdingError(`role ${String(role)} may not ${action}`, 'forbidden');
}

export const GENESIS = '0'.repeat(64);

export function createAuditLog({ now = () => new Date().toISOString(), salt = 'crowd-edge-audit' } = {}) {
  const entries = [];
  const pseudo = (id) => sha256Hex(`${salt}|${String(id)}`).slice(0, 16);
  return {
    pseudonym: pseudo,
    append({ action, role, actorId, subject = null, codes = [] }) {
      if (!CODE_RE.test(String(action))) throw new CrowdingError('bad action code', 'invalid_input');
      if (codes.some((c) => !CODE_RE.test(String(c)))) throw new CrowdingError('bad reason code', 'invalid_input');
      const body = { seq: entries.length + 1, at: now(), action, role, actor: pseudo(actorId), subject, codes: [...codes] };
      const prev = entries.length ? entries[entries.length - 1].hash : GENESIS;
      const e = { ...body, prev, hash: sha256Hex(prev + canonicalStringify(body)) };
      entries.push(e);
      return e;
    },
    entries: () => entries.map((e) => ({ ...e })),
    verify: () => verifyAuditChain(entries),
  };
}

export function verifyAuditChain(entries) {
  let prev = GENESIS;
  for (let i = 0; i < entries.length; i += 1) {
    const { prev: p, hash, ...body } = entries[i];
    if (p !== prev || sha256Hex(prev + canonicalStringify(body)) !== hash || body.seq !== i + 1) return { ok: false, brokenAt: i + 1 };
    prev = hash;
  }
  return { ok: true, brokenAt: null };
}

// ---------------------------------------------------------------------------
// Feed registry: authorised feeds only, allowed purposes only
// ---------------------------------------------------------------------------

/** Validate a feed registration. Returns { ok, codes, feed }. */
export function validateFeed(raw, { now = Date.now() } = {}) {
  const codes = [];
  const allowed = ['feedId', 'kind', 'assetId', 'operatorRef', 'authorisationRef', 'authorisedUntil', 'purposes', 'capacity', 'modelVersion', 'attestationHash', 'tiltRangeDeg'];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, codes: ['not_an_object'], feed: null };
  for (const k of Object.keys(raw)) if (!allowed.includes(k)) codes.push(FORBIDDEN_RE.test(k) ? 'forbidden_content' : 'unknown_field');
  for (const k of allowed.filter((x) => x !== 'tiltRangeDeg')) if (raw[k] === undefined || raw[k] === null) codes.push(`missing_${k}`);
  if (codes.length) return { ok: false, codes: [...new Set(codes)], feed: null };
  if (!ID_RE.test(raw.feedId)) codes.push('bad_feedId');
  if (!ID_RE.test(raw.assetId)) codes.push('bad_assetId');
  if (!['stop', 'vehicle'].includes(raw.kind)) codes.push('bad_kind');
  if (typeof raw.operatorRef !== 'string' || !REF_RE.test(raw.operatorRef)) codes.push('bad_operatorRef');
  if (typeof raw.authorisationRef !== 'string' || !REF_RE.test(raw.authorisationRef)) codes.push('bad_authorisationRef');
  const until = parseUtc(raw.authorisedUntil);
  if (until === null) codes.push('bad_authorisedUntil'); else if (until <= now) codes.push('authorisation_expired');
  if (!Array.isArray(raw.purposes) || raw.purposes.length === 0) codes.push('bad_purposes');
  else {
    if (raw.purposes.some((p) => PROHIBITED_USES.includes(p))) codes.push('prohibited_purpose');
    else if (raw.purposes.some((p) => !PURPOSES.includes(p))) codes.push('unknown_purpose');
  }
  const cap = raw.capacity;
  if (!cap || !Number.isInteger(cap.seated) || !Number.isInteger(cap.standing) || cap.seated < 0 || cap.standing < 0 || cap.seated + cap.standing < 1 || cap.seated + cap.standing > 500) codes.push('bad_capacity');
  if (typeof raw.modelVersion !== 'string' || !/^[A-Za-z0-9_.-]{1,40}$/.test(raw.modelVersion)) codes.push('bad_modelVersion');
  if (typeof raw.attestationHash !== 'string' || !HASH_RE.test(raw.attestationHash)) codes.push('bad_attestationHash');
  let tilt = [10, 60];
  if (raw.tiltRangeDeg !== undefined) {
    if (!Array.isArray(raw.tiltRangeDeg) || raw.tiltRangeDeg.length !== 2 || !raw.tiltRangeDeg.every(isNum) || raw.tiltRangeDeg[0] >= raw.tiltRangeDeg[1]) codes.push('bad_tiltRangeDeg');
    else tilt = raw.tiltRangeDeg;
  }
  if (codes.length) return { ok: false, codes: [...new Set(codes)], feed: null };
  return { ok: true, codes: [], feed: { ...raw, purposes: [...raw.purposes], capacity: { seated: cap.seated, standing: cap.standing, total: cap.seated + cap.standing }, authorisedUntilMs: until, tiltRangeDeg: tilt, mode: 'edge', revoked: false } };
}

export function createFeedRegistry(audit, { now = () => Date.now() } = {}) {
  const feeds = new Map();
  return {
    register(raw, { actorId, role }) {
      requireRole(role, 'register_feed');
      const v = validateFeed(raw, { now: now() });
      if (!v.ok) throw new CrowdingError(`feed rejected: ${v.codes.join(',')}`, v.codes.includes('prohibited_purpose') ? 'prohibited_purpose' : 'invalid_input');
      if (feeds.has(v.feed.feedId)) throw new CrowdingError('feed already registered', 'conflict');
      feeds.set(v.feed.feedId, v.feed);
      audit.append({ action: 'feed_registered', role, actorId, subject: v.feed.feedId, codes: v.feed.purposes });
      return { ...v.feed };
    },
    revoke(feedId, { reasonCode, actorId, role }) {
      requireRole(role, 'revoke_feed');
      const f = feeds.get(feedId);
      if (!f) throw new CrowdingError('unknown feed', 'not_found');
      if (!CODE_RE.test(String(reasonCode))) throw new CrowdingError('a reason code is required', 'invalid_input');
      f.revoked = true;
      audit.append({ action: 'feed_revoked', role, actorId, subject: feedId, codes: [reasonCode] });
      return { feedId, revoked: true };
    },
    setMode(feedId, mode, { reasonCode, actorId, role }) {
      requireRole(role, 'set_mode');
      const f = feeds.get(feedId);
      if (!f) throw new CrowdingError('unknown feed', 'not_found');
      if (!['edge', 'manual'].includes(mode)) throw new CrowdingError('bad mode', 'invalid_input');
      if (!CODE_RE.test(String(reasonCode))) throw new CrowdingError('a reason code is required', 'invalid_input');
      f.mode = mode;
      audit.append({ action: `mode_${mode}`, role, actorId, subject: feedId, codes: [reasonCode] });
      return { feedId, mode };
    },
    get: (feedId) => (feeds.has(feedId) ? { ...feeds.get(feedId) } : null),
    list: () => [...feeds.values()].map((f) => ({ ...f })),
  };
}

// ---------------------------------------------------------------------------
// Edge report validation and quality
// ---------------------------------------------------------------------------

const REPORT_KEYS = ['reportId', 'feedId', 'capturedAt', 'personCount', 'modelVersion', 'modelConfidence', 'quality', 'slice', 'frameDiscarded', 'attestation'];
const QUALITY_KEYS = ['blurVariance', 'meanLuma', 'underexposedFraction', 'overexposedFraction', 'widthPx', 'heightPx', 'tiltDeg', 'occludedFraction'];
const SLICE_KEYS = ['lighting', 'weather', 'cameraAngle', 'device'];

/**
 * Validate one aggregate report from an edge device. Anything beyond the whitelist is rejected,
 * and keys that look like identity, tracking or image content are reported as forbidden_content.
 */
export function validateEdgeReport(raw, feed, { now = Date.now(), config = DEFAULT_CONFIG } = {}) {
  const cfg = mergeConfig(config);
  const codes = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, codes: ['not_an_object'], record: null };
  const scan = (obj, allowed) => {
    for (const k of Object.keys(obj)) if (!allowed.includes(k)) codes.push(FORBIDDEN_RE.test(k) ? 'forbidden_content' : 'unknown_field');
  };
  scan(raw, REPORT_KEYS);
  if (raw.quality && typeof raw.quality === 'object' && !Array.isArray(raw.quality)) scan(raw.quality, QUALITY_KEYS);
  if (raw.slice && typeof raw.slice === 'object' && !Array.isArray(raw.slice)) scan(raw.slice, SLICE_KEYS);
  for (const k of REPORT_KEYS) if (raw[k] === undefined || raw[k] === null) codes.push(`missing_${k}`);
  if (codes.length) return { ok: false, codes: [...new Set(codes)], record: null };

  if (!feed) return { ok: false, codes: ['unknown_feed'], record: null };
  if (feed.revoked) codes.push('feed_revoked');
  if (feed.authorisedUntilMs <= now) codes.push('authorisation_expired');
  if (feed.mode === 'manual') codes.push('feed_in_manual_mode');
  if (typeof raw.reportId !== 'string' || !ID_RE.test(raw.reportId)) codes.push('bad_reportId');
  if (raw.feedId !== feed.feedId) codes.push('feed_mismatch');
  const t = parseUtc(raw.capturedAt);
  if (t === null) codes.push('bad_capturedAt');
  else if (t > now + cfg.futureSkewMin * MIN) codes.push('in_the_future');
  else if (t < now - cfg.maxReportAgeMin * MIN * 4) codes.push('too_old');
  if (!Number.isInteger(raw.personCount) || raw.personCount < 0 || raw.personCount > cfg.maxPlausibleCount) codes.push('bad_personCount');
  if (raw.modelVersion !== feed.modelVersion) codes.push('model_version_mismatch');
  if (raw.attestation !== feed.attestationHash) codes.push('attestation_mismatch');
  if (raw.frameDiscarded !== true) codes.push('frames_not_discarded');
  if (!isNum(raw.modelConfidence) || raw.modelConfidence < 0 || raw.modelConfidence > 1) codes.push('bad_modelConfidence');
  const q = raw.quality;
  for (const k of QUALITY_KEYS) if (!isNum(q[k])) codes.push(`bad_quality_${k}`);
  if (isNum(q.underexposedFraction) && (q.underexposedFraction < 0 || q.underexposedFraction > 1)) codes.push('bad_quality_underexposedFraction');
  if (isNum(q.overexposedFraction) && (q.overexposedFraction < 0 || q.overexposedFraction > 1)) codes.push('bad_quality_overexposedFraction');
  if (isNum(q.occludedFraction) && (q.occludedFraction < 0 || q.occludedFraction > 1)) codes.push('bad_quality_occludedFraction');
  const s = raw.slice;
  for (const k of ['lighting', 'weather', 'cameraAngle']) if (!SLICE_ENUMS[k].includes(s[k])) codes.push(`bad_slice_${k}`);
  if (typeof s.device !== 'string' || !ID_RE.test(s.device)) codes.push('bad_slice_device');
  if (codes.length) return { ok: false, codes: [...new Set(codes)], record: null };
  return {
    ok: true, codes: [],
    record: { reportId: raw.reportId, feedId: raw.feedId, t, personCount: raw.personCount, modelConfidence: raw.modelConfidence, quality: { ...q }, slice: { lighting: s.lighting, weather: s.weather, cameraAngle: s.cameraAngle, device: s.device } },
  };
}

/** Accept a batch, dropping invalid, duplicate and too-frequent reports (flood protection). */
export function ingestReports(rawList, feed, { now = Date.now(), config = DEFAULT_CONFIG, audit = null } = {}) {
  const cfg = mergeConfig(config);
  const accepted = [];
  const rejected = [];
  const seen = new Set();
  let lastT = null;
  for (const raw of Array.isArray(rawList) ? rawList : []) {
    const v = validateEdgeReport(raw, feed, { now, config: cfg });
    const id = raw && typeof raw.reportId === 'string' && ID_RE.test(raw.reportId) ? raw.reportId : null;
    if (!v.ok) { rejected.push({ id, codes: v.codes }); continue; }
    if (seen.has(v.record.reportId)) { rejected.push({ id, codes: ['duplicate_report'] }); continue; }
    if (lastT !== null && Math.abs(v.record.t - lastT) < cfg.minIntervalSec * 1000) { rejected.push({ id, codes: ['too_frequent'] }); continue; }
    seen.add(v.record.reportId);
    lastT = v.record.t;
    accepted.push(v.record);
  }
  if (audit && rejected.some((r) => r.codes.includes('forbidden_content'))) {
    audit.append({ action: 'forbidden_content_rejected', role: 'edge_device', actorId: feed ? feed.feedId : 'unknown', subject: feed ? feed.feedId : null, codes: ['forbidden_content'] });
  }
  return { accepted, rejected };
}

/** Quality verdict plus capture guidance for the installer. Pure over device-supplied metrics. */
export function assessQuality(q, feed = null, thresholds = DEFAULT_CONFIG.quality) {
  const t = { ...DEFAULT_CONFIG.quality, ...thresholds };
  const flags = [];
  const guidance = [];
  const short = Math.min(q.widthPx, q.heightPx);
  if (q.occludedFraction > t.maxOccludedFraction) { flags.push('lens_blocked'); guidance.push('clean_or_unblock_lens'); }
  if (q.blurVariance < t.minBlurVariance) { flags.push('blurry'); guidance.push('refocus_or_stabilise_mount'); }
  if (q.meanLuma < t.minMeanLuma || q.underexposedFraction > t.maxClippedFraction) { flags.push('too_dark'); guidance.push('add_lighting_or_enable_night_mode'); }
  if (q.meanLuma > t.maxMeanLuma || q.overexposedFraction > t.maxClippedFraction) { flags.push('too_bright'); guidance.push('shade_lens_or_reduce_glare'); }
  if (short < t.minShortSidePx) { flags.push('low_resolution'); guidance.push('raise_capture_resolution'); }
  if (feed && (q.tiltDeg < feed.tiltRangeDeg[0] || q.tiltDeg > feed.tiltRangeDeg[1])) { flags.push('angle_out_of_range'); guidance.push('adjust_camera_tilt'); }
  const score = clamp(1 - flags.length * 0.25, 0, 1);
  return { usable: flags.length === 0, score: round(score, 2), flags, guidance: [...new Set(guidance)] };
}

// ---------------------------------------------------------------------------
// Calibration, estimation and levels
// ---------------------------------------------------------------------------

export const DEFAULT_CALIBRATION = Object.freeze({
  // SYNTHETIC placeholder effects. Replace with fitCalibration() output from a real evaluation.
  slices: Object.freeze({ 'lighting:night': { bias: 1, relSd: 0.15 }, 'lighting:dusk': { bias: 1, relSd: 0.08 }, 'weather:rain': { bias: 1, relSd: 0.12 }, 'weather:fog': { bias: 1, relSd: 0.2 }, 'cameraAngle:low': { bias: 1, relSd: 0.1 } }),
});

function calibrationFor(slice, table, baseRelSd) {
  let bias = 1; let v = baseRelSd * baseRelSd;
  for (const dim of ['lighting', 'weather', 'cameraAngle']) {
    const e = (table.slices || {})[`${dim}:${slice[dim]}`];
    if (e) { bias *= e.bias; v += e.relSd * e.relSd; }
  }
  return { bias, relSd: Math.sqrt(v) };
}

export function levelFor(ratio, bands = DEFAULT_CONFIG.bands) {
  if (!isNum(ratio) || ratio < 0) return null;
  return ratio >= bands.overcrowded ? 'overcrowded' : ratio >= bands.crowded ? 'crowded' : ratio >= bands.busy ? 'busy' : 'light';
}

/**
 * Estimate occupancy for a feed. Uses usable reports in the window, applies the slice
 * calibration, drops outliers by MAD, and gives an interval and a level range. If the interval
 * crosses a band edge the level is "uncertain" and both ends are shown. A newer human count
 * overrides the edge estimate and says so; the edge value stays visible.
 */
export function estimateOccupancy({ reports, feed, now = Date.now(), config = DEFAULT_CONFIG, calibration = DEFAULT_CALIBRATION, manualCounts = [] }) {
  const cfg = mergeConfig(config);
  if (!feed) throw new CrowdingError('feed is required', 'invalid_input');
  const base = { schemaVersion: SCHEMA_VERSION, policyVersion: POLICY_VERSION, feedId: feed.feedId, assetId: feed.assetId, asOf: iso(now), capacity: feed.capacity.total, advisory: { advisoryOnly: true, safetyCertification: false, text: 'Planning information from aggregate counts. Not a safety certification, a legal finding or a basis for a fine.' } };
  const inWindow = (reports || []).filter((r) => r.feedId === feed.feedId && r.t <= now && r.t >= now - cfg.windowMin * MIN);
  const assessed = inWindow.map((r) => ({ r, q: assessQuality(r.quality, feed, cfg.quality) }));
  const usable = assessed.filter((a) => a.q.usable);
  const droppedQuality = assessed.length - usable.length;
  const lastEdge = (reports || []).filter((r) => r.feedId === feed.feedId && r.t <= now).reduce((m, r) => Math.max(m, r.t), 0);
  const freshness = lastEdge ? { state: now - lastEdge <= cfg.maxReportAgeMin * MIN ? 'fresh' : 'stale', lastAt: iso(lastEdge), ageMin: round((now - lastEdge) / MIN, 1) } : { state: 'missing', lastAt: null, ageMin: null };

  let edge = null;
  if (feed.mode !== 'manual' && !feed.revoked && usable.length >= cfg.minUsableReports) {
    const adj = usable.map(({ r }) => { const c = calibrationFor(r.slice, calibration, cfg.baseRelSd); return { v: r.personCount * c.bias, relSd: c.relSd }; });
    let kept = adj;
    if (adj.length >= 4) {
      const m = median(adj.map((a) => a.v));
      const mad = median(adj.map((a) => Math.abs(a.v - m))) * 1.4826;
      kept = adj.filter((a) => Math.abs(a.v - m) <= cfg.outlierMads * Math.max(mad, 1));
    }
    const est = median(kept.map((a) => a.v));
    const relSd = Math.sqrt(kept.reduce((s, a) => s + a.relSd * a.relSd, 0) / kept.length);
    const half = 1.96 * est * relSd / Math.sqrt(Math.min(kept.length, 3)) + 1;
    const lo = Math.max(0, est - half); const hi = est + half;
    const total = feed.capacity.total;
    const lLo = levelFor(lo / total, cfg.bands); const lHi = levelFor(hi / total, cfg.bands);
    edge = { count: round(est, 1), interval: [round(lo, 1), round(hi, 1)], ratio: round(est / total, 3), ratioInterval: [round(lo / total, 3), round(hi / total, 3)], level: lLo === lHi ? lLo : 'uncertain', levelRange: [lLo, lHi], reportsUsed: kept.length, outliersDropped: adj.length - kept.length, relativeSd: round(relSd, 3) };
  }

  const manual = (manualCounts || []).filter((m) => m.feedId === feed.feedId && m.t <= now && now - m.t <= cfg.maxReportAgeMin * MIN).sort((a, b) => b.t - a.t)[0] || null;
  let chosen = null;
  if (manual && (!edge || manual.t >= lastEdge || feed.mode === 'manual')) {
    const total = feed.capacity.total;
    const lo = Math.max(0, manual.count - 1); const hi = manual.count + 1;
    const lLo = levelFor(lo / total, cfg.bands); const lHi = levelFor(hi / total, cfg.bands);
    chosen = { source: 'manual', count: manual.count, interval: [lo, hi], ratio: round(manual.count / total, 3), level: lLo === lHi ? lLo : 'uncertain', levelRange: [lLo, lHi], countedAt: iso(manual.t), overridesEdge: Boolean(edge) };
  } else if (edge) chosen = { source: 'edge', ...edge };

  if (!chosen) {
    return { ...base, status: 'no_estimate', reason: feed.revoked ? 'feed_revoked' : feed.mode === 'manual' ? 'manual_mode_no_recent_count' : inWindow.length === 0 ? 'no_recent_reports' : 'no_usable_reports', level: 'unknown', source: 'none', freshness, edge: null, qualityDropped: droppedQuality, nextStep: 'send_field_observer_for_manual_count' };
  }
  return { ...base, status: 'estimated', level: chosen.level, source: chosen.source, estimate: chosen, edge, freshness, qualityDropped: droppedQuality, nextStep: 'none' };
}

// ---------------------------------------------------------------------------
// Manual counts, escalation, public view
// ---------------------------------------------------------------------------

/** A field observer's count. Counts only; no notes or names. */
export function recordManualCount(feed, { count, countedAt, actorId, role }, audit, { now = Date.now() } = {}) {
  requireRole(role, 'submit_manual_count');
  if (!Number.isInteger(count) || count < 0 || count > 500) throw new CrowdingError('bad count', 'invalid_input');
  const t = parseUtc(countedAt);
  if (t === null || t > now + 2 * MIN) throw new CrowdingError('bad countedAt', 'invalid_input');
  audit.append({ action: 'manual_count', role, actorId, subject: feed.feedId, codes: [] });
  return { feedId: feed.feedId, t, count, by: audit.pseudonym(actorId) };
}

/** Raise an advisory escalation when overcrowding is sustained. A human must acknowledge. */
export function createEscalationDesk(audit, { config = DEFAULT_CONFIG } = {}) {
  const cfg = mergeConfig(config);
  const items = [];
  return {
    evaluate(feedId, history, now = Date.now()) {
      const recent = [...history].filter((h) => h.t <= now).sort((a, b) => a.t - b.t).slice(-cfg.escalation.minConsecutive);
      const sustained = recent.length >= cfg.escalation.minConsecutive && recent.every((h) => h.level === 'overcrowded') && recent[recent.length - 1].t - recent[0].t >= cfg.escalation.sustainedMin * MIN;
      if (!sustained || items.some((i) => i.feedId === feedId && i.status !== 'acknowledged')) return null;
      const item = { id: `esc-${items.length + 1}`, feedId, raisedAt: iso(now), status: 'open', to: 'transit_control', level: 'overcrowded', ack: null, text: 'Sustained crowding estimate. Advisory only: consider service frequency or staffing. This is not a safety finding.' };
      items.push(item);
      audit.append({ action: 'escalation_raised', role: 'operator', actorId: 'system', subject: feedId, codes: ['sustained_overcrowding'] });
      return { ...item };
    },
    acknowledge(id, { actorId, role, reasonCode }, now = Date.now()) {
      requireRole(role, 'acknowledge_escalation');
      const item = items.find((i) => i.id === id);
      if (!item) throw new CrowdingError('unknown escalation', 'not_found');
      if (item.status === 'acknowledged') throw new CrowdingError('already acknowledged', 'conflict');
      if (!CODE_RE.test(String(reasonCode))) throw new CrowdingError('a reason code is required', 'invalid_input');
      item.status = 'acknowledged'; item.ack = { by: audit.pseudonym(actorId), at: iso(now), reasonCode };
      audit.append({ action: 'escalation_acknowledged', role, actorId, subject: item.feedId, codes: [reasonCode] });
      return { ...item };
    },
    sweep(now = Date.now()) {
      let n = 0;
      for (const i of items) {
        if (i.status === 'open' && now - Date.parse(i.raisedAt) > cfg.escalation.ackWithinMin * MIN) { i.status = 'escalated_to_supervisor'; n += 1; audit.append({ action: 'escalation_unacknowledged', role: 'operator', actorId: 'system', subject: i.feedId, codes: ['ack_overdue'] }); }
      }
      return n;
    },
    list: () => items.map((i) => ({ ...i })),
  };
}

/** Public view: a level band only. No counts, feed ids, device data or exact times. */
export function publicView(estimate, { config = DEFAULT_CONFIG } = {}) {
  const cfg = mergeConfig(config);
  const step = cfg.publicRoundMin * MIN;
  const at = Math.floor(Date.parse(estimate.asOf) / step) * step;
  const level = estimate.status === 'estimated' ? estimate.level : 'unknown';
  const range = estimate.status === 'estimated' ? estimate.estimate.levelRange : [];
  return {
    assetId: estimate.assetId, level, levelRange: level === 'uncertain' ? range : [], updatedAt: iso(at).replace(/:\d{2}\.\d{3}Z$/, ':00Z'),
    basis: estimate.source === 'manual' ? 'staff count' : estimate.source === 'edge' ? 'aggregate sensor count' : 'none', freshness: estimate.freshness.state === 'fresh' ? 'current' : 'out of date',
    notice: 'Estimated crowding for planning. It can be wrong. No images or personal data are collected or kept.',
  };
}

export function describeForScreenReader(view) {
  const words = { light: 'light', busy: 'busy', crowded: 'crowded', overcrowded: 'over capacity', uncertain: `between ${view.levelRange[0]} and ${view.levelRange[1]}`, unknown: 'not available' };
  return { lang: 'en', text: `Stop or vehicle ${view.assetId}: crowding ${words[view.level]}, ${view.freshness}, updated ${view.updatedAt}. ${view.notice}` };
}

// ---------------------------------------------------------------------------
// Evaluation: robustness by slice, calibration fitting, baseline comparison
// ---------------------------------------------------------------------------

export function wilson(k, n, z = 1.96) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || n <= 0 || k < 0 || k > n) return null;
  const p = k / n; const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [round(Math.max(0, c - h)), round(Math.min(1, c + h))];
}

export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const relErr = (s) => Math.abs(s.estimate - s.truth) / Math.max(s.truth, 1);

function sliceStats(list) {
  const n = list.length;
  const within = list.filter((s) => relErr(s) <= 0.2).length;
  return { n, mae: round(list.reduce((a, s) => a + Math.abs(s.estimate - s.truth), 0) / n, 2), mape: round(list.reduce((a, s) => a + relErr(s), 0) / n), bias: round(list.reduce((a, s) => a + (s.estimate - s.truth) / Math.max(s.truth, 1), 0) / n), within20: round(within / n), within20Ci: wilson(within, n) };
}

/**
 * Robustness by lighting, weather, camera angle and device. Samples are { truth, estimate, slice }
 * where truth is a human count. A slice passes only with enough samples and an acceptable error;
 * the gate also needs a small gap between best and worst slice. Compared with a baseline that
 * predicts the mean truth, with a seeded bootstrap interval on the MAE difference.
 */
export function evaluateRobustness(samples, { minSlice = 20, maxMape = 0.25, maxGap = 0.15, bootstrap = 300, seed = 5 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) throw new CrowdingError('samples are required', 'invalid_input');
  const dims = {};
  for (const dim of ['lighting', 'weather', 'cameraAngle', 'device']) {
    const values = [...new Set(samples.map((s) => s.slice[dim]))].sort();
    dims[dim] = Object.fromEntries(values.map((v) => {
      const st = sliceStats(samples.filter((s) => s.slice[dim] === v));
      return [v, { ...st, enough: st.n >= minSlice, pass: st.n >= minSlice && st.mape <= maxMape }];
    }));
  }
  const evaluated = Object.values(dims).flatMap((d) => Object.values(d)).filter((s) => s.enough);
  const gap = evaluated.length ? round(Math.max(...evaluated.map((s) => s.mape)) - Math.min(...evaluated.map((s) => s.mape))) : null;
  const missing = Object.entries(SLICE_ENUMS).filter(([, vals]) => vals).flatMap(([dim, vals]) => vals.filter((v) => !dims[dim][v] || !dims[dim][v].enough).map((v) => `${dim}:${v}`));
  const failing = Object.entries(dims).flatMap(([dim, d]) => Object.entries(d).filter(([, s]) => s.enough && !s.pass).map(([v]) => `${dim}:${v}`));
  const mean = samples.reduce((a, s) => a + s.truth, 0) / samples.length;
  const mae = (list, f) => list.reduce((a, s) => a + Math.abs(f(s) - s.truth), 0) / list.length;
  const rnd = seededRandom(seed);
  const diffs = [];
  for (let i = 0; i < bootstrap; i += 1) {
    const re = samples.map(() => samples[Math.floor(rnd() * samples.length)]);
    diffs.push(mae(re, () => mean) - mae(re, (s) => s.estimate));
  }
  diffs.sort((a, b) => a - b);
  const ci = [round(diffs[Math.floor(0.025 * (bootstrap - 1))], 2), round(diffs[Math.ceil(0.975 * (bootstrap - 1))], 2)];
  return {
    n: samples.length, overall: sliceStats(samples), dims, gap, missingSlices: missing, failingSlices: failing,
    gate: { passes: failing.length === 0 && missing.length === 0 && gap !== null && gap <= maxGap, maxMape, maxGap, minSlice },
    baseline: { name: 'constant_mean_count', mae: round(mae(samples, () => mean), 2), maeAdvantageOfEstimator: { value: round(mae(samples, () => mean) - mae(samples, (s) => s.estimate), 2), ci95: ci, bootstrap, seed } },
    caveat: 'Counts compared with human counts on the supplied sample only; not evidence for other cameras, sites or conditions.',
  };
}

/** Fit per-slice bias and relative spread from human-counted samples. Slices with too few samples are listed, not guessed. */
export function fitCalibration(samples, { minN = 20 } = {}) {
  const slices = {}; const insufficient = [];
  for (const dim of ['lighting', 'weather', 'cameraAngle']) {
    for (const v of [...new Set(samples.map((s) => s.slice[dim]))].sort()) {
      const list = samples.filter((s) => s.slice[dim] === v);
      if (list.length < minN) { insufficient.push(`${dim}:${v}`); continue; }
      const sumE = list.reduce((a, s) => a + s.estimate, 0);
      const bias = sumE > 0 ? list.reduce((a, s) => a + s.truth, 0) / sumE : 1;
      const resid = list.map((s) => (s.truth - s.estimate * bias) / Math.max(s.truth, 1));
      const m = resid.reduce((a, b) => a + b, 0) / resid.length;
      const sd = Math.sqrt(resid.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, resid.length - 1));
      slices[`${dim}:${v}`] = { bias: round(bias, 3), relSd: round(sd, 3), n: list.length };
    }
  }
  return { slices, insufficient };
}

// ---------------------------------------------------------------------------
// Retention
// ---------------------------------------------------------------------------

/** Old raw reports become hourly aggregates; old aggregates and manual counts are dropped. */
export function sweepRetention({ reports = [], aggregates = [], manualCounts = [] }, now = Date.now(), config = DEFAULT_CONFIG) {
  const r = mergeConfig(config).retention;
  const keepReports = []; const buckets = new Map();
  for (const x of reports) {
    if (now - x.t <= r.rawReportDays * DAY) { keepReports.push(x); continue; }
    const hour = Math.floor(x.t / HOUR) * HOUR;
    const k = `${x.feedId}|${hour}`;
    const b = buckets.get(k) || { feedId: x.feedId, hour: iso(hour), counts: [] };
    b.counts.push(x.personCount); buckets.set(k, b);
  }
  const newAgg = [...buckets.values()].map((b) => ({ feedId: b.feedId, hour: b.hour, medianCount: median(b.counts), reports: b.counts.length }));
  const keepAgg = [...aggregates, ...newAgg].filter((a) => now - Date.parse(a.hour) <= r.aggregateDays * DAY);
  return { reports: keepReports, aggregates: keepAgg, manualCounts: manualCounts.filter((m) => now - m.t <= r.manualCountDays * DAY), aggregatedReports: reports.length - keepReports.length };
}
