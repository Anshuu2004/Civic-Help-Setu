/**
 * Air-quality hotspot attribution assistant for civic inspection (#2777).
 *
 * A pure, dependency-free, in-process core that fuses approved low-cost sensor readings,
 * weather observations and complaint clusters to SUGGEST inspection zones, and lists
 * candidate source categories near and upwind of a zone. It keeps three things apart:
 *   - measurement:  what approved sensors read, against a city background
 *   - correlation:  complaints and wind-sector proximity that fit the same cell
 *   - attribution:  never established here. Only a field inspector can confirm a source.
 *
 * Output is advisory. No code path names a responsible party, issues a penalty, closes a
 * site or denies a service; `enforcementAllowed` is always false. Thresholds in
 * DEFAULT_CONFIG are SYNTHETIC placeholders for tests and must be set by the operator.
 *
 * Sections: 1 schemas and quarantine, 2 grid and geometry, 3 analysis and rules,
 * 4 evaluation against a baseline, 5 roles, audit, overrides, corrections, field validation,
 * 6 reports and export, 7 feed loading with fallback.
 *
 * Nothing here stores data, calls a network or loads a model. Complaint and sensor positions
 * are coarsened to grid cells on ingest and exact coordinates are not kept or returned.
 */

import { sha256Hex, canonicalStringify } from './privacyIntegrityService';

export const SCHEMA_VERSION = 'air-hotspot/1';
export const RULE_VERSION = 'air-hotspot-rules/2026.12.08';
export const MODEL_NOTE = 'Deterministic rules over robust background excess. No learned model is included.';

const HOUR = 3600000;
const DAY = 86400000;

export class AirHotspotError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'AirHotspotError';
    this.code = code;
  }
}

export const COMPLAINT_CATEGORIES = Object.freeze(['smoke', 'dust', 'odour', 'open_burning']);
export const SENSOR_STATUSES = Object.freeze(['approved', 'unapproved', 'faulty']);
export const SOURCE_CATEGORIES = Object.freeze(['construction', 'waste_burning', 'road_traffic', 'industrial', 'unpaved_road', 'other']);
export const FIELD_OUTCOMES = Object.freeze(['source_found', 'no_source_found', 'inconclusive', 'sensor_fault']);
export const PARAMETERS = Object.freeze({ pm25: { unit: 'ug/m3', min: 0, max: 1500 }, pm10: { unit: 'ug/m3', min: 0, max: 3000 } });

export const DEFAULT_CONFIG = Object.freeze({
  windowHours: 24,
  cellDegrees: 0.01,
  minBackgroundCells: 3,
  excessUgm3: 30,
  minAbsoluteUgm3: 60,
  minExcessHours: 3,
  persistHoursSpan: 6,
  minDistinctReporters: 3,
  flatlineRun: 6,
  readingFreshHours: 3,
  sourceRadiusKm: 1.5,
  windSectorDeg: 45,
  minWindSpeedMs: 0.5,
  minWindConsistency: 0.3,
  stagnantWindMs: 1.5,
  regionalBackgroundUgm3: 100,
  futureSkewMin: 5,
  maxRecordAgeDays: 30,
  publicMinCell: 5,
  publicBandsUgm3: Object.freeze({ moderate: 60, high: 120 }),
});

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
const CODE_RE = /^[a-z0-9_]{1,40}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round = (x, d = 3) => (x === null || x === undefined || !Number.isFinite(x) ? null : Number(x.toFixed(d)));
const iso = (t) => new Date(t).toISOString();
const sat = (x, c) => Math.min(1, x / c);
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function parseUtc(value) {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 10) === value.slice(0, 10) ? t : null;
}

export function mergeConfig(overrides = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...overrides, publicBandsUgm3: { ...DEFAULT_CONFIG.publicBandsUgm3, ...(overrides.publicBandsUgm3 || {}) } };
  for (const k of ['windowHours', 'cellDegrees', 'excessUgm3', 'minAbsoluteUgm3', 'sourceRadiusKm', 'windSectorDeg', 'minWindSpeedMs', 'minWindConsistency', 'stagnantWindMs', 'regionalBackgroundUgm3', 'futureSkewMin', 'readingFreshHours']) {
    if (typeof cfg[k] !== 'number' || !Number.isFinite(cfg[k]) || cfg[k] < 0) throw new AirHotspotError(`config.${k} must be a non-negative number`, 'invalid_config');
  }
  for (const k of ['minBackgroundCells', 'minExcessHours', 'persistHoursSpan', 'minDistinctReporters', 'flatlineRun', 'maxRecordAgeDays', 'publicMinCell']) {
    if (!Number.isInteger(cfg[k]) || cfg[k] < 0) throw new AirHotspotError(`config.${k} must be a non-negative integer`, 'invalid_config');
  }
  if (cfg.windowHours < 3 || cfg.windowHours > 168) throw new AirHotspotError('config.windowHours must be 3..168', 'invalid_config');
  if (cfg.cellDegrees <= 0 || cfg.cellDegrees > 1) throw new AirHotspotError('config.cellDegrees must be in (0, 1]', 'invalid_config');
  if (cfg.minBackgroundCells < 3) throw new AirHotspotError('config.minBackgroundCells must be at least 3 so the median is robust', 'invalid_config');
  if (cfg.publicMinCell < 2) throw new AirHotspotError('config.publicMinCell must be at least 2', 'invalid_config');
  if (cfg.windSectorDeg > 180) throw new AirHotspotError('config.windSectorDeg must be at most 180', 'invalid_config');
  return Object.freeze(cfg);
}

