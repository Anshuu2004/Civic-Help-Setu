/**
 * Public tap uptime and water-quality complaint correlation (#2776).
 *
 * A pure, dependency-free, in-process analytics core. It takes ward-level tap outage
 * reports, water-quality complaints, optional sensor readings and official sample
 * outcomes, and produces ADVISORY ward findings: which wards show a pattern worth an
 * official sample. It never declares water safe or unsafe, never issues a safety notice
 * and never denies or limits a service. Official sampling and a named human decide.
 *
 * Sections
 *   1. Strict schemas, validation, quarantine of bad records, de-duplication
 *   2. Uptime maths (interval union per asset) and daily series
 *   3. Configurable deterministic rules R1..R3 with explanations
 *   4. Correlation with an uncertainty interval, heuristic confidence, freshness
 *   5. Evaluation against a naive baseline (Wilson intervals, seeded bootstrap)
 *   6. Roles, hash-chained audit trail, manual overrides, correction desk
 *   7. Reports (public vs officer, small-cell suppression), CSV export, text for screen readers
 *   8. Feed loading with timeout and last-known-good fallback
 *
 * Nothing here stores data, calls a network or loads a model. Limits in DEFAULT_CONFIG are
 * SYNTHETIC PLACEHOLDERS for tests; an operator must set values from the applicable
 * official standard and local policy. Complaints are accepted only as enumerated codes
 * with an opaque reporter key: free text, names, phones and addresses are rejected.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService';

export const SCHEMA_VERSION = 'tap-quality-corr/1';
export const RULE_VERSION = 'tap-quality-rules/2026.12.08';
export const MODEL_NOTE = 'Deterministic rules plus rank correlation. No learned model is included.';

const HOUR = 3600000;
const DAY = 86400000;

export class CorrelationError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'CorrelationError';
    this.code = code;
  }
}

export const OUTAGE_SOURCES = Object.freeze(['citizen', 'utility', 'sensor']);
export const COMPLAINT_CATEGORIES = Object.freeze(['taste_odour', 'colour', 'turbidity', 'sediment', 'suspected_contamination']);
export const SENSOR_STATUSES = Object.freeze(['ok', 'faulty', 'uncalibrated']);
export const SAMPLE_OUTCOMES = Object.freeze(['pass', 'fail', 'pending']);

/** SYNTHETIC placeholder limits and plausible physical ranges per sensor parameter. */
export const PARAMETERS = Object.freeze({
  turbidity: Object.freeze({ unit: 'NTU', physMin: 0, physMax: 1000, max: 5 }),
  residual_chlorine: Object.freeze({ unit: 'mg/L', physMin: 0, physMax: 20, min: 0.2, max: 2 }),
  ph: Object.freeze({ unit: 'pH', physMin: 0, physMax: 14, min: 6.5, max: 8.5 }),
});

export const DEFAULT_CONFIG = Object.freeze({
  windowDays: 14,
  recentDays: 3,
  maxRecordAgeDays: 60,
  futureSkewMin: 5,
  outageMinHours: 2,
  lagHours: 48,
  minDistinctReporters: 3,
  surgeRatio: 2,
  surgeBaselineFloor: 0.5,
  minBaselineDays: 3,
  minExceedReadings: 3,
  minExceedingAssets: 1,
  sensorFreshHours: 24,
  correlationLagDays: 1,
  minCorrelationDays: 6,
  freshnessHours: Object.freeze({ outages: 48, complaints: 48, readings: 6 }),
  publicMinCell: 5,
});

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const WARD_RE = /^[A-Za-z0-9_-]{1,32}$/;
const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
const CODE_RE = /^[a-z0-9_]{1,40}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;

const SCHEMAS = Object.freeze({
  outage: { required: ['id', 'wardId', 'assetId', 'startedAt', 'source'], optional: ['endedAt'] },
  complaint: { required: ['id', 'wardId', 'category', 'reportedAt', 'reporterKey'], optional: ['assetId'] },
  reading: { required: ['id', 'wardId', 'assetId', 'parameter', 'value', 'unit', 'observedAt'], optional: ['sensorStatus'] },
  sample: { required: ['id', 'wardId', 'collectedAt', 'outcome'], optional: ['assetId'] },
});

/** Parse a strict UTC ISO timestamp to epoch ms, or null. Rejects impossible dates. */
export function parseUtc(value) {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 10) === value.slice(0, 10) ? t : null;
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round = (x, d = 3) => (x === null || x === undefined || !Number.isFinite(x) ? null : Number(x.toFixed(d)));
const iso = (t) => new Date(t).toISOString();

