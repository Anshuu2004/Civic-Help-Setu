/**
 * Rainfall, elevation and gauge evidence for the flood-depth workflow (#2748).
 *
 * A provider turns "what do we know about this area right now" into the exact inputs
 * that `fuseEvidence` in floodDepthEstimationService.js already accepts. Providers do
 * not judge freshness or validity: the estimation service does that, and lists every
 * input it drops. No provider here calls a network or needs an API key.
 *
 * Provider contract:
 *   provider.id                         short id, shown as provenance
 *   provider.getEvidence({ areaId, now }) -> Promise<{
 *     sensors:   [{ sensorId, depthCm, observedAt }],   gauge readings
 *     rain:      { mmPerHour, observedAt } | null,      latest rainfall intensity
 *     elevation: { siteM, localMeanM } | null,          low point vs local mean
 *     provenance:[{ kind, id, provider }]
 *   }>
 *
 * Shipped providers: synthetic fixtures (demo and tests), manual entry by authorised
 * officers (stored readings), and a composite that merges several providers. A real
 * IMD, CWC or municipal SCADA feed can be added later as one more provider.
 */

import { DEMO_EVIDENCE_FIXTURES } from '../data/floodDepthReportingSeed.js';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const MS_MIN = 60000;
export const OFFICIAL_READING_KINDS = Object.freeze(['gauge', 'rainfall', 'elevation']);
export const MAX_OFFICIAL_READING_AGE_MINUTES = 24 * 60;

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

function toMs(value) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) throw new TypeError('now must be a valid time');
  return ms;
}

export function emptyEvidence() {
  return { sensors: [], rain: null, elevation: null, provenance: [] };
}

/** Synthetic fixtures with relative times, so a demo works on any day. */
export function createSyntheticFixtureProvider(fixtures = DEMO_EVIDENCE_FIXTURES) {
  return {
    id: 'synthetic-fixtures',
    async getEvidence({ areaId, now }) {
      const nowMs = toMs(now);
      const f = fixtures[areaId];
      if (!f) return emptyEvidence();
      const at = (minutesAgo) => new Date(nowMs - minutesAgo * MS_MIN).toISOString();
      const sensors = (f.gauges || []).map((g) => ({ sensorId: g.gaugeId, depthCm: g.depthCm, observedAt: at(g.minutesAgo) }));
      const rain = f.rain ? { mmPerHour: f.rain.mmPerHour, observedAt: at(f.rain.minutesAgo) } : null;
      const elevation = f.elevation ? { siteM: f.elevation.siteM, localMeanM: f.elevation.localMeanM } : null;
      const provenance = [
        ...sensors.map((s) => ({ kind: 'gauge', id: s.sensorId, provider: 'synthetic-fixtures' })),
        ...(rain ? [{ kind: 'rainfall', id: null, provider: 'synthetic-fixtures' }] : []),
        ...(elevation ? [{ kind: 'elevation', id: null, provider: 'synthetic-fixtures' }] : []),
      ];
      return { sensors, rain, elevation, provenance };
    },
  };
}

/**
 * Pure: newest gauge reading per gauge, newest rainfall, newest elevation survey.
 * Gauge and rainfall readings older than 24 hours are ignored here (the service would
 * drop them as stale anyway); elevation is a survey value and has no age limit.
 */
export function evidenceFromReadings(readings, now) {
  const nowMs = toMs(now);
  const sorted = [...(readings || [])].sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
  const gauges = new Map();
  let rain = null;
  let elevation = null;
  for (const r of sorted) {
    const ageMin = (nowMs - Date.parse(r.observedAt)) / MS_MIN;
    if (r.kind === 'elevation' && !elevation) elevation = r;
    if (!(ageMin <= MAX_OFFICIAL_READING_AGE_MINUTES)) continue;
    if (r.kind === 'gauge' && !gauges.has(r.gaugeId)) gauges.set(r.gaugeId, r);
    if (r.kind === 'rainfall' && !rain) rain = r;
  }
  const sensors = [...gauges.values()].map((g) => ({ sensorId: g.gaugeId, depthCm: g.depthCm, observedAt: g.observedAt }));
  return {
    sensors,
    rain: rain ? { mmPerHour: rain.mmPerHour, observedAt: rain.observedAt } : null,
    elevation: elevation ? { siteM: elevation.siteM, localMeanM: elevation.localMeanM } : null,
    provenance: [
      ...[...gauges.values()].map((g) => ({ kind: 'gauge', id: g.gaugeId, provider: 'manual-entry', readingId: g.id || null })),
      ...(rain ? [{ kind: 'rainfall', id: null, provider: 'manual-entry', readingId: rain.id || null }] : []),
      ...(elevation ? [{ kind: 'elevation', id: null, provider: 'manual-entry', readingId: elevation.id || null }] : []),
    ],
  };
}