// ---------------------------------------------------------------------------
// 1. Schemas and ingestion
// ---------------------------------------------------------------------------

const validLat = (v) => typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
const validLon = (v) => typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;

const SCHEMAS = Object.freeze({
  sensor: { required: ['sensorId', 'lat', 'lon', 'status'], optional: [] },
  reading: { required: ['id', 'sensorId', 'parameter', 'value', 'observedAt'], optional: [] },
  weather: { required: ['id', 'observedAt', 'windSpeedMs', 'windFromDeg', 'precipMm'], optional: [] },
  complaint: { required: ['id', 'category', 'reportedAt', 'lat', 'lon', 'reporterKey'], optional: [] },
  source: { required: ['sourceId', 'category', 'lat', 'lon'], optional: [] },
});

/** Grid cell id for a position. Exact coordinates are not kept after this. */
export function cellOf(lat, lon, size = DEFAULT_CONFIG.cellDegrees) {
  return `c${Math.floor(lat / size + 1e-9)}_${Math.floor(lon / size + 1e-9)}`;
}

export function cellCentre(cellId, size = DEFAULT_CONFIG.cellDegrees) {
  const m = /^c(-?\d+)_(-?\d+)$/.exec(cellId);
  if (!m) throw new AirHotspotError('bad cell id', 'invalid_input');
  return { lat: (Number(m[1]) + 0.5) * size, lon: (Number(m[2]) + 0.5) * size };
}

export function neighbourCells(cellId) {
  const m = /^c(-?\d+)_(-?\d+)$/.exec(cellId);
  if (!m) throw new AirHotspotError('bad cell id', 'invalid_input');
  const out = [];
  for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) out.push(`c${Number(m[1]) + dy}_${Number(m[2]) + dx}`);
  return out;
}

export function validateRecord(kind, raw, { asOf, config = DEFAULT_CONFIG } = {}) {
  const schema = SCHEMAS[kind];
  const cfg = config;
  const codes = [];
  if (!schema) return { ok: false, codes: ['unknown_kind'], record: null };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, codes: ['not_an_object'], record: null };
  const allowed = new Set([...schema.required, ...schema.optional]);
  for (const k of Object.keys(raw)) if (!allowed.has(k)) codes.push('unknown_field');
  for (const k of schema.required) if (raw[k] === undefined || raw[k] === null) codes.push(`missing_${k}`);
  if (codes.length) return { ok: false, codes: [...new Set(codes)], record: null };

  const rec = { kind };
  const idField = kind === 'sensor' ? 'sensorId' : kind === 'source' ? 'sourceId' : 'id';
  if (typeof raw[idField] !== 'string' || !ID_RE.test(raw[idField])) codes.push('bad_id');
  rec[idField] = raw[idField];
  const timeField = { reading: 'observedAt', weather: 'observedAt', complaint: 'reportedAt' }[kind];
  if (timeField) {
    const t = parseUtc(raw[timeField]);
    if (t === null) codes.push(`bad_${timeField}`);
    else {
      rec.t = t;
      if (asOf !== undefined) {
        if (t > asOf + cfg.futureSkewMin * 60000) codes.push('in_the_future');
        if (t < asOf - cfg.maxRecordAgeDays * DAY) codes.push('outside_retention');
      }
    }
  }
  if (raw.lat !== undefined) {
    if (!validLat(raw.lat) || !validLon(raw.lon)) codes.push('bad_position');
    else rec.cell = cellOf(raw.lat, raw.lon, cfg.cellDegrees);
  }
  if (kind === 'sensor') {
    if (!SENSOR_STATUSES.includes(raw.status)) codes.push('bad_status');
    rec.status = raw.status;
  } else if (kind === 'source') {
    if (!SOURCE_CATEGORIES.includes(raw.category)) codes.push('bad_category');
    rec.category = raw.category;
    rec.lat = raw.lat; rec.lon = raw.lon;
  } else if (kind === 'reading') {
    if (typeof raw.sensorId !== 'string' || !ID_RE.test(raw.sensorId)) codes.push('bad_sensorId');
    const p = PARAMETERS[raw.parameter];
    if (!p) codes.push('bad_parameter');
    else if (typeof raw.value !== 'number' || !Number.isFinite(raw.value)) codes.push('bad_value');
    else if (raw.value < p.min || raw.value > p.max) codes.push('out_of_physical_range');
    rec.sensorId = raw.sensorId; rec.parameter = raw.parameter; rec.value = raw.value;
  } else if (kind === 'weather') {
    if (typeof raw.windSpeedMs !== 'number' || !Number.isFinite(raw.windSpeedMs) || raw.windSpeedMs < 0 || raw.windSpeedMs > 80) codes.push('bad_windSpeedMs');
    if (typeof raw.windFromDeg !== 'number' || !Number.isFinite(raw.windFromDeg) || raw.windFromDeg < 0 || raw.windFromDeg > 360) codes.push('bad_windFromDeg');
    if (typeof raw.precipMm !== 'number' || !Number.isFinite(raw.precipMm) || raw.precipMm < 0 || raw.precipMm > 500) codes.push('bad_precipMm');
    rec.windSpeedMs = raw.windSpeedMs; rec.windFromDeg = raw.windFromDeg % 360; rec.precipMm = raw.precipMm;
  } else if (kind === 'complaint') {
    if (!COMPLAINT_CATEGORIES.includes(raw.category)) codes.push('bad_category');
    if (typeof raw.reporterKey !== 'string' || !KEY_RE.test(raw.reporterKey)) codes.push('bad_reporterKey');
    rec.category = raw.category; rec.reporterKey = raw.reporterKey;
  }
  return codes.length ? { ok: false, codes: [...new Set(codes)], record: null } : { ok: true, codes: [], record: rec };
}