export function mergeConfig(overrides = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...overrides, freshnessHours: { ...DEFAULT_CONFIG.freshnessHours, ...(overrides.freshnessHours || {}) } };
  const ints = ['windowDays', 'recentDays', 'minDistinctReporters', 'minExceedReadings', 'minExceedingAssets', 'minBaselineDays', 'correlationLagDays', 'minCorrelationDays', 'publicMinCell', 'maxRecordAgeDays'];
  for (const k of ints) {
    if (!Number.isInteger(cfg[k]) || cfg[k] < 0) throw new CorrelationError(`config.${k} must be a non-negative integer`, 'invalid_config');
  }
  for (const k of ['outageMinHours', 'lagHours', 'surgeRatio', 'surgeBaselineFloor', 'sensorFreshHours', 'futureSkewMin']) {
    if (typeof cfg[k] !== 'number' || !Number.isFinite(cfg[k]) || cfg[k] < 0) throw new CorrelationError(`config.${k} must be a non-negative number`, 'invalid_config');
  }
  if (cfg.windowDays < 2 || cfg.windowDays > 90) throw new CorrelationError('config.windowDays must be 2..90', 'invalid_config');
  if (cfg.recentDays < 1 || cfg.recentDays >= cfg.windowDays) throw new CorrelationError('config.recentDays must be 1..windowDays-1', 'invalid_config');
  if (cfg.publicMinCell < 2) throw new CorrelationError('config.publicMinCell must be at least 2', 'invalid_config');
  return Object.freeze(cfg);
}

// ---------------------------------------------------------------------------
// 1. Validation and ingestion
// ---------------------------------------------------------------------------

/**
 * Validate one raw record. Returns { ok, codes, record }. The schema is a strict whitelist,
 * so any extra field (a name, a phone number, free text) rejects the record.
 */
export function validateRecord(kind, raw, { asOf, config = DEFAULT_CONFIG } = {}) {
  const schema = SCHEMAS[kind];
  const codes = [];
  if (!schema) return { ok: false, codes: ['unknown_kind'], record: null };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, codes: ['not_an_object'], record: null };
  const allowed = new Set([...schema.required, ...schema.optional]);
  for (const k of Object.keys(raw)) if (!allowed.has(k)) codes.push('unknown_field');
  for (const k of schema.required) if (raw[k] === undefined || raw[k] === null) codes.push(`missing_${k}`);
  if (codes.length) return { ok: false, codes: [...new Set(codes)], record: null };

  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) codes.push('bad_id');
  if (typeof raw.wardId !== 'string' || !WARD_RE.test(raw.wardId)) codes.push('bad_ward');
  if (raw.assetId !== undefined && (typeof raw.assetId !== 'string' || !ID_RE.test(raw.assetId))) codes.push('bad_asset');

  const rec = { kind, id: raw.id, wardId: raw.wardId };
  if (raw.assetId !== undefined) rec.assetId = raw.assetId;
  const timeField = { outage: 'startedAt', complaint: 'reportedAt', reading: 'observedAt', sample: 'collectedAt' }[kind];
  const t = parseUtc(raw[timeField]);
  if (t === null) codes.push(`bad_${timeField}`);
  else {
    rec.t = t;
    if (asOf !== undefined) {
      if (t > asOf + config.futureSkewMin * 60000) codes.push('in_the_future');
      if (t < asOf - config.maxRecordAgeDays * DAY) codes.push('outside_retention');
    }
  }
  if (kind === 'outage') {
    if (!OUTAGE_SOURCES.includes(raw.source)) codes.push('bad_source');
    rec.source = raw.source;
    if (raw.endedAt !== undefined && raw.endedAt !== null) {
      const e = parseUtc(raw.endedAt);
      if (e === null) codes.push('bad_endedAt');
      else if (t !== null && e < t) codes.push('end_before_start');
      else if (asOf !== undefined && e > asOf + config.futureSkewMin * 60000) codes.push('in_the_future');
      else rec.endedAtMs = e;
    }
  } else if (kind === 'complaint') {
    if (!COMPLAINT_CATEGORIES.includes(raw.category)) codes.push('bad_category');
    if (typeof raw.reporterKey !== 'string' || !KEY_RE.test(raw.reporterKey)) codes.push('bad_reporterKey');
    rec.category = raw.category;
    rec.reporterKey = raw.reporterKey;
  } else if (kind === 'reading') {
    const p = PARAMETERS[raw.parameter];
    if (!p) codes.push('bad_parameter');
    else {
      if (raw.unit !== p.unit) codes.push('bad_unit');
      if (typeof raw.value !== 'number' || !Number.isFinite(raw.value)) codes.push('bad_value');
      else if (raw.value < p.physMin || raw.value > p.physMax) codes.push('out_of_physical_range');
    }
    const st = raw.sensorStatus === undefined ? 'ok' : raw.sensorStatus;
    if (!SENSOR_STATUSES.includes(st)) codes.push('bad_sensorStatus');
    if (!raw.assetId) codes.push('missing_assetId');
    rec.parameter = raw.parameter;
    rec.value = raw.value;
    rec.sensorStatus = st;
  } else if (kind === 'sample') {
    if (!SAMPLE_OUTCOMES.includes(raw.outcome)) codes.push('bad_outcome');
    rec.outcome = raw.outcome;
  }
  return codes.length ? { ok: false, codes: [...new Set(codes)], record: null } : { ok: true, codes: [], record: rec };
}

/**
 * Ingest raw feeds. Invalid records are quarantined with codes and never analysed; the
 * first record wins for a repeated id. Quarantine entries carry ids and codes only.
 */