/** Officer-entered readings kept in the store. `listReadings({ areaId, limit })` returns newest first. */
export function createManualEntryProvider({ listReadings }) {
  if (typeof listReadings !== 'function') throw new TypeError('createManualEntryProvider needs listReadings');
  return {
    id: 'manual-entry',
    async getEvidence({ areaId, now }) {
      const readings = await listReadings({ areaId, limit: 100 });
      return evidenceFromReadings(readings, now);
    },
  };
}

/**
 * Merge providers in order. Later providers win: a gauge id keeps its newest reading,
 * rainfall keeps the newest reading, elevation is taken from the last provider that has
 * one (so a manual survey overrides a fixture). A provider that throws is skipped and
 * recorded as `unavailable`; the assessment then runs on what is left, which the
 * estimation service already handles.
 */
export function createCompositeProvider(providers) {
  return {
    id: 'composite',
    async getEvidence({ areaId, now }) {
      const out = emptyEvidence();
      const sensors = new Map();
      for (const provider of providers) {
        let e;
        try {
          e = await provider.getEvidence({ areaId, now });
        } catch {
          out.provenance.push({ kind: 'provider', id: provider.id, provider: provider.id, unavailable: true });
          continue;
        }
        for (const s of e.sensors || []) {
          const prior = sensors.get(s.sensorId);
          if (!prior || Date.parse(s.observedAt) >= Date.parse(prior.observedAt)) sensors.set(s.sensorId, s);
        }
        if (e.rain && (!out.rain || Date.parse(e.rain.observedAt) >= Date.parse(out.rain.observedAt))) out.rain = e.rain;
        if (e.elevation) out.elevation = e.elevation;
        out.provenance.push(...(e.provenance || []));
      }
      out.sensors = [...sensors.values()];
      return out;
    },
  };
}

/**
 * Validate an official reading entered by an authorised officer. Returns
 * { ok, errors: [{ field, code }], reading }. The reading is only stored, never trusted
 * blindly: fusion still checks ranges and age and lists anything it drops.
 */
export function validateOfficialReading(input, { now, isKnownArea }) {
  const nowMs = toMs(now);
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: [{ field: 'body', code: 'invalid_body' }] };
  const allowed = new Set(['kind', 'areaId', 'gaugeId', 'depthCm', 'mmPerHour', 'siteM', 'localMeanM', 'observedAt']);
  for (const key of Object.keys(input)) if (!allowed.has(key)) errors.push({ field: key, code: 'unexpected_field' });
  const { kind, areaId } = input;
  if (!OFFICIAL_READING_KINDS.includes(kind)) errors.push({ field: 'kind', code: 'invalid_kind' });
  if (typeof areaId !== 'string' || !isKnownArea(areaId)) errors.push({ field: 'areaId', code: 'unknown_area' });
  const observedMs = input.observedAt === undefined && kind === 'elevation' ? nowMs : Date.parse(input.observedAt);
  if (!Number.isFinite(observedMs)) errors.push({ field: 'observedAt', code: 'invalid_time' });
  else if (observedMs > nowMs + MS_MIN) errors.push({ field: 'observedAt', code: 'in_future' });
  else if (kind !== 'elevation' && nowMs - observedMs > MAX_OFFICIAL_READING_AGE_MINUTES * MS_MIN) errors.push({ field: 'observedAt', code: 'too_old' });
  const reading = { kind, areaId, observedAt: Number.isFinite(observedMs) ? new Date(observedMs).toISOString() : null };
  if (kind === 'gauge') {
    if (typeof input.gaugeId !== 'string' || !ID_RE.test(input.gaugeId)) errors.push({ field: 'gaugeId', code: 'invalid_id' });
    if (!isNum(input.depthCm) || input.depthCm < 0 || input.depthCm > 1000) errors.push({ field: 'depthCm', code: 'out_of_range' });
    Object.assign(reading, { gaugeId: input.gaugeId, depthCm: input.depthCm });
  } else if (kind === 'rainfall') {
    if (!isNum(input.mmPerHour) || input.mmPerHour < 0 || input.mmPerHour > 500) errors.push({ field: 'mmPerHour', code: 'out_of_range' });
    reading.mmPerHour = input.mmPerHour;
  } else if (kind === 'elevation') {
    if (!isNum(input.siteM) || input.siteM < -500 || input.siteM > 9000) errors.push({ field: 'siteM', code: 'out_of_range' });
    if (!isNum(input.localMeanM) || input.localMeanM < -500 || input.localMeanM > 9000) errors.push({ field: 'localMeanM', code: 'out_of_range' });
    Object.assign(reading, { siteM: input.siteM, localMeanM: input.localMeanM });
  }
  return errors.length ? { ok: false, errors } : { ok: true, errors: [], reading };
}