/** Ingest raw feeds. Bad records are quarantined with ids and codes only; first id wins. */
export function ingest(raw = {}, { asOf, config = DEFAULT_CONFIG } = {}) {
  if (!Number.isFinite(asOf)) throw new AirHotspotError('asOf (epoch ms) is required', 'missing_asof');
  const cfg = mergeConfig(config);
  const plural = { sensor: 'sensors', reading: 'readings', weather: 'weather', complaint: 'complaints', source: 'sources' };
  const records = {};
  const quarantined = [];
  let duplicates = 0;
  for (const [kind, key] of Object.entries(plural)) {
    records[key] = [];
    const seen = new Set();
    const list = Array.isArray(raw[key]) ? raw[key] : [];
    for (const item of list) {
      const v = validateRecord(kind, item, { asOf, config: cfg });
      const idField = kind === 'sensor' ? 'sensorId' : kind === 'source' ? 'sourceId' : 'id';
      if (!v.ok) {
        const id = item && typeof item[idField] === 'string' && ID_RE.test(item[idField]) ? item[idField] : null;
        quarantined.push({ kind, id, codes: v.codes });
        continue;
      }
      if (seen.has(v.record[idField])) { duplicates += 1; continue; }
      seen.add(v.record[idField]);
      records[key].push(v.record);
    }
  }
  return { records, quarantined, duplicates, counts: Object.fromEntries(Object.values(plural).map((k) => [k, records[k].length]).concat([['quarantined', quarantined.length]])) };
}