export function ingest(raw = {}, { asOf, config = DEFAULT_CONFIG } = {}) {
  if (!Number.isFinite(asOf)) throw new CorrelationError('asOf (epoch ms) is required', 'missing_asof');
  const cfg = mergeConfig(config);
  const out = { outages: [], complaints: [], readings: [], samples: [] };
  const quarantined = [];
  let duplicates = 0;
  const plural = { outage: 'outages', complaint: 'complaints', reading: 'readings', sample: 'samples' };
  for (const kind of Object.keys(plural)) {
    const list = Array.isArray(raw[plural[kind]]) ? raw[plural[kind]] : [];
    const seen = new Set();
    for (const item of list) {
      const v = validateRecord(kind, item, { asOf, config: cfg });
      if (!v.ok) {
        const id = item && typeof item.id === 'string' && ID_RE.test(item.id) ? item.id : null;
        quarantined.push({ kind, id, codes: v.codes });
        continue;
      }
      if (seen.has(v.record.id)) { duplicates += 1; continue; }
      seen.add(v.record.id);
      out[plural[kind]].push(v.record);
    }
  }
  return {
    records: out,
    quarantined,
    duplicates,
    counts: { outages: out.outages.length, complaints: out.complaints.length, readings: out.readings.length, samples: out.samples.length, quarantined: quarantined.length },
  };
}

/** One complaint counts once per (reporter, category, UTC day), so flooding adds nothing. */
export function dedupeComplaints(complaints) {
  const seen = new Set();
  const out = [];
  for (const c of [...complaints].sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1))) {
    const key = `${c.reporterKey}|${c.category}|${Math.floor(c.t / DAY)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Uptime maths
// ---------------------------------------------------------------------------

export function mergeIntervals(list) {
  const sorted = list.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Total length of the union of intervals clipped to [lo, hi], in ms. */
export function unionMs(list, lo, hi) {
  let total = 0;
  for (const [a, b] of mergeIntervals(list)) {
    const s = Math.max(a, lo);
    const e = Math.min(b, hi);
    if (e > s) total += e - s;
  }
  return total;
}

const outageInterval = (o, asOf) => [o.t, Math.min(o.endedAtMs ?? asOf, asOf)];

// ---------------------------------------------------------------------------
// 3. Statistics helpers
// ---------------------------------------------------------------------------

export function ranks(values) {
  const idx = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(values.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j += 1;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) out[idx[k][1]] = avg;
    i = j + 1;
  }
  return out;
}

/** Spearman rank correlation with a Fisher-z 95% interval. Returns a reason when undefined. */
export function spearman(xs, ys, { minN = 6 } = {}) {
  const n = xs.length;
  if (n !== ys.length) throw new CorrelationError('series lengths differ', 'invalid_input');
  if (n < minN) return { rho: null, ci: null, n, reason: 'too_few_days' };
  if (new Set(xs).size < 2 || new Set(ys).size < 2) return { rho: null, ci: null, n, reason: 'constant_series' };
  const rx = ranks(xs);
  const ry = ranks(ys);
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let sxy = 0; let sxx = 0; let syy = 0;
  for (let i = 0; i < n; i += 1) { sxy += (rx[i] - mx) * (ry[i] - my); sxx += (rx[i] - mx) ** 2; syy += (ry[i] - my) ** 2; }
  const rho = clamp(sxy / Math.sqrt(sxx * syy), -1, 1);
  if (Math.abs(rho) >= 0.9999) return { rho: round(rho), ci: [round(rho), round(rho)], n, reason: 'degenerate_interval' };
  const z = Math.atanh(rho);
  const se = 1.06 / Math.sqrt(n - 3);
  return { rho: round(rho), ci: [round(Math.tanh(z - 1.96 * se)), round(Math.tanh(z + 1.96 * se))], n, reason: null };
}

export function wilson(k, n, z = 1.96) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || n <= 0 || k < 0 || k > n) return null;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [round(Math.max(0, c - h)), round(Math.min(1, c + h))];
}

/** Deterministic PRNG (mulberry32) for seeded bootstraps and test fixtures. */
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

// ---------------------------------------------------------------------------
// 4. Analysis
// ---------------------------------------------------------------------------

function freshnessFor(list, getT, asOf, maxHours) {
  if (!list.length) return { state: 'missing', lastAt: null, ageHours: null };
  const last = Math.max(...list.map(getT));
  const age = (asOf - last) / HOUR;
  return { state: age <= maxHours ? 'fresh' : 'stale', lastAt: iso(last), ageHours: round(age, 1) };
}

function exceeds(reading) {
  const p = PARAMETERS[reading.parameter];
  return (p.max !== undefined && reading.value > p.max) || (p.min !== undefined && reading.value < p.min);
}

const sat = (x, c) => Math.min(1, x / c);

/**
 * Analyse one window. `assets` is the tap/zone inventory ([{ assetId, wardId }]); without it
 * a ward's uptime is reported as unknown, never as 100%. Returns advisory findings per ward.
 */
export function analyze({ records, assets = [], asOf, config = DEFAULT_CONFIG, overrides = [], wardFilter = null } = {}) {
  if (!records) throw new CorrelationError('records are required', 'invalid_input');
  if (!Number.isFinite(asOf)) throw new CorrelationError('asOf (epoch ms) is required', 'missing_asof');
  const cfg = mergeConfig(config);
  const winStart = asOf - cfg.windowDays * DAY;
  const dayCount = cfg.windowDays;
  const complaints = dedupeComplaints(records.complaints || []).filter((c) => c.t >= winStart && c.t <= asOf);
  const outages = (records.outages || []).filter((o) => outageInterval(o, asOf)[1] > winStart && o.t <= asOf);
  const readings = (records.readings || []).filter((r) => r.t >= winStart && r.t <= asOf);
  const samples = (records.samples || []).filter((s) => s.t >= winStart && s.t <= asOf);

  const wardSet = new Set([...assets.map((a) => a.wardId), ...complaints.map((c) => c.wardId), ...outages.map((o) => o.wardId), ...readings.map((r) => r.wardId), ...samples.map((s) => s.wardId)]);
  const wards = [...wardSet].filter((w) => !wardFilter || w === wardFilter).sort();
  const findings = [];

  for (const wardId of wards) {
    const wAssets = [...new Set(assets.filter((a) => a.wardId === wardId).map((a) => a.assetId))].sort();
    const wOut = outages.filter((o) => o.wardId === wardId);
    const wCom = complaints.filter((c) => c.wardId === wardId);
    const wRead = readings.filter((r) => r.wardId === wardId);
    const wSamp = samples.filter((s) => s.wardId === wardId).sort((a, b) => b.t - a.t);

    // Uptime per asset and ward. Outages on assets outside the inventory are counted separately.
    const known = new Set(wAssets);
    const unknownAssetOutages = wOut.filter((o) => !known.has(o.assetId)).length;
    const perAsset = {};
    for (const a of wAssets) {
      const iv = wOut.filter((o) => o.assetId === a).map((o) => outageInterval(o, asOf));
      perAsset[a] = round(1 - unionMs(iv, winStart, asOf) / (asOf - winStart), 4);
    }
    const uptime = wAssets.length ? round(wAssets.reduce((s, a) => s + perAsset[a], 0) / wAssets.length, 4) : null;

    // Daily series: mean downtime hours per asset, and distinct quality complaints.
    const outHours = new Array(dayCount).fill(0);
    const comCount = new Array(dayCount).fill(0);
    for (let d = 0; d < dayCount; d += 1) {
      const lo = winStart + d * DAY;
      if (wAssets.length) {
        let sum = 0;
        for (const a of wAssets) sum += unionMs(wOut.filter((o) => o.assetId === a).map((o) => outageInterval(o, asOf)), lo, lo + DAY) / HOUR;
        outHours[d] = round(sum / wAssets.length, 4);
      }
    }
    for (const c of wCom) comCount[clamp(Math.floor((c.t - winStart) / DAY), 0, dayCount - 1)] += 1;

    // R1: complaints inside the lag window after a material outage ends (or at asOf if ongoing).
    const r1Reporters = new Set();
    const r1Ids = new Set();
    let r1Outages = 0;
    for (const o of wOut) {
      const [s, e] = outageInterval(o, asOf);
      if ((e - s) / HOUR < cfg.outageMinHours) continue;
      r1Outages += 1;
      for (const c of wCom) {
        if (c.t >= e && c.t <= e + cfg.lagHours * HOUR) { r1Reporters.add(c.reporterKey); r1Ids.add(c.id); }
      }
    }
    const r1 = {
      ruleId: 'R1_post_outage_complaints',
      fired: r1Reporters.size >= cfg.minDistinctReporters,
      evaluable: true,
      evidence: { materialOutages: r1Outages, distinctReporters: r1Reporters.size, complaints: r1Ids.size },
      explanation: `${r1Reporters.size} distinct reporters filed complaints within ${cfg.lagHours} h after ${r1Outages} outage(s) of at least ${cfg.outageMinHours} h; needs ${cfg.minDistinctReporters}.`,
    };

    // R2: fresh readings from sensors with status ok that are outside the configured limits.
    const usable = wRead.filter((r) => r.sensorStatus === 'ok' && asOf - r.t <= cfg.sensorFreshHours * HOUR);
    const bad = usable.filter(exceeds);
    const badAssets = new Set(bad.map((r) => r.assetId));
    const r2 = {
      ruleId: 'R2_sensor_limit_exceedance',
      fired: bad.length >= cfg.minExceedReadings && badAssets.size >= cfg.minExceedingAssets,
      evaluable: usable.length > 0,
      evidence: { usableReadings: usable.length, exceedingReadings: bad.length, exceedingAssets: badAssets.size, excludedFaultyOrUncalibrated: wRead.filter((r) => r.sensorStatus !== 'ok').length },
      explanation: usable.length ? `${bad.length} of ${usable.length} fresh trusted readings are outside the configured limits across ${badAssets.size} asset(s); needs ${cfg.minExceedReadings} readings and ${cfg.minExceedingAssets} asset(s).` : 'No fresh trusted sensor readings, rule not evaluated.',
    };

    // R3: recent complaint rate against the earlier baseline in the same window.
    const baseDays = dayCount - cfg.recentDays;
    const recentTotal = comCount.slice(baseDays).reduce((a, b) => a + b, 0);
    const baseTotal = comCount.slice(0, baseDays).reduce((a, b) => a + b, 0);
    const baseMean = baseTotal / baseDays;
    const recentMean = recentTotal / cfg.recentDays;
    const r3Eval = baseDays >= cfg.minBaselineDays;
    const r3 = {
      ruleId: 'R3_complaint_surge',
      fired: r3Eval && recentTotal >= cfg.minDistinctReporters && recentMean >= cfg.surgeRatio * Math.max(baseMean, cfg.surgeBaselineFloor),
      evaluable: r3Eval,
      evidence: { recentComplaints: recentTotal, recentPerDay: round(recentMean, 2), baselinePerDay: round(baseMean, 2) },
      explanation: r3Eval ? `Recent ${round(recentMean, 2)}/day against baseline ${round(baseMean, 2)}/day (needs ratio ${cfg.surgeRatio} and ${cfg.minDistinctReporters} complaints).` : 'Baseline period too short, rule not evaluated.',
    };

    const lag = cfg.correlationLagDays;
    const correlation = wAssets.length
      ? { ...spearman(outHours.slice(0, dayCount - lag), comCount.slice(lag), { minN: cfg.minCorrelationDays }), method: 'spearman', lagDays: lag, note: 'Correlation is not causation and is not source attribution.' }
      : { rho: null, ci: null, n: 0, reason: 'no_asset_inventory', method: 'spearman', lagDays: lag, note: 'Correlation is not causation and is not source attribution.' };

    const rules = [r1, r2, r3];
    const fired = rules.filter((r) => r.fired).length;
    const computedTier = fired === 0 ? 'no_signal' : fired === 1 ? 'watch' : 'sampling_recommended';

    const freshness = {
      outages: freshnessFor(wOut, (o) => o.endedAtMs ?? o.t, asOf, cfg.freshnessHours.outages),
      complaints: freshnessFor(wCom, (c) => c.t, asOf, cfg.freshnessHours.complaints),
      readings: freshnessFor(wRead, (r) => r.t, asOf, cfg.freshnessHours.readings),
    };
    const stalePenalty = (freshness.outages.state !== 'fresh' ? 0.15 : 0) + (freshness.complaints.state !== 'fresh' ? 0.15 : 0) + (freshness.readings.state !== 'fresh' ? 0.1 : 0);
    const evidenceN = wCom.length + bad.length + wOut.length;
    const score = clamp(((fired / 3) * 0.5 + sat(r1Reporters.size, 10) * 0.3 + sat(bad.length, 6) * 0.2) * (1 - stalePenalty), 0, 1);
    const half = 0.5 / Math.sqrt(1 + evidenceN);
    const confidence = {
      score: round(score, 2),
      low: round(clamp(score - half, 0, 1), 2),
      high: round(clamp(score + half, 0, 1), 2),
      level: score < 0.34 ? 'low' : score < 0.67 ? 'medium' : 'high',
      note: 'Heuristic evidence score, not a calibrated probability.',
    };

    const latest = wSamp[0] || null;
    const official = latest ? { latestOutcome: latest.outcome, collectedDate: iso(latest.t).slice(0, 10), failedInWindow: wSamp.some((s) => s.outcome === 'fail') } : { latestOutcome: 'none', collectedDate: null, failedInWindow: false };

    const ov = [...overrides].reverse().find((o) => o.wardId === wardId) || null;
    let tier = computedTier;
    if (ov) tier = ov.action === 'dismiss' ? 'no_signal' : ov.action === 'escalate' ? 'sampling_recommended' : ov.action === 'downgrade' ? (computedTier === 'sampling_recommended' ? 'watch' : 'no_signal') : computedTier;

    findings.push({
      wardId,
      tier,
      computedTier,
      manualOverride: ov ? { action: ov.action, reasonCode: ov.reasonCode, role: ov.role, actor: ov.actor, at: ov.at } : null,
      uptime: { ratio: uptime, assetCount: wAssets.length, perAsset, unknownAssetOutages, windowHours: round((asOf - winStart) / HOUR, 1) },
      complaints: { total: wCom.length, recent: recentTotal, byCategory: Object.fromEntries(COMPLAINT_CATEGORIES.map((k) => [k, wCom.filter((c) => c.category === k).length])) },
      rules,
      correlation,
      confidence,
      freshness,
      official,
      advisory: {
        advisoryOnly: true,
        automaticActions: [],
        recommendedAction: tier === 'sampling_recommended' ? 'request_official_sampling' : tier === 'watch' ? 'monitor' : 'no_action',
        safetyNoticeIssued: false,
        noticeDraftEligible: official.failedInWindow,
        text: 'Pattern for human review only. This is not a statement that water is safe or unsafe. Only official sampling can support a safety notice.',
      },
    });
  }

  const missingInputs = ['outages', 'complaints', 'readings', 'samples'].filter((k) => !(records[k] || []).length);
  return {
    schemaVersion: SCHEMA_VERSION,
    ruleVersion: RULE_VERSION,
    modelNote: MODEL_NOTE,
    asOf: iso(asOf),
    window: { start: iso(winStart), end: iso(asOf), days: cfg.windowDays, recentDays: cfg.recentDays },
    config: cfg,
    wards: findings,
    dataQuality: {
      emptyInputs: missingInputs,
      wardsWithoutAssetInventory: findings.filter((f) => f.uptime.assetCount === 0).map((f) => f.wardId),
      limitations: [
        'Citizen reports are self-selected and under-report quiet wards.',
        'Complaint counts follow awareness and reporting channels, not only water quality.',
        'Outage records may be late or missing; uptime is unknown without an asset inventory.',
        'Thresholds are configuration, not scientific standards.',
      ],
    },
  };
}

// ---------------------------------------------------------------------------
// 5. Evaluation against a baseline
// ---------------------------------------------------------------------------

function confusion(samples, predict) {
  let tp = 0; let fp = 0; let fn = 0; let tn = 0;
  for (const s of samples) {
    const p = predict(s);
    if (p && s.truth) tp += 1; else if (p && !s.truth) fp += 1; else if (!p && s.truth) fn += 1; else tn += 1;
  }
  return { tp, fp, fn, tn };
}

function scores(c) {
  const precision = c.tp + c.fp ? c.tp / (c.tp + c.fp) : null;
  const recall = c.tp + c.fn ? c.tp / (c.tp + c.fn) : null;
  const f1 = precision && recall ? (2 * precision * recall) / (precision + recall) : precision === null || recall === null ? null : 0;
  return {
    ...c,
    precision: round(precision),
    recall: round(recall),
    f1: round(f1),
    precisionCi: wilson(c.tp, c.tp + c.fp),
    recallCi: wilson(c.tp, c.tp + c.fn),
  };
}

/**
 * Compare the rule tiers with a naive baseline (complaint count at or above a threshold)
 * on labelled samples ({ truth, tier, complaints }). F1 difference gets a seeded bootstrap
 * interval. The verdict is "inconclusive" when that interval contains zero. Labels must come
 * from official sampling in real use; tests use synthetic labels only.
 */
export function evaluateAgainstBaseline(samples, { positiveTiers = ['sampling_recommended'], baselineThreshold = 3, bootstrap = 400, seed = 7, minSamples = 30 } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) throw new CorrelationError('samples are required', 'invalid_input');
  const model = (s) => positiveTiers.includes(s.tier);
  const base = (s) => s.complaints >= baselineThreshold;
  const m = scores(confusion(samples, model));
  const b = scores(confusion(samples, base));
  const rnd = seededRandom(seed);
  const diffs = [];
  for (let i = 0; i < bootstrap; i += 1) {
    const re = [];
    for (let j = 0; j < samples.length; j += 1) re.push(samples[Math.floor(rnd() * samples.length)]);
    diffs.push((scores(confusion(re, model)).f1 ?? 0) - (scores(confusion(re, base)).f1 ?? 0));
  }
  diffs.sort((x, y) => x - y);
  const ci = [round(diffs[Math.floor(0.025 * (bootstrap - 1))]), round(diffs[Math.ceil(0.975 * (bootstrap - 1))])];
  const enough = samples.length >= minSamples;
  const verdict = !enough ? 'too_few_samples' : ci[0] > 0 ? 'rules_better' : ci[1] < 0 ? 'baseline_better' : 'inconclusive';
  return { n: samples.length, model: m, baseline: b, f1Difference: { value: round((m.f1 ?? 0) - (b.f1 ?? 0)), ci95: ci, bootstrap, seed }, verdict, caveat: 'Evaluation on synthetic or retrospective labels only; not evidence of field performance.' };
}

// ---------------------------------------------------------------------------
// 6. Roles, audit, overrides, corrections
// ---------------------------------------------------------------------------

export const ROLES = Object.freeze(['public', 'ward_officer', 'analyst', 'lab_officer', 'supervisor', 'auditor', 'admin']);
const PERMISSIONS = Object.freeze({
  public: ['view_public_report'],
  ward_officer: ['view_public_report', 'view_ward_detail', 'request_correction', 'propose_sampling'],
  analyst: ['view_public_report', 'view_ward_detail', 'run_analysis', 'export_report', 'request_correction'],
  lab_officer: ['view_public_report', 'view_ward_detail', 'record_official_sample'],
  supervisor: ['view_public_report', 'view_ward_detail', 'export_report', 'apply_override', 'resolve_correction', 'approve_notice_draft', 'propose_sampling'],
  auditor: ['view_public_report', 'view_ward_detail', 'view_audit'],
  admin: ['view_public_report', 'view_ward_detail', 'configure_rules', 'view_audit'],
});

export function can(role, action) {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, role) && PERMISSIONS[role].includes(action);
}

function requireRole(role, action) {
  if (!can(role, action)) throw new CorrelationError(`role ${String(role)} may not ${action}`, 'forbidden');
}

export const GENESIS = '0'.repeat(64);

/** Hash-chained audit log. Actors are stored as salted pseudonyms; subjects are ids and codes only. */
export function createAuditLog({ now = () => new Date().toISOString(), salt = 'tap-quality-audit' } = {}) {
  const entries = [];
  const pseudo = (actorId) => sha256Hex(`${salt}|${String(actorId)}`).slice(0, 16);
  return {
    pseudonym: pseudo,
    append({ action, role, actorId, subject = null, codes = [] }) {
      if (!CODE_RE.test(String(action))) throw new CorrelationError('bad action code', 'invalid_input');
      if (codes.some((c) => !CODE_RE.test(String(c)))) throw new CorrelationError('bad reason code', 'invalid_input');
      const body = { seq: entries.length + 1, at: now(), action, role, actor: pseudo(actorId), subject, codes: [...codes] };
      const prev = entries.length ? entries[entries.length - 1].hash : GENESIS;
      const entry = { ...body, prev, hash: sha256Hex(prev + canonicalStringify(body)) };
      entries.push(entry);
      return entry;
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

export const OVERRIDE_ACTIONS = Object.freeze(['dismiss', 'escalate', 'downgrade']);

/** A supervisor overrides a ward tier. The computed tier stays visible beside the override. */
export function applyOverride({ wardId, action, reasonCode, actorId, role }, audit, now = () => new Date().toISOString()) {
  requireRole(role, 'apply_override');
  if (!WARD_RE.test(String(wardId))) throw new CorrelationError('bad ward', 'invalid_input');
  if (!OVERRIDE_ACTIONS.includes(action)) throw new CorrelationError('bad override action', 'invalid_input');
  if (!CODE_RE.test(String(reasonCode))) throw new CorrelationError('a reason code is required', 'invalid_input');
  const entry = audit.append({ action: `override_${action}`, role, actorId, subject: wardId, codes: [reasonCode] });
  return { wardId, action, reasonCode, role, actor: entry.actor, at: now() };
}

const CORRECTABLE = Object.freeze({ outage: ['endedAt', 'void'], complaint: ['void'], reading: ['sensorStatus', 'void'], sample: ['void'] });

/**
 * Correction workflow. Anyone allowed to request can open one; a supervisor who is not the
 * requester resolves it. Records are never edited in place: accepted corrections are applied
 * as a view over the original data, so the original stays available for audit.
 */
export function createCorrectionDesk(audit) {
  const items = [];
  return {
    open({ kind, recordId, field, value, reasonCode, actorId, role }) {
      requireRole(role, 'request_correction');
      if (!CORRECTABLE[kind] || !CORRECTABLE[kind].includes(field)) throw new CorrelationError('field cannot be corrected', 'invalid_input');
      if (!ID_RE.test(String(recordId)) || !CODE_RE.test(String(reasonCode))) throw new CorrelationError('bad id or reason code', 'invalid_input');
      if (field === 'endedAt' && parseUtc(value) === null) throw new CorrelationError('bad endedAt', 'invalid_input');
      if (field === 'sensorStatus' && !SENSOR_STATUSES.includes(value)) throw new CorrelationError('bad sensorStatus', 'invalid_input');
      const item = { id: `corr-${items.length + 1}`, kind, recordId, field, value: field === 'void' ? true : value, reasonCode, status: 'open', openedBy: audit.pseudonym(actorId), resolvedBy: null, decision: null };
      items.push(item);
      audit.append({ action: 'correction_opened', role, actorId, subject: item.id, codes: [reasonCode] });
      return { ...item };
    },
    resolve(id, { decision, reasonCode, actorId, role }) {
      requireRole(role, 'resolve_correction');
      const item = items.find((i) => i.id === id);
      if (!item) throw new CorrelationError('unknown correction', 'not_found');
      if (item.status !== 'open') throw new CorrelationError('correction already resolved', 'conflict');
      if (audit.pseudonym(actorId) === item.openedBy) throw new CorrelationError('requester cannot resolve their own correction', 'forbidden');
      if (!['accepted', 'rejected'].includes(decision) || !CODE_RE.test(String(reasonCode))) throw new CorrelationError('bad decision', 'invalid_input');
      item.status = decision;
      item.decision = reasonCode;
      item.resolvedBy = audit.pseudonym(actorId);
      audit.append({ action: `correction_${decision}`, role, actorId, subject: id, codes: [reasonCode] });
      return { ...item };
    },
    list: () => items.map((i) => ({ ...i })),
  };
}

/** Return a corrected copy of the records; accepted voids drop a record, other fields patch it. */
export function applyCorrections(records, corrections) {
  const accepted = corrections.filter((c) => c.status === 'accepted');
  const plural = { outage: 'outages', complaint: 'complaints', reading: 'readings', sample: 'samples' };
  const out = {};
  for (const [kind, key] of Object.entries(plural)) {
    out[key] = (records[key] || []).flatMap((r) => {
      const mine = accepted.filter((c) => c.kind === kind && c.recordId === r.id);
      if (mine.some((c) => c.field === 'void')) return [];
      let next = r;
      for (const c of mine) {
        if (c.field === 'endedAt') next = { ...next, endedAtMs: parseUtc(c.value) };
        else if (c.field === 'sensorStatus') next = { ...next, sensorStatus: c.value };
      }
      return [next];
    });
  }
  return out;
}

/** Notice drafts exist only after an official failed sample, and need a supervisor. Never automatic. */
export function draftNoticeForApproval(finding, { actorId, role }, audit) {
  requireRole(role, 'approve_notice_draft');
  if (!finding.official.failedInWindow) throw new CorrelationError('no official failed sample on record; correlation alone cannot support a notice', 'precondition_failed');
  audit.append({ action: 'notice_draft_created', role, actorId, subject: finding.wardId, codes: ['official_sample_failed'] });
  return { wardId: finding.wardId, status: 'draft_pending_human_approval', basis: 'official_sample', published: false, text: 'Draft only. An authorised officer must review the official laboratory result before any public notice.' };
}

// ---------------------------------------------------------------------------
// 7. Reports and export
// ---------------------------------------------------------------------------

const uptimeBand = (r) => (r === null ? 'unknown' : r >= 0.95 ? 'high' : r >= 0.8 ? 'medium' : 'low');

/**
 * Build a report. The public view carries no ids, no tiers and no counts below the minimum
 * cell size, so it cannot reveal individual complainants or imply contamination. Officer
 * views need view_ward_detail.
 */
export function buildReport(analysis, { audience = 'public', role = 'public', wardFilter = null } = {}) {
  const detail = audience === 'officer';
  requireRole(role, detail ? 'view_ward_detail' : 'view_public_report');
  const min = analysis.config.publicMinCell;
  const rows = analysis.wards.filter((w) => !wardFilter || w.wardId === wardFilter).map((w) => {
    if (detail) {
      return {
        wardId: w.wardId, tier: w.tier, computedTier: w.computedTier, overridden: Boolean(w.manualOverride),
        uptimePercent: w.uptime.ratio === null ? null : round(w.uptime.ratio * 100, 1), complaints: w.complaints.total,
        confidence: w.confidence.level, rulesFired: w.rules.filter((r) => r.fired).map((r) => r.ruleId),
        freshness: `${w.freshness.outages.state}/${w.freshness.complaints.state}/${w.freshness.readings.state}`, officialSample: w.official.latestOutcome,
      };
    }
    return {
      wardId: w.wardId, uptimeBand: uptimeBand(w.uptime.ratio),
      complaintsInWindow: w.complaints.total < min ? `fewer than ${min}` : String(w.complaints.total),
      dataFreshness: w.freshness.outages.state === 'fresh' && w.freshness.complaints.state === 'fresh' ? 'current' : 'out of date',
      officialSample: w.official.latestOutcome === 'fail' ? 'result under official review' : w.official.latestOutcome === 'none' ? 'none in window' : w.official.latestOutcome,
    };
  });
  return {
    schemaVersion: SCHEMA_VERSION, audience: detail ? 'officer' : 'public', asOf: analysis.asOf, window: analysis.window, rows,
    notice: 'Advisory summary built from reports and sensors. It is not a safety notice. Follow official notices.',
    limitations: analysis.dataQuality.limitations,
  };
}

const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV export with formula-injection guard. Requires export_report. */
export function exportCsv(report, { role }, audit = null, actorId = 'unknown') {
  requireRole(role, 'export_report');
  if (!report.rows.length) return '';
  const cols = Object.keys(report.rows[0]);
  if (audit) audit.append({ action: 'report_exported', role, actorId, subject: report.audience, codes: [] });
  return [cols.join(','), ...report.rows.map((r) => cols.map((c) => csvCell(Array.isArray(r[c]) ? r[c].join(';') : r[c])).join(','))].join('\n');
}

/** Table model and plain sentences so no state depends on colour alone. */
export function describeForScreenReader(report) {
  const caption = `Ward tap uptime and water-quality complaint summary as of ${report.asOf.slice(0, 10)}. ${report.notice}`;
  const lines = report.rows.map((r) => (report.audience === 'public'
    ? `Ward ${r.wardId}: tap uptime ${r.uptimeBand}, complaints ${r.complaintsInWindow}, data ${r.dataFreshness}, official sample ${r.officialSample}.`
    : `Ward ${r.wardId}: ${String(r.tier).replace(/_/g, ' ')}${r.overridden ? ' (manual override)' : ''}, uptime ${r.uptimePercent ?? 'unknown'} percent, ${r.complaints} complaints, confidence ${r.confidence}, official sample ${r.officialSample}.`));
  return { lang: 'en', caption, columns: report.rows[0] ? Object.keys(report.rows[0]) : [], lines };
}

// ---------------------------------------------------------------------------
// 8. Feed loading with fallback
// ---------------------------------------------------------------------------

/**
 * Load feeds with a timeout. A failing feed falls back to its last-known-good snapshot and
 * is marked stale, or unavailable when none exists. One failure never blocks the others.
 * `fetchers` maps feed name to an async function; `snapshots` maps name to { savedAt, data }.
 */
export async function loadFeeds(fetchers, { timeoutMs = 3000, snapshots = {}, now = () => Date.now() } = {}) {
  const data = {};
  const status = {};
  await Promise.all(Object.entries(fetchers).map(async ([name, fn]) => {
    let timer;
    try {
      const res = await Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new CorrelationError('timeout', 'timeout')), timeoutMs); }),
      ]);
      if (!Array.isArray(res)) throw new CorrelationError('feed returned a non-array', 'bad_feed');
      data[name] = res;
      status[name] = { state: 'live', ageHours: 0, error: null };
    } catch (err) {
      const snap = snapshots[name];
      const code = err && err.code ? err.code : 'feed_error';
      if (snap && Array.isArray(snap.data)) {
        data[name] = snap.data;
        status[name] = { state: 'stale_fallback', ageHours: round((now() - snap.savedAt) / HOUR, 1), error: code };
      } else {
        data[name] = [];
        status[name] = { state: 'unavailable', ageHours: null, error: code };
      }
    } finally {
      clearTimeout(timer);
    }
  }));
  return { data, status, degraded: Object.values(status).some((s) => s.state !== 'live') };
}