/** One complaint counts per reporter, category and UTC day. */
export function dedupeComplaints(list) {
  const seen = new Set();
  const out = [];
  for (const c of [...list].sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1))) {
    const key = `${c.reporterKey}|${c.category}|${Math.floor(c.t / DAY)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Geometry
// ---------------------------------------------------------------------------

export function haversineKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Initial bearing in degrees from point 1 to point 2, 0..360 clockwise from north. */
export function bearingDeg(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * r) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

export const angleDiff = (a, b) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };

/** Circular mean of wind-from directions weighted by speed. Consistency 0..1 (1 = steady). */
export function meanWind(obs, minSpeed = DEFAULT_CONFIG.minWindSpeedMs) {
  const used = obs.filter((o) => o.windSpeedMs >= minSpeed);
  if (!used.length) return { fromDeg: null, consistency: 0, n: 0 };
  let sx = 0; let sy = 0; let w = 0;
  for (const o of used) { const r = (o.windFromDeg * Math.PI) / 180; sx += Math.sin(r) * o.windSpeedMs; sy += Math.cos(r) * o.windSpeedMs; w += o.windSpeedMs; }
  const consistency = Math.hypot(sx, sy) / w;
  return { fromDeg: round(((Math.atan2(sx, sy) * 180) / Math.PI + 360) % 360, 1), consistency: round(consistency, 3), n: used.length };
}

// ---------------------------------------------------------------------------
// 3. Analysis
// ---------------------------------------------------------------------------

/** Per-sensor quality: flat-lined series (same value for a whole run) are not trusted. */
export function sensorQuality(sensors, readings, cfg) {
  const out = {};
  for (const s of sensors) {
    const mine = readings.filter((r) => r.sensorId === s.sensorId && r.parameter === 'pm25').sort((a, b) => a.t - b.t);
    let run = 1; let maxRun = mine.length ? 1 : 0;
    for (let i = 1; i < mine.length; i += 1) { run = mine[i].value === mine[i - 1].value ? run + 1 : 1; maxRun = Math.max(maxRun, run); }
    const reasons = [];
    if (s.status !== 'approved') reasons.push(`status_${s.status}`);
    if (cfg.flatlineRun > 0 && maxRun >= cfg.flatlineRun) reasons.push('flatlined');
    out[s.sensorId] = { trusted: reasons.length === 0, reasons, readings: mine.length };
  }
  return out;
}

const zoneId = (cell) => `zone-${cell}`;

/**
 * Analyse the window ending at `asOf`. Returns suggested inspection zones, never findings
 * of fault. `cellWards` optionally maps a cell id to a ward id for ward filters.
 */
export function analyze({ records, asOf, config = DEFAULT_CONFIG, cellWards = {}, overrides = [], wardFilter = null } = {}) {
  if (!records) throw new AirHotspotError('records are required', 'invalid_input');
  if (!Number.isFinite(asOf)) throw new AirHotspotError('asOf (epoch ms) is required', 'missing_asof');
  const cfg = mergeConfig(config);
  const winStart = asOf - cfg.windowHours * HOUR;
  const sensors = records.sensors || [];
  const readings = (records.readings || []).filter((r) => r.t >= winStart && r.t <= asOf);
  const weather = (records.weather || []).filter((w) => w.t >= winStart && w.t <= asOf);
  const complaints = dedupeComplaints(records.complaints || []).filter((c) => c.t >= winStart && c.t <= asOf);
  const sources = records.sources || [];

  const quality = sensorQuality(sensors, readings, cfg);
  const sensorCell = Object.fromEntries(sensors.map((s) => [s.sensorId, s.cell]));
  const trustedPm = readings.filter((r) => r.parameter === 'pm25' && quality[r.sensorId] && quality[r.sensorId].trusted);

  // Hourly bucket -> cell -> mean pm25; background is the median across cells in that hour.
  const hours = Math.ceil(cfg.windowHours);
  const cellHour = new Map();
  for (const r of trustedPm) {
    const h = clamp(Math.floor((r.t - winStart) / HOUR), 0, hours - 1);
    const key = `${sensorCell[r.sensorId]}|${h}`;
    const e = cellHour.get(key) || { sum: 0, n: 0 };
    e.sum += r.value; e.n += 1;
    cellHour.set(key, e);
  }
  const backgrounds = new Array(hours).fill(null);
  const cellsAll = [...new Set(trustedPm.map((r) => sensorCell[r.sensorId]))].sort();
  for (let h = 0; h < hours; h += 1) {
    const means = cellsAll.map((c) => cellHour.get(`${c}|${h}`)).filter(Boolean).map((e) => e.sum / e.n);
    if (means.length >= cfg.minBackgroundCells) backgrounds[h] = median(means);
  }
  const bgVals = backgrounds.filter((b) => b !== null);
  const evaluableHours = bgVals.length;
  const backgroundMean = evaluableHours ? bgVals.reduce((a, b) => a + b, 0) / evaluableHours : null;

  const wind = meanWind(weather, cfg.minWindSpeedMs);
  const windUsable = wind.fromDeg !== null && wind.consistency >= cfg.minWindConsistency;
  const stagnant = weather.length > 0 && weather.every((w) => w.windSpeedMs < cfg.stagnantWindMs && w.precipMm === 0);
  const regionalEpisode = backgroundMean !== null && backgroundMean >= cfg.regionalBackgroundUgm3;

  const cellSet = new Set([...cellsAll, ...sensors.map((s) => s.cell), ...complaints.map((c) => c.cell)]);
  const zones = [];
  for (const cell of [...cellSet].sort()) {
    const ward = cellWards[cell] ?? null;
    if (wardFilter && ward !== wardFilter) continue;
    const excessHoursList = [];
    const excessVals = [];
    let measuredHours = 0;
    let maxReading = null;
    for (let h = 0; h < hours; h += 1) {
      const e = cellHour.get(`${cell}|${h}`);
      if (!e) continue;
      const mean = e.sum / e.n;
      maxReading = maxReading === null ? mean : Math.max(maxReading, mean);
      if (backgrounds[h] === null) continue;
      measuredHours += 1;
      const ex = mean - backgrounds[h];
      if (ex >= cfg.excessUgm3 && mean >= cfg.minAbsoluteUgm3) { excessHoursList.push(h); excessVals.push(ex); }
    }
    const ring = new Set(neighbourCells(cell));
    const near = complaints.filter((c) => ring.has(c.cell));
    const reporters = new Set(near.map((c) => c.reporterKey));
    const cellSensors = sensors.filter((s) => s.cell === cell);
    const hasTrusted = cellSensors.some((s) => quality[s.sensorId] && quality[s.sensorId].trusted);

    const h1 = {
      ruleId: 'H1_local_excess_over_background',
      evaluable: measuredHours > 0,
      fired: excessHoursList.length >= cfg.minExcessHours,
      evidence: { excessHours: excessHoursList.length, measuredHours, meanExcessUgm3: round(excessVals.length ? excessVals.reduce((a, b) => a + b, 0) / excessVals.length : 0, 1) },
      explanation: measuredHours ? `${excessHoursList.length} of ${measuredHours} hours were at least ${cfg.excessUgm3} ug/m3 above the city background and at least ${cfg.minAbsoluteUgm3} ug/m3; needs ${cfg.minExcessHours}.` : 'No hours with both a trusted reading here and a robust city background, rule not evaluated.',
    };
    const span = excessHoursList.length ? excessHoursList[excessHoursList.length - 1] - excessHoursList[0] : 0;
    const h2 = {
      ruleId: 'H2_persistent_over_hours',
      evaluable: h1.evaluable,
      fired: excessHoursList.length >= 2 && span >= cfg.persistHoursSpan,
      evidence: { spanHours: span },
      explanation: `Excess hours span ${span} h; a persistent pattern needs at least ${cfg.persistHoursSpan} h.`,
    };
    const h3 = {
      ruleId: 'H3_complaint_support',
      evaluable: true,
      fired: reporters.size >= cfg.minDistinctReporters,
      evidence: { distinctReporters: reporters.size, complaints: near.length, byCategory: Object.fromEntries(COMPLAINT_CATEGORIES.map((k) => [k, near.filter((c) => c.category === k).length])) },
      explanation: `${reporters.size} distinct reporters in this cell and its neighbours; needs ${cfg.minDistinctReporters}. Complaints support a pattern but do not identify a source.`,
    };

    // Candidate source categories: within radius and, when the wind is steady, in the upwind sector.
    const centre = cellCentre(cell, cfg.cellDegrees);
    const candidates = [];
    if (h1.fired || h3.fired) {
      for (const s of sources) {
        const km = haversineKm(centre.lat, centre.lon, s.lat, s.lon);
        if (km > cfg.sourceRadiusKm) continue;
        const brg = bearingDeg(centre.lat, centre.lon, s.lat, s.lon);
        const upwind = windUsable ? angleDiff(brg, wind.fromDeg) <= cfg.windSectorDeg : null;
        if (upwind === false) continue;
        candidates.push({ sourceId: s.sourceId, category: s.category, distanceKm: round(km, 2), bearingDeg: Math.round(brg), upwind: upwind === null ? 'wind_unknown' : 'upwind', evidenceType: 'proximity_and_wind_sector_only' });
      }
      candidates.sort((a, b) => a.distanceKm - b.distanceKm || (a.sourceId < b.sourceId ? -1 : 1));
    }

    const fired = [h1, h2, h3].filter((r) => r.fired).length;
    const computedTier = h1.fired && (h2.fired || h3.fired) ? 'inspect' : fired >= 1 ? 'watch' : 'no_signal';
    const meanExcess = h1.evidence.meanExcessUgm3;
    const dq = (stagnant ? 0.1 : 0) + (regionalEpisode ? 0.2 : 0) + (hasTrusted ? 0 : 0.2) + (evaluableHours < hours / 2 ? 0.1 : 0);
    const score = clamp((0.4 * sat(meanExcess, 100) + 0.25 * sat(reporters.size, 8) + 0.2 * sat(excessHoursList.length, 12) + 0.15 * (candidates.length ? 1 : 0)) * (1 - dq), 0, 1);
    const evN = excessHoursList.length + near.length + measuredHours / 4;
    const half = 0.5 / Math.sqrt(1 + evN);
    const caveats = [];
    if (stagnant) caveats.push('stagnant_weather_may_raise_all_readings');
    if (regionalEpisode) caveats.push('city_wide_elevation_attribution_unreliable');
    if (!hasTrusted) caveats.push('no_trusted_sensor_in_cell');
    if (!windUsable) caveats.push('wind_unknown_or_variable');
    if (cellSensors.some((s) => quality[s.sensorId] && !quality[s.sensorId].trusted)) caveats.push('some_sensors_excluded');

    const ov = [...overrides].reverse().find((o) => o.zoneId === zoneId(cell)) || null;
    let tier = computedTier;
    if (ov) tier = ov.action === 'dismiss' ? 'no_signal' : ov.action === 'escalate' ? 'inspect' : ov.action === 'downgrade' ? (computedTier === 'inspect' ? 'watch' : 'no_signal') : computedTier;

    const lastRead = trustedPm.filter((r) => sensorCell[r.sensorId] === cell).reduce((m, r) => Math.max(m, r.t), 0);
    zones.push({
      zoneId: zoneId(cell), cellId: cell, wardId: ward, tier, computedTier,
      manualOverride: ov ? { action: ov.action, reasonCode: ov.reasonCode, role: ov.role, actor: ov.actor, at: ov.at } : null,
      priorityScore: round(score, 3),
      confidence: { score: round(score, 2), low: round(clamp(score - half, 0, 1), 2), high: round(clamp(score + half, 0, 1), 2), level: score < 0.34 ? 'low' : score < 0.67 ? 'medium' : 'high', note: 'Heuristic priority, not a calibrated probability.' },
      rules: [h1, h2, h3],
      candidateSources: candidates,
      attribution: 'not_established',
      fieldValidationRequired: true,
      caveats,
      freshness: lastRead ? { state: asOf - lastRead <= cfg.readingFreshHours * HOUR ? 'fresh' : 'stale', lastAt: iso(lastRead), ageHours: round((asOf - lastRead) / HOUR, 1) } : { state: 'missing', lastAt: null, ageHours: null },
      measurement: { meanBackgroundUgm3: round(backgroundMean, 1), maxHourlyMeanUgm3: round(maxReading, 1) },
      advisory: { advisoryOnly: true, enforcementAllowed: false, automaticActions: [], recommendedAction: tier === 'inspect' ? 'schedule_field_inspection' : tier === 'watch' ? 'monitor' : 'no_action', text: 'Suggested inspection zone. Correlation with complaints and wind is not attribution. A field inspector must validate before any action.' },
    });
  }
  zones.sort((a, b) => b.priorityScore - a.priorityScore || (a.zoneId < b.zoneId ? -1 : 1));
  zones.forEach((z, i) => { z.rank = i + 1; });

  return {
    schemaVersion: SCHEMA_VERSION, ruleVersion: RULE_VERSION, modelNote: MODEL_NOTE, asOf: iso(asOf),
    window: { start: iso(winStart), end: iso(asOf), hours: cfg.windowHours }, config: cfg, zones,
    context: { backgroundMeanUgm3: round(backgroundMean, 1), evaluableHours, wind, stagnant, regionalEpisode, weatherObservations: weather.length },
    sensorQuality: quality,
    dataQuality: {
      emptyInputs: ['sensors', 'readings', 'weather', 'complaints', 'sources'].filter((k) => !(records[k] || []).length),
      limitations: [
        'Low-cost sensors drift and respond to humidity; approved status is an operator decision.',
        'A cell with no sensor can only be flagged from complaints.',
        'Wind from one station is a rough guide to transport over short distances.',
        'Complaint counts reflect awareness and reporting channels as well as air quality.',
        'Candidate sources come from an inventory that may be incomplete.',
      ],
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Evaluation against a baseline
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

function precisionAtK(items, key, k) {
  const top = [...items].sort((a, b) => b[key] - a[key] || (a.id < b.id ? -1 : 1)).slice(0, k);
  return { hits: top.filter((x) => x.confirmed).length, k: top.length };
}

/**
 * Compare the zone ranking with a baseline that ranks cells by their single highest raw reading.
 * Items are { id, modelScore, baselineScore, confirmed } where `confirmed` is a field inspector
 * outcome. Gives precision at k with Wilson intervals and a seeded bootstrap interval on the
 * difference. Fixtures in tests are synthetic.
 */
export function evaluateAgainstBaseline(items, { k = 5, bootstrap = 400, seed = 13, minItems = 20 } = {}) {
  if (!Array.isArray(items) || !items.length) throw new AirHotspotError('items are required', 'invalid_input');
  if (!Number.isInteger(k) || k < 1) throw new AirHotspotError('k must be a positive integer', 'invalid_input');
  const m = precisionAtK(items, 'modelScore', k);
  const b = precisionAtK(items, 'baselineScore', k);
  const rnd = seededRandom(seed);
  const diffs = [];
  for (let i = 0; i < bootstrap; i += 1) {
    const re = items.map(() => items[Math.floor(rnd() * items.length)]);
    const mm = precisionAtK(re, 'modelScore', k); const bb = precisionAtK(re, 'baselineScore', k);
    diffs.push(mm.hits / mm.k - bb.hits / bb.k);
  }
  diffs.sort((x, y) => x - y);
  const ci = [round(diffs[Math.floor(0.025 * (bootstrap - 1))]), round(diffs[Math.ceil(0.975 * (bootstrap - 1))])];
  const verdict = items.length < minItems ? 'too_few_items' : ci[0] > 0 ? 'zones_better' : ci[1] < 0 ? 'baseline_better' : 'inconclusive';
  return {
    n: items.length, k,
    model: { precisionAtK: round(m.hits / m.k), ci95: wilson(m.hits, m.k) },
    baseline: { precisionAtK: round(b.hits / b.k), ci95: wilson(b.hits, b.k) },
    difference: { value: round(m.hits / m.k - b.hits / b.k), ci95: ci, bootstrap, seed },
    verdict, caveat: 'Synthetic or retrospective field outcomes only; not evidence of field performance.',
  };
}

// ---------------------------------------------------------------------------
// 5. Roles, audit, overrides, corrections and field validation
// ---------------------------------------------------------------------------

export const ROLES = Object.freeze(['public', 'ward_officer', 'analyst', 'inspector', 'supervisor', 'auditor', 'admin']);
const PERMISSIONS = Object.freeze({
  public: ['view_public_report'],
  ward_officer: ['view_public_report', 'view_zone_detail', 'request_correction'],
  analyst: ['view_public_report', 'view_zone_detail', 'run_analysis', 'export_report', 'request_correction'],
  inspector: ['view_public_report', 'view_zone_detail', 'record_field_validation'],
  supervisor: ['view_public_report', 'view_zone_detail', 'export_report', 'apply_override', 'resolve_correction', 'assign_inspection'],
  auditor: ['view_public_report', 'view_zone_detail', 'view_audit'],
  admin: ['view_public_report', 'view_zone_detail', 'configure_rules', 'view_audit'],
});

export function can(role, action) {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, role) && PERMISSIONS[role].includes(action);
}
function requireRole(role, action) {
  if (!can(role, action)) throw new AirHotspotError(`role ${String(role)} may not ${action}`, 'forbidden');
}

export const GENESIS = '0'.repeat(64);

export function createAuditLog({ now = () => new Date().toISOString(), salt = 'air-hotspot-audit' } = {}) {
  const entries = [];
  const pseudo = (actorId) => sha256Hex(`${salt}|${String(actorId)}`).slice(0, 16);
  return {
    pseudonym: pseudo,
    append({ action, role, actorId, subject = null, codes = [] }) {
      if (!CODE_RE.test(String(action))) throw new AirHotspotError('bad action code', 'invalid_input');
      if (codes.some((c) => !CODE_RE.test(String(c)))) throw new AirHotspotError('bad reason code', 'invalid_input');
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

export function applyOverride({ zoneId: zid, action, reasonCode, actorId, role }, audit, now = () => new Date().toISOString()) {
  requireRole(role, 'apply_override');
  if (!/^zone-c-?\d+_-?\d+$/.test(String(zid))) throw new AirHotspotError('bad zone id', 'invalid_input');
  if (!OVERRIDE_ACTIONS.includes(action)) throw new AirHotspotError('bad override action', 'invalid_input');
  if (!CODE_RE.test(String(reasonCode))) throw new AirHotspotError('a reason code is required', 'invalid_input');
  const entry = audit.append({ action: `override_${action}`, role, actorId, subject: zid, codes: [reasonCode] });
  return { zoneId: zid, action, reasonCode, role, actor: entry.actor, at: now() };
}

const CORRECTABLE = Object.freeze({ reading: ['void'], complaint: ['void'], sensor: ['status'] });

/** Four-eyes correction desk. Corrections are applied as a view; originals are never edited. */
export function createCorrectionDesk(audit) {
  const items = [];
  return {
    open({ kind, recordId, field, value, reasonCode, actorId, role }) {
      requireRole(role, 'request_correction');
      if (!CORRECTABLE[kind] || !CORRECTABLE[kind].includes(field)) throw new AirHotspotError('field cannot be corrected', 'invalid_input');
      if (!ID_RE.test(String(recordId)) || !CODE_RE.test(String(reasonCode))) throw new AirHotspotError('bad id or reason code', 'invalid_input');
      if (field === 'status' && !SENSOR_STATUSES.includes(value)) throw new AirHotspotError('bad status', 'invalid_input');
      const item = { id: `corr-${items.length + 1}`, kind, recordId, field, value: field === 'void' ? true : value, reasonCode, status: 'open', openedBy: audit.pseudonym(actorId), resolvedBy: null, decision: null };
      items.push(item);
      audit.append({ action: 'correction_opened', role, actorId, subject: item.id, codes: [reasonCode] });
      return { ...item };
    },
    resolve(id, { decision, reasonCode, actorId, role }) {
      requireRole(role, 'resolve_correction');
      const item = items.find((i) => i.id === id);
      if (!item) throw new AirHotspotError('unknown correction', 'not_found');
      if (item.status !== 'open') throw new AirHotspotError('correction already resolved', 'conflict');
      if (audit.pseudonym(actorId) === item.openedBy) throw new AirHotspotError('requester cannot resolve their own correction', 'forbidden');
      if (!['accepted', 'rejected'].includes(decision) || !CODE_RE.test(String(reasonCode))) throw new AirHotspotError('bad decision', 'invalid_input');
      item.status = decision; item.decision = reasonCode; item.resolvedBy = audit.pseudonym(actorId);
      audit.append({ action: `correction_${decision}`, role, actorId, subject: id, codes: [reasonCode] });
      return { ...item };
    },
    list: () => items.map((i) => ({ ...i })),
  };
}

export function applyCorrections(records, corrections) {
  const accepted = corrections.filter((c) => c.status === 'accepted');
  const idOf = { sensors: 'sensorId', readings: 'id', complaints: 'id' };
  const kindOf = { sensors: 'sensor', readings: 'reading', complaints: 'complaint' };
  const out = { ...records };
  for (const key of Object.keys(idOf)) {
    out[key] = (records[key] || []).flatMap((r) => {
      const mine = accepted.filter((c) => c.kind === kindOf[key] && c.recordId === r[idOf[key]]);
      if (mine.some((c) => c.field === 'void')) return [];
      let next = r;
      for (const c of mine) if (c.field === 'status') next = { ...next, status: c.value };
      return [next];
    });
  }
  return out;
}

/**
 * A field inspector records what was actually found. Only this step can move a zone's
 * attribution beyond "not_established", and only to a category an inspector observed.
 * It still creates no penalty or order.
 */
export function recordFieldValidation(zone, { outcome, sourceCategory = null, reasonCode, actorId, role }, audit) {
  requireRole(role, 'record_field_validation');
  if (!FIELD_OUTCOMES.includes(outcome)) throw new AirHotspotError('bad outcome', 'invalid_input');
  if (!CODE_RE.test(String(reasonCode))) throw new AirHotspotError('a reason code is required', 'invalid_input');
  if (outcome === 'source_found' && !SOURCE_CATEGORIES.includes(sourceCategory)) throw new AirHotspotError('source_found needs a source category', 'invalid_input');
  if (outcome !== 'source_found' && sourceCategory !== null) throw new AirHotspotError('only source_found carries a category', 'invalid_input');
  audit.append({ action: `field_${outcome}`, role, actorId, subject: zone.zoneId, codes: [reasonCode] });
  const listed = outcome === 'source_found' && zone.candidateSources.some((c) => c.category === sourceCategory);
  return {
    zoneId: zone.zoneId, outcome, sourceCategory,
    attribution: outcome === 'source_found' ? (listed ? 'field_confirmed_listed_candidate' : 'field_confirmed_unlisted_source') : outcome === 'no_source_found' ? 'not_confirmed_in_field' : 'not_established',
    confirmed: outcome === 'source_found',
    enforcementAllowed: false,
    note: 'Field observation only. Any enforcement is a separate human and legal process.',
  };
}

// ---------------------------------------------------------------------------
// 6. Reports and export
// ---------------------------------------------------------------------------

const band = (v, bands) => (v === null ? 'unknown' : v >= bands.high ? 'high' : v >= bands.moderate ? 'moderate' : 'low');

/**
 * Public view: per ward air band from the city's own approved sensors, complaint counts above a
 * minimum size and data currency. No cell ids, tiers, candidate sources or reporter data.
 */
export function buildReport(analysis, { audience = 'public', role = 'public', wardFilter = null } = {}) {
  const detail = audience === 'officer';
  requireRole(role, detail ? 'view_zone_detail' : 'view_public_report');
  const min = analysis.config.publicMinCell;
  const zones = analysis.zones.filter((z) => !wardFilter || z.wardId === wardFilter);
  if (detail) {
    return {
      schemaVersion: SCHEMA_VERSION, audience: 'officer', asOf: analysis.asOf, window: analysis.window,
      rows: zones.map((z) => ({ zoneId: z.zoneId, wardId: z.wardId ?? 'unmapped', rank: z.rank, tier: z.tier, overridden: Boolean(z.manualOverride), priority: z.priorityScore, confidence: z.confidence.level, rulesFired: z.rules.filter((r) => r.fired).map((r) => r.ruleId), candidateCategories: [...new Set(z.candidateSources.map((c) => c.category))], attribution: z.attribution, freshness: z.freshness.state, caveats: z.caveats })),
      notice: 'Suggested inspection zones. Correlation is not attribution; field validation is required before any action.', limitations: analysis.dataQuality.limitations,
    };
  }
  const byWard = new Map();
  for (const z of zones) {
    const k = z.wardId ?? 'unmapped';
    const e = byWard.get(k) || { maxMean: null, complaints: 0, fresh: true };
    if (z.measurement.maxHourlyMeanUgm3 !== null) e.maxMean = e.maxMean === null ? z.measurement.maxHourlyMeanUgm3 : Math.max(e.maxMean, z.measurement.maxHourlyMeanUgm3);
    e.complaints += z.rules[2].evidence.complaints;
    if (z.freshness.state !== 'fresh') e.fresh = false;
    byWard.set(k, e);
  }
  return {
    schemaVersion: SCHEMA_VERSION, audience: 'public', asOf: analysis.asOf, window: analysis.window,
    rows: [...byWard.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([wardId, e]) => ({ wardId, pm25Band: band(e.maxMean, analysis.config.publicBandsUgm3), complaintsInWindow: e.complaints < min ? `fewer than ${min}` : String(e.complaints), dataFreshness: e.fresh ? 'current' : 'out of date' })),
    notice: 'Readings come from approved low-cost sensors and are indicative. This is not an official air quality index or a health advisory.', limitations: analysis.dataQuality.limitations,
  };
}

const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function exportCsv(report, { role }, audit = null, actorId = 'unknown') {
  requireRole(role, 'export_report');
  if (!report.rows.length) return '';
  const cols = Object.keys(report.rows[0]);
  if (audit) audit.append({ action: 'report_exported', role, actorId, subject: report.audience, codes: [] });
  return [cols.join(','), ...report.rows.map((r) => cols.map((c) => csvCell(Array.isArray(r[c]) ? r[c].join(';') : r[c])).join(','))].join('\n');
}

export function describeForScreenReader(report) {
  const caption = `Air quality inspection summary as of ${report.asOf.slice(0, 10)}. ${report.notice}`;
  const lines = report.rows.map((r) => (report.audience === 'public'
    ? `Ward ${r.wardId}: particulate level ${r.pm25Band}, complaints ${r.complaintsInWindow}, data ${r.dataFreshness}.`
    : `Zone ${r.zoneId}, rank ${r.rank}: ${String(r.tier).replace(/_/g, ' ')}${r.overridden ? ' (manual override)' : ''}, confidence ${r.confidence}, attribution ${String(r.attribution).replace(/_/g, ' ')}.`));
  return { lang: 'en', caption, columns: report.rows[0] ? Object.keys(report.rows[0]) : [], lines };
}

// ---------------------------------------------------------------------------
// 7. Feed loading with fallback
// ---------------------------------------------------------------------------

export async function loadFeeds(fetchers, { timeoutMs = 3000, snapshots = {}, now = () => Date.now() } = {}) {
  const data = {};
  const status = {};
  await Promise.all(Object.entries(fetchers).map(async ([name, fn]) => {
    let timer;
    try {
      const res = await Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new AirHotspotError('timeout', 'timeout')), timeoutMs); }),
      ]);
      if (!Array.isArray(res)) throw new AirHotspotError('feed returned a non-array', 'bad_feed');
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
