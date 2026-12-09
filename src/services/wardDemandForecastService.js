/**
 * Ward-level civic service demand forecasting (#2768).
 *
 * A pure, deterministic, dependency-free engine that forecasts WEEKLY service demand
 * (ticket counts) per ward and service category (sanitation, maintenance, ...) from
 * historical AGGREGATES, weekly seasonality and a public-event calendar.
 *
 *  - Input is one row per ward, category and ISO week (Monday start). Row level tickets,
 *    complainant data, households and addresses are rejected by a strict key whitelist,
 *    so the module cannot be used to infer the behaviour of a household.
 *  - Model (versioned): multiplicative seasonal index per week of the cycle (default 52
 *    weeks, needs two full cycles), simple exponential smoothing of the deseasonalised
 *    series (alpha chosen by one-step SSE on a fixed grid), and an event multiplier per
 *    event type that is ESTIMATED from history (shrunk to 1, applied only when enough
 *    event weeks were observed). Nothing is hard coded about festivals or holidays.
 *  - Uncertainty: 80 percent and 95 percent intervals from in-sample one-step residuals,
 *    widened with the horizon. Intervals are approximate and are checked by `backtest`.
 *  - Baselines: seasonal naive and 4-week moving average. `backtest` compares the model
 *    with them (rolling origin), and `forecastWard` falls back to the better baseline when
 *    the model does not beat it or when history is too short for seasonality.
 *  - Every forecast carries schema/model/rule versions, source timestamps, freshness,
 *    confidence factors, assumptions and a plain-language summary. Forecasts are advisory:
 *    they never decide eligibility, enforcement or denial of resources.
 *  - Manual overrides, source-data corrections, role based views, public small-cell
 *    suppression, CSV export (formula-injection safe) and a hash-chained audit log are
 *    included. No storage, no network and no UI: wire these in later.
 *
 * Weeks are UTC dates. The seasonal cycle is counted in weeks since the first week of the
 * series, so a 52 week cycle drifts by about one day per year against the calendar year.
 * That is documented in docs/ward-demand-forecasting.md.
 */

export const SCHEMA_VERSION = 'ward-demand-aggregate/1';
export const MODEL_VERSION = 'ward-demand-ses-seasonal/1';
export const RULESET_VERSION = 'ward-demand-rules/1';

export const SERVICE_CATEGORIES = Object.freeze([
  'sanitation',
  'waste_collection',
  'drainage',
  'road_maintenance',
  'street_lighting',
  'water_supply',
]);

export const ROLES = Object.freeze(['public', 'ward_officer', 'planner', 'admin']);

export const DEFAULT_OPTIONS = Object.freeze({
  seasonLength: 52,
  minCycles: 2,
  horizonWeeks: 8,
  maxHorizonWeeks: 26,
  maxGapWeeks: 3,
  maxMissingFraction: 0.15,
  staleAfterDays: 21,
  minEventObservations: 3,
  eventShrinkWeight: 2,
  minPublicCell: 5,
  backtestWeeks: 12,
  alphaGrid: Object.freeze([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]),
  maxOverrideRatio: 3,
  maxRecords: 200000,
});

const ALLOWED_KEYS = new Set([
  'wardId',
  'category',
  'weekStart',
  'count',
  'sourceId',
  'sourceTimestamp',
]);

// Keys that look like personal or household level data. Rejected with a specific reason.
const FORBIDDEN_KEY_PATTERN =
  /(name|phone|mobile|email|aadhaar|aadhar|pan|address|household|family|complainant|citizen|user|ticketid|device|ip|lat|lng|lon|geo|biometric|caste|religion)/i;

const WARD_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const DAY_MS = 86400000;
const WEEK_MS = 7 * DAY_MS;
const Z80 = 1.2816;
const Z95 = 1.96;
const SEASON_FLOOR = 0.05;

// ---------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------

export function parseIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const dt = new Date(t);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return t;
}

export function formatIsoDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isMonday(value) {
  const t = parseIsoDate(value);
  return t !== null && new Date(t).getUTCDay() === 1;
}

export function addWeeks(value, weeks) {
  const t = parseIsoDate(value);
  if (t === null) throw new RangeError('invalid_date');
  return formatIsoDate(t + weeks * WEEK_MS);
}

function weeksBetween(a, b) {
  return Math.round((parseIsoDate(b) - parseIsoDate(a)) / WEEK_MS);
}

function parseTimestamp(value) {
  if (typeof value !== 'string') return null;
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/.test(value)) return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

function mergeOptions(options) {
  return { ...DEFAULT_OPTIONS, ...(options || {}) };
}

function round(value, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

// ---------------------------------------------------------------------------------
// Validation and normalisation of aggregate rows
// ---------------------------------------------------------------------------------

export function validateAggregateRecord(record, options = {}) {
  const errors = [];
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return { ok: false, errors: ['record_not_object'] };
  }
  const categories = options.categories || SERVICE_CATEGORIES;
  for (const key of Object.keys(record)) {
    if (ALLOWED_KEYS.has(key)) continue;
    errors.push(FORBIDDEN_KEY_PATTERN.test(key) ? `forbidden_personal_field:${key}` : `unknown_field:${key}`);
  }
  if (typeof record.wardId !== 'string' || !WARD_PATTERN.test(record.wardId)) errors.push('invalid_ward_id');
  if (!categories.includes(record.category)) errors.push('invalid_category');
  if (typeof record.weekStart !== 'string' || parseIsoDate(record.weekStart) === null) {
    errors.push('invalid_week_start');
  } else if (!isMonday(record.weekStart)) {
    errors.push('week_start_not_monday');
  }
  if (!Number.isInteger(record.count) || record.count < 0 || record.count > 1000000) errors.push('invalid_count');
  if (typeof record.sourceId !== 'string' || record.sourceId.length === 0 || record.sourceId.length > 64) {
    errors.push('invalid_source_id');
  }
  if (parseTimestamp(record.sourceTimestamp) === null) errors.push('invalid_source_timestamp');
  return { ok: errors.length === 0, errors };
}

/**
 * Validate and de-duplicate rows. Identical duplicates are dropped (idempotent re-import).
 * A duplicate with a different count is a conflict: the first row is kept and the later
 * row is rejected so that a human can resolve it through the correction workflow.
 */
export function normalizeAggregates(records, options = {}) {
  const opts = mergeOptions(options);
  if (!Array.isArray(records)) throw new TypeError('records_must_be_array');
  if (records.length > opts.maxRecords) throw new RangeError('too_many_records');
  const accepted = [];
  const rejected = [];
  const seen = new Map();
  let duplicatesDropped = 0;
  let latestSourceTimestamp = null;
  const sources = new Set();
  records.forEach((record, index) => {
    const check = validateAggregateRecord(record, opts);
    if (!check.ok) {
      rejected.push({ index, reasons: check.errors });
      return;
    }
    const key = `${record.wardId}|${record.category}|${record.weekStart}`;
    if (seen.has(key)) {
      if (seen.get(key) === record.count) {
        duplicatesDropped += 1;
      } else {
        rejected.push({ index, reasons: ['conflicting_duplicate'] });
      }
      return;
    }
    seen.set(key, record.count);
    accepted.push({
      wardId: record.wardId,
      category: record.category,
      weekStart: record.weekStart,
      count: record.count,
      sourceId: record.sourceId,
      sourceTimestamp: record.sourceTimestamp,
    });
    sources.add(record.sourceId);
    const ts = parseTimestamp(record.sourceTimestamp);
    if (latestSourceTimestamp === null || ts > latestSourceTimestamp) latestSourceTimestamp = ts;
  });
  return {
    accepted,
    rejected,
    duplicatesDropped,
    provenance: {
      schemaVersion: SCHEMA_VERSION,
      sources: [...sources].sort(),
      latestSourceTimestamp: latestSourceTimestamp === null ? null : new Date(latestSourceTimestamp).toISOString(),
    },
  };
}

/**
 * Build a consecutive weekly series for one ward and category. Gaps of up to
 * `maxGapWeeks` are linearly interpolated and flagged; a longer gap splits the series
 * and only the most recent contiguous run is used (older data is reported, not hidden).
 */
export function buildWeeklySeries(rows, options = {}) {
  const opts = mergeOptions(options);
  const sorted = [...rows].sort((a, b) => (a.weekStart < b.weekStart ? -1 : a.weekStart > b.weekStart ? 1 : 0));
  if (sorted.length === 0) {
    return { weekStarts: [], values: [], imputed: [], imputedCount: 0, droppedEarlierWeeks: 0 };
  }
  const weekStarts = [];
  const values = [];
  const imputed = [];
  let droppedEarlierWeeks = 0;
  for (const row of sorted) {
    if (weekStarts.length === 0) {
      weekStarts.push(row.weekStart);
      values.push(row.count);
      imputed.push(false);
      continue;
    }
    const last = weekStarts[weekStarts.length - 1];
    const gap = weeksBetween(last, row.weekStart) - 1;
    if (gap > opts.maxGapWeeks) {
      droppedEarlierWeeks += weekStarts.length;
      weekStarts.length = 0;
      values.length = 0;
      imputed.length = 0;
      weekStarts.push(row.weekStart);
      values.push(row.count);
      imputed.push(false);
      continue;
    }
    const prev = values[values.length - 1];
    for (let g = 1; g <= gap; g += 1) {
      weekStarts.push(addWeeks(last, g));
      values.push(round(prev + ((row.count - prev) * g) / (gap + 1), 4));
      imputed.push(true);
    }
    weekStarts.push(row.weekStart);
    values.push(row.count);
    imputed.push(false);
  }
  return {
    weekStarts,
    values,
    imputed,
    imputedCount: imputed.filter(Boolean).length,
    droppedEarlierWeeks,
  };
}

// ---------------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------------

/**
 * Public-event calendar entries are {id, type, label, startDate, endDate, wardIds?}.
 * `wardIds` omitted or empty means city-wide.
 */
export function validateEvent(event) {
  const errors = [];
  if (!event || typeof event !== 'object') return { ok: false, errors: ['event_not_object'] };
  if (typeof event.id !== 'string' || event.id.length === 0 || event.id.length > 64) errors.push('invalid_id');
  if (typeof event.type !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(event.type)) errors.push('invalid_type');
  const s = parseIsoDate(event.startDate);
  const e = parseIsoDate(event.endDate);
  if (s === null) errors.push('invalid_start_date');
  if (e === null) errors.push('invalid_end_date');
  if (s !== null && e !== null && e < s) errors.push('end_before_start');
  if (s !== null && e !== null && e - s > 60 * DAY_MS) errors.push('event_too_long');
  if (event.wardIds !== undefined && !(Array.isArray(event.wardIds) && event.wardIds.every((w) => typeof w === 'string'))) {
    errors.push('invalid_ward_ids');
  }
  return { ok: errors.length === 0, errors };
}

function eventTypesForWeek(weekStart, wardId, events) {
  const start = parseIsoDate(weekStart);
  const end = start + 6 * DAY_MS;
  const types = new Set();
  for (const ev of events) {
    if (ev.wardIds && ev.wardIds.length > 0 && !ev.wardIds.includes(wardId)) continue;
    if (parseIsoDate(ev.startDate) <= end && parseIsoDate(ev.endDate) >= start) types.add(ev.type);
  }
  return [...types].sort();
}

// ---------------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------------

function mean(xs) {
  return xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
}

function seasonalFactors(values, m) {
  const cycles = Math.floor(values.length / m);
  const sums = new Array(m).fill(0);
  for (let c = 0; c < cycles; c += 1) {
    const slice = values.slice(c * m, (c + 1) * m);
    const cycleMean = mean(slice);
    for (let p = 0; p < m; p += 1) sums[p] += cycleMean > 0 ? slice[p] / cycleMean : 1;
  }
  const raw = sums.map((s) => Math.max(SEASON_FLOOR, s / cycles));
  const norm = mean(raw);
  return raw.map((r) => r / norm);
}

function maskEventWeeks(values, eventTypesByIndex) {
  const n = values.length;
  const isEvent = (i) => (eventTypesByIndex[i] || []).length > 0;
  return values.map((v, i) => {
    if (!isEvent(i)) return v;
    let lo = i - 1;
    while (lo >= 0 && isEvent(lo)) lo -= 1;
    let hi = i + 1;
    while (hi < n && isEvent(hi)) hi += 1;
    const near = [];
    if (lo >= 0) near.push(values[lo]);
    if (hi < n) near.push(values[hi]);
    return near.length === 0 ? v : mean(near);
  });
}

function runSmoothing(deseasonalised, alpha) {
  let level = mean(deseasonalised.slice(0, Math.min(4, deseasonalised.length)));
  const levelBefore = [];
  let sse = 0;
  for (let i = 0; i < deseasonalised.length; i += 1) {
    levelBefore.push(level);
    if (i >= 4) sse += (deseasonalised[i] - level) ** 2;
    level = level + alpha * (deseasonalised[i] - level);
  }
  return { level, levelBefore, sse };
}

/**
 * Fit the model. `eventTypesByIndex` is an array (per history week) of event type arrays.
 * Returns everything needed to forecast. Throws RangeError('insufficient_history') when the
 * series is too short for the requested seasonality.
 */
export function fitModel(values, eventTypesByIndex, options = {}) {
  const opts = mergeOptions(options);
  const m = opts.seasonLength;
  const n = values.length;
  const seasonal = m > 1 && n >= opts.minCycles * m;
  if (n < 8) throw new RangeError('insufficient_history');
  const flatFactors = new Array(Math.max(m, 1)).fill(1);
  const factorsFor = (series) => (seasonal ? seasonalFactors(series, m) : flatFactors);
  const fitPass = (series, factors) => {
    const des = series.map((v, i) => v / (seasonal ? factors[i % m] : 1));
    let best = null;
    for (const alpha of opts.alphaGrid) {
      const run = runSmoothing(des, alpha);
      if (best === null || run.sse < best.run.sse - 1e-12) best = { alpha, run };
    }
    return best;
  };

  // Pass 1: event weeks are masked (replaced by the mean of the nearest non-event weeks) so
  // that an event cannot be absorbed into the seasonal pattern or the level. Used only to
  // estimate event multipliers against the ACTUAL values.
  const masked = maskEventWeeks(values, eventTypesByIndex);
  const factors1 = factorsFor(masked);
  const first = fitPass(masked, factors1);
  const factor1At = (i) => (seasonal ? factors1[i % m] : 1);
  const eventMultipliers = {};
  const byType = new Map();
  for (let i = 4; i < n; i += 1) {
    const types = eventTypesByIndex[i] || [];
    if (types.length !== 1) continue;
    const expected = first.run.levelBefore[i] * factor1At(i);
    if (expected <= 0) continue;
    const list = byType.get(types[0]) || [];
    list.push(values[i] / expected);
    byType.set(types[0], list);
  }
  for (const [type, ratios] of [...byType.entries()].sort()) {
    const count = ratios.length;
    if (count >= opts.minEventObservations) {
      const multiplier = (ratios.reduce((a, b) => a + b, 0) + opts.eventShrinkWeight) / (count + opts.eventShrinkWeight);
      eventMultipliers[type] = { multiplier: round(multiplier, 4), observations: count, estimated: true };
    } else {
      eventMultipliers[type] = { multiplier: 1, observations: count, estimated: false };
    }
  }
  const eventFactor = (types) =>
    (types || []).reduce((acc, t) => acc * (eventMultipliers[t] ? eventMultipliers[t].multiplier : 1), 1);

  // Pass 2: remove the estimated event effect, then refit factors and level.
  const cleaned = values.map((v, i) => v / eventFactor(eventTypesByIndex[i]));
  const factors = factorsFor(cleaned);
  const factorAt = (i) => (seasonal ? factors[i % m] : 1);
  const second = fitPass(cleaned, factors);
  const residuals = [];
  for (let i = 4; i < n; i += 1) {
    const fitted = second.run.levelBefore[i] * factorAt(i) * eventFactor(eventTypesByIndex[i]);
    residuals.push(values[i] - fitted);
  }
  const sigma = Math.sqrt(mean(residuals.map((r) => r * r)));
  return {
    seasonal,
    seasonLength: m,
    factors: seasonal ? factors.map((f) => round(f, 4)) : null,
    alpha: second.alpha,
    level: second.run.level,
    sigma,
    n,
    eventMultipliers,
    factorAt,
    eventFactor,
  };
}

function modelForecastAt(model, h, types) {
  const i = model.n - 1 + h;
  const point = Math.max(0, model.level * model.factorAt(i) * model.eventFactor(types));
  const sd = model.sigma * Math.sqrt(1 + (h - 1) * model.alpha * model.alpha);
  return {
    point,
    lower80: Math.max(0, point - Z80 * sd),
    upper80: point + Z80 * sd,
    lower95: Math.max(0, point - Z95 * sd),
    upper95: point + Z95 * sd,
  };
}

function seasonalNaive(values, m, h) {
  const n = values.length;
  const idx = n - 1 + h - m * Math.ceil(h / m);
  return idx >= 0 && idx < n ? values[idx] : values[n - 1];
}

function movingAverage(values, window = 4) {
  return mean(values.slice(-window));
}

/**
 * Rolling-origin backtest (one step ahead) of the model against two baselines.
 * `eventTypesByIndex` must cover the whole series.
 */
export function backtest(values, eventTypesByIndex, options = {}) {
  const opts = mergeOptions(options);
  const n = values.length;
  const test = Math.min(opts.backtestWeeks, Math.max(0, n - 8));
  const rows = [];
  for (let t = n - test; t < n; t += 1) {
    const train = values.slice(0, t);
    let model;
    try {
      model = fitModel(train, eventTypesByIndex.slice(0, t), opts);
    } catch {
      continue;
    }
    const f = modelForecastAt(model, 1, eventTypesByIndex[t]);
    const actual = values[t];
    const naive = model.seasonal ? seasonalNaive(train, opts.seasonLength, 1) : train[train.length - 1];
    rows.push({
      actual,
      model: f.point,
      seasonalNaive: naive,
      movingAverage: movingAverage(train),
      covered80: actual >= f.lower80 && actual <= f.upper80,
    });
  }
  const mae = (key) => (rows.length === 0 ? null : round(mean(rows.map((r) => Math.abs(r.actual - r[key]))), 3));
  const result = {
    testPoints: rows.length,
    mae: { model: mae('model'), seasonalNaive: mae('seasonalNaive'), movingAverage: mae('movingAverage') },
    coverage80: rows.length === 0 ? null : round(rows.filter((r) => r.covered80).length / rows.length, 3),
  };
  if (rows.length === 0) {
    return { ...result, bestBaseline: null, modelBeatsBaseline: false };
  }
  const bestBaseline = result.mae.seasonalNaive <= result.mae.movingAverage ? 'seasonalNaive' : 'movingAverage';
  return {
    ...result,
    bestBaseline,
    modelBeatsBaseline: result.mae.model < result.mae[bestBaseline],
  };
}

// ---------------------------------------------------------------------------------
// Forecast
// ---------------------------------------------------------------------------------

function freshness(latestWeekStart, asOf, opts) {
  if (!asOf || parseIsoDate(asOf) === null) return { status: 'unknown', ageDays: null };
  const lastDay = parseIsoDate(latestWeekStart) + 6 * DAY_MS;
  const ageDays = Math.max(0, Math.round((parseIsoDate(asOf) - lastDay) / DAY_MS));
  return { status: ageDays > opts.staleAfterDays ? 'stale' : 'fresh', ageDays };
}

function confidenceFor({ weeks, seasonal, missingFraction, fresh, relWidth, opts }) {
  const factors = [
    { name: 'history_covers_three_cycles', met: weeks >= 3 * opts.seasonLength && seasonal },
    { name: 'few_imputed_weeks', met: missingFraction <= 0.05 },
    { name: 'data_fresh', met: fresh === 'fresh' },
    { name: 'narrow_interval', met: relWidth !== null && relWidth <= 0.5 },
  ];
  const met = factors.filter((f) => f.met).length;
  return { label: met >= 4 ? 'high' : met >= 2 ? 'medium' : 'low', factors };
}

/**
 * Forecast one ward and category.
 *
 * @param {object} input {records, wardId, category, events?, asOf?, horizonWeeks?, options?}
 * Records may contain several wards and categories; only the requested ones are used.
 */
export function forecastWard(input) {
  const opts = mergeOptions(input.options);
  const { wardId, category } = input;
  const horizon = Number.isInteger(input.horizonWeeks) ? input.horizonWeeks : opts.horizonWeeks;
  if (horizon < 1 || horizon > opts.maxHorizonWeeks) throw new RangeError('invalid_horizon');
  if (typeof wardId !== 'string' || !WARD_PATTERN.test(wardId)) throw new RangeError('invalid_ward_id');
  if (!SERVICE_CATEGORIES.includes(category)) throw new RangeError('invalid_category');

  const events = [];
  const eventErrors = [];
  (input.events || []).forEach((ev, i) => {
    const v = validateEvent(ev);
    if (v.ok) events.push(ev);
    else eventErrors.push({ index: i, reasons: v.errors });
  });

  const normalized = normalizeAggregates(input.records || [], opts);
  const rows = normalized.accepted.filter((r) => r.wardId === wardId && r.category === category);
  const base = {
    wardId,
    category,
    versions: { schema: SCHEMA_VERSION, model: MODEL_VERSION, rules: RULESET_VERSION },
    advisory: true,
    asOf: input.asOf || null,
    provenance: normalized.provenance,
    dataQuality: {
      rowsUsed: rows.length,
      rowsRejected: normalized.rejected.length,
      duplicatesDropped: normalized.duplicatesDropped,
      eventsRejected: eventErrors,
    },
    overrides: [],
  };

  if (rows.length === 0) {
    return {
      ...base,
      status: 'no_data',
      method: 'manual_fallback',
      points: [],
      summary: manualFallbackText(wardId, category, 'no data'),
    };
  }

  const series = buildWeeklySeries(rows, opts);
  const weeks = series.values.length;
  const fresh = freshness(series.weekStarts[weeks - 1], input.asOf, opts);
  const missingFraction = weeks === 0 ? 1 : series.imputedCount / weeks;
  const typesByIndex = series.weekStarts.map((w) => eventTypesForWeek(w, wardId, events));
  const lastWeek = series.weekStarts[weeks - 1];
  const futureWeeks = Array.from({ length: horizon }, (_, k) => addWeeks(lastWeek, k + 1));
  const futureTypes = futureWeeks.map((w) => eventTypesForWeek(w, wardId, events));

  const dataQuality = {
    ...base.dataQuality,
    weeksInSeries: weeks,
    imputedWeeks: series.imputedCount,
    missingFraction: round(missingFraction, 4),
    earlierWeeksDroppedAfterGap: series.droppedEarlierWeeks,
    freshness: fresh,
  };

  if (weeks < 8 || missingFraction > opts.maxMissingFraction) {
    return {
      ...base,
      dataQuality,
      status: 'insufficient_data',
      method: 'manual_fallback',
      points: [],
      summary: manualFallbackText(wardId, category, weeks < 8 ? 'fewer than 8 consecutive weeks' : 'too many missing weeks'),
    };
  }

  const model = fitModel(series.values, typesByIndex, opts);
  const bt = backtest(series.values, typesByIndex, opts);
  const useModel = model.seasonal ? bt.modelBeatsBaseline : bt.modelBeatsBaseline || bt.testPoints === 0;
  const method = useModel ? 'seasonal_smoothing_model' : bt.bestBaseline === 'movingAverage' ? 'moving_average_baseline' : 'seasonal_naive_baseline';

  const points = futureWeeks.map((weekStart, k) => {
    const h = k + 1;
    const f = modelForecastAt(model, h, futureTypes[k]);
    let point = f.point;
    let lower80 = f.lower80;
    let upper80 = f.upper80;
    let lower95 = f.lower95;
    let upper95 = f.upper95;
    if (!useModel) {
      point = method === 'moving_average_baseline' ? movingAverage(series.values) : model.seasonal ? seasonalNaive(series.values, opts.seasonLength, h) : series.values[weeks - 1];
      const sd = model.sigma * Math.sqrt(h);
      lower80 = Math.max(0, point - Z80 * sd);
      upper80 = point + Z80 * sd;
      lower95 = Math.max(0, point - Z95 * sd);
      upper95 = point + Z95 * sd;
    }
    return {
      weekStart,
      point: round(point, 1),
      lower80: round(lower80, 1),
      upper80: round(upper80, 1),
      lower95: round(lower95, 1),
      upper95: round(upper95, 1),
      eventTypes: futureTypes[k],
      overridden: false,
    };
  });

  const first = points[0];
  const relWidth = first.point > 0 ? (first.upper95 - first.lower95) / (2 * first.point) : null;
  const confidence = confidenceFor({ weeks, seasonal: model.seasonal, missingFraction, fresh: fresh.status, relWidth, opts });
  const meanHistory = mean(series.values);

  const forecast = {
    ...base,
    dataQuality,
    status: 'ok',
    method,
    points,
    historyMeanWeekly: round(meanHistory, 2),
    confidence,
    model: {
      seasonal: model.seasonal,
      seasonLength: model.seasonLength,
      alpha: model.alpha,
      sigma: round(model.sigma, 3),
      eventMultipliers: model.eventMultipliers,
    },
    evaluation: bt,
    assumptions: [
      'Demand next weeks follows the same weekly pattern as past cycles.',
      model.seasonal
        ? 'Seasonal pattern estimated from at least two full cycles of aggregate history.'
        : 'History is shorter than two seasonal cycles, so no seasonal pattern is applied.',
      'Event effects are estimated from past event weeks and applied only when enough observations exist.',
      'Intervals are approximate and come from past one-step errors.',
      'Forecasts are advisory and must not be the sole basis for denying or reducing service.',
    ],
    fallbackGuidance: 'If the forecast looks wrong, use the manual staffing roster for the ward and file a correction request.',
  };
  forecast.summary = explainForecast(forecast);
  return forecast;
}

function manualFallbackText(wardId, category, reason) {
  return `No forecast for ward ${wardId}, ${category.replace(/_/g, ' ')}: ${reason}. Use the manual planning roster and file a data correction request if rows are missing.`;
}

/** Plain-language summary suitable for screen readers and the text alternative of a chart. */
export function explainForecast(forecast) {
  if (forecast.status !== 'ok') return forecast.summary;
  const p = forecast.points[0];
  const method =
    forecast.method === 'seasonal_smoothing_model'
      ? 'a seasonal smoothing model'
      : forecast.method === 'moving_average_baseline'
        ? 'a 4 week moving average (the model did not beat it in testing)'
        : 'last cycle values (the model did not beat them in testing)';
  const events = p.eventTypes.length > 0 ? ` An event of type ${p.eventTypes.join(', ')} overlaps this week.` : '';
  return (
    `Ward ${forecast.wardId}, ${forecast.category.replace(/_/g, ' ')}: about ${p.point} requests expected in the week of ${p.weekStart} ` +
    `(80 percent range ${p.lower80} to ${p.upper80}). Method: ${method}. Confidence: ${forecast.confidence.label}. ` +
    `Data freshness: ${forecast.dataQuality.freshness.status}.${events} This is an advisory estimate.`
  );
}

/** Forecast every ward and category found in the records, optionally filtered by ward ids. */
export function forecastAll(input) {
  const opts = mergeOptions(input.options);
  const normalized = normalizeAggregates(input.records || [], opts);
  const wardFilter = input.wardIds && input.wardIds.length > 0 ? new Set(input.wardIds) : null;
  const keys = new Set();
  for (const r of normalized.accepted) {
    if (wardFilter && !wardFilter.has(r.wardId)) continue;
    keys.add(`${r.wardId}|${r.category}`);
  }
  return [...keys]
    .sort()
    .map((k) => {
      const [wardId, category] = k.split('|');
      return forecastWard({ ...input, wardId, category });
    });
}

// ---------------------------------------------------------------------------------
// Roles, overrides, corrections, views, export, audit
// ---------------------------------------------------------------------------------

const PERMISSIONS = Object.freeze({
  public: ['view_public'],
  ward_officer: ['view_public', 'view_ward', 'export_ward', 'submit_correction'],
  planner: ['view_public', 'view_ward', 'view_all', 'export_ward', 'export_all', 'override', 'submit_correction'],
  admin: ['view_public', 'view_ward', 'view_all', 'export_ward', 'export_all', 'override', 'submit_correction', 'resolve_correction', 'read_audit'],
});

export function can(role, action) {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, role) && PERMISSIONS[role].includes(action);
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Small hash-chained audit log. FNV-1a is NOT cryptographic: it makes accidental edits and
 * naive tampering visible only. A deployment must store entries append-only and may swap
 * in SHA-256 (see evidenceCustodyLedgerExtension.js) without changing the interface.
 */
export function createAuditLog() {
  const entries = [];
  return {
    append(type, actorRole, actorId, at, details = {}) {
      const prev = entries.length === 0 ? '00000000' : entries[entries.length - 1].hash;
      const body = { seq: entries.length + 1, type, actorRole, actorId: String(actorId).slice(0, 64), at, details };
      const hash = fnv1a(prev + JSON.stringify(body));
      const entry = { ...body, prev, hash };
      entries.push(entry);
      return entry;
    },
    entries: () => entries.map((e) => ({ ...e })),
    verify() {
      let prev = '00000000';
      for (const e of entries) {
        const { prev: p, hash, ...body } = e;
        if (p !== prev || fnv1a(prev + JSON.stringify(body)) !== hash) return false;
        prev = hash;
      }
      return true;
    },
  };
}

/**
 * Record a manual override of one forecast week. The original numbers are kept next to
 * the override. Returns a NEW forecast; the input is not mutated.
 */
export function applyOverride(forecast, request, auditLog, options = {}) {
  const opts = mergeOptions(options);
  const { actorRole, actorId, weekStart, value, reason, at } = request || {};
  if (!can(actorRole, 'override')) throw new Error('forbidden');
  if (forecast.status !== 'ok') throw new Error('nothing_to_override');
  if (typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 500) throw new Error('reason_required');
  if (!Number.isFinite(value) || value < 0) throw new Error('invalid_value');
  const idx = forecast.points.findIndex((p) => p.weekStart === weekStart);
  if (idx < 0) throw new Error('week_not_in_forecast');
  const original = forecast.points[idx];
  const ceiling = Math.max(original.upper95, 1) * opts.maxOverrideRatio;
  if (value > ceiling) throw new Error('override_out_of_bounds');
  const record = {
    weekStart,
    originalPoint: original.point,
    overrideValue: round(value, 1),
    reason: reason.trim(),
    actorRole,
    actorId: String(actorId).slice(0, 64),
    at,
  };
  const points = forecast.points.map((p, i) => (i === idx ? { ...p, point: round(value, 1), overridden: true } : p));
  const next = { ...forecast, points, overrides: [...forecast.overrides, record] };
  next.summary = explainForecast(next);
  if (auditLog) auditLog.append('forecast_override', actorRole, actorId, at, { wardId: forecast.wardId, category: forecast.category, weekStart, from: original.point, to: record.overrideValue });
  return next;
}

/** Source-data correction workflow: open -> accepted | rejected. Pure state transitions. */
export function submitCorrection(request, auditLog) {
  const { actorRole, actorId, wardId, category, weekStart, proposedCount, reason, at } = request || {};
  if (!can(actorRole, 'submit_correction')) throw new Error('forbidden');
  if (!WARD_PATTERN.test(String(wardId)) || !SERVICE_CATEGORIES.includes(category) || !isMonday(weekStart)) throw new Error('invalid_target');
  if (!Number.isInteger(proposedCount) || proposedCount < 0 || proposedCount > 1000000) throw new Error('invalid_count');
  if (typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 500) throw new Error('reason_required');
  const correction = {
    id: `corr-${fnv1a(`${wardId}|${category}|${weekStart}|${proposedCount}|${at}`)}`,
    status: 'open',
    wardId,
    category,
    weekStart,
    proposedCount,
    reason: reason.trim(),
    submittedBy: String(actorId).slice(0, 64),
    submittedAt: at,
    resolution: null,
  };
  if (auditLog) auditLog.append('correction_submitted', actorRole, actorId, at, { id: correction.id, wardId, category, weekStart });
  return correction;
}

export function resolveCorrection(correction, decision, auditLog) {
  const { actorRole, actorId, accept, note, at } = decision || {};
  if (!can(actorRole, 'resolve_correction')) throw new Error('forbidden');
  if (correction.status !== 'open') throw new Error('already_resolved');
  if (typeof note !== 'string' || note.trim().length < 5) throw new Error('note_required');
  if (String(actorId) === correction.submittedBy) throw new Error('self_review_not_allowed');
  const next = {
    ...correction,
    status: accept ? 'accepted' : 'rejected',
    resolution: { by: String(actorId).slice(0, 64), at, note: note.trim() },
  };
  if (auditLog) auditLog.append('correction_resolved', actorRole, actorId, at, { id: correction.id, status: next.status });
  return next;
}

/** Apply accepted corrections to a copy of the records. Open or rejected ones are ignored. */
export function applyAcceptedCorrections(records, corrections, sourceId = 'correction', at = '1970-01-01T00:00:00Z') {
  const accepted = corrections.filter((c) => c.status === 'accepted');
  const out = records.map((r) => ({ ...r }));
  for (const c of accepted) {
    const row = out.find((r) => r.wardId === c.wardId && r.category === c.category && r.weekStart === c.weekStart);
    if (row) {
      row.count = c.proposedCount;
      row.sourceId = sourceId;
      row.sourceTimestamp = at;
    } else {
      out.push({ wardId: c.wardId, category: c.category, weekStart: c.weekStart, count: c.proposedCount, sourceId, sourceTimestamp: at });
    }
  }
  return out;
}

/**
 * Role-aware projection. Public viewers get ranges only and nothing for small cells
 * (historical mean below `minPublicCell` per week), and never see override actors.
 */
export function projectForRole(forecast, role, options = {}) {
  const opts = mergeOptions(options);
  if (!ROLES.includes(role)) throw new Error('forbidden');
  if (role !== 'public') return forecast;
  if (forecast.status !== 'ok') {
    return { wardId: forecast.wardId, category: forecast.category, status: forecast.status, summary: forecast.summary, advisory: true };
  }
  if (forecast.historyMeanWeekly < opts.minPublicCell) {
    return {
      wardId: forecast.wardId,
      category: forecast.category,
      status: 'suppressed',
      advisory: true,
      summary: `Ward ${forecast.wardId}, ${forecast.category.replace(/_/g, ' ')}: counts are below ${opts.minPublicCell} per week and are not shown to protect privacy.`,
    };
  }
  return {
    wardId: forecast.wardId,
    category: forecast.category,
    status: 'ok',
    advisory: true,
    versions: forecast.versions,
    asOf: forecast.asOf,
    freshness: forecast.dataQuality.freshness,
    confidence: forecast.confidence.label,
    points: forecast.points.map((p) => ({ weekStart: p.weekStart, point: Math.round(p.point), lower80: Math.floor(p.lower80), upper80: Math.ceil(p.upper80) })),
    summary: forecast.summary,
  };
}

function csvCell(value) {
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV export. Requires an export permission; ward officers may export only their wards. */
export function exportForecastsCsv(forecasts, role, allowedWardIds = []) {
  const all = can(role, 'export_all');
  if (!all && !can(role, 'export_ward')) throw new Error('forbidden');
  const header = ['ward_id', 'category', 'week_start', 'point', 'lower80', 'upper80', 'lower95', 'upper95', 'method', 'confidence', 'overridden', 'model_version'];
  const lines = [header.join(',')];
  for (const f of forecasts) {
    if (f.status !== 'ok') continue;
    if (!all && !allowedWardIds.includes(f.wardId)) continue;
    for (const p of f.points) {
      lines.push([f.wardId, f.category, p.weekStart, p.point, p.lower80, p.upper80, p.lower95, p.upper95, f.method, f.confidence.label, p.overridden, f.versions.model].map(csvCell).join(','));
    }
  }
  return `${lines.join('\n')}\n`;
}

/** Table rows for an accessible HTML table alternative to a chart. */
export function toTableRows(forecast) {
  if (forecast.status !== 'ok') return [];
  return forecast.points.map((p) => ({ week: p.weekStart, expected: p.point, low: p.lower80, high: p.upper80, note: p.overridden ? 'manually adjusted' : p.eventTypes.join(', ') }));
}

/**
 * Integration failure handling. `fetchAggregates` is injected (HTTP, DB, file). It is
 * retried up to `retries` times; if it still fails, `lastKnownGood` records are used and the
 * result is marked degraded. With neither, a manual-fallback result is returned.
 */
export async function forecastWithFallback({ fetchAggregates, lastKnownGood, retries = 2, ...rest }) {
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const records = await fetchAggregates();
      return { degraded: false, attempts: attempt + 1, forecast: forecastWard({ ...rest, records }) };
    } catch (err) {
      lastError = err && err.message ? String(err.message).slice(0, 120) : 'fetch_failed';
    }
  }
  if (Array.isArray(lastKnownGood) && lastKnownGood.length > 0) {
    return {
      degraded: true,
      reason: 'source_unavailable_using_last_known_good',
      attempts: retries + 1,
      error: lastError,
      forecast: forecastWard({ ...rest, records: lastKnownGood }),
    };
  }
  return {
    degraded: true,
    reason: 'source_unavailable_no_cache',
    attempts: retries + 1,
    error: lastError,
    forecast: { wardId: rest.wardId, category: rest.category, status: 'no_data', method: 'manual_fallback', points: [], advisory: true, summary: manualFallbackText(rest.wardId, rest.category, 'data source unavailable') },
  };
}

// ---------------------------------------------------------------------------------
// Synthetic fixture generator (tests and demos only)
// ---------------------------------------------------------------------------------

/** Deterministic synthetic weekly counts. NOT real data. Seeded LCG, no Math.random. */
export function generateSyntheticAggregates({ wardId = 'W1', category = 'sanitation', startWeek = '2022-01-03', weeks = 156, base = 40, amplitude = 0.3, noise = 0.05, seed = 7, eventWeeks = [], eventLift = 1.4, season = 52, trend = 0 } = {}) {
  let state = seed >>> 0;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const rows = [];
  for (let i = 0; i < weeks; i += 1) {
    const seasonal = 1 + amplitude * Math.sin((2 * Math.PI * (i % season)) / season);
    const lift = (eventWeeks.includes(i) ? eventLift : 1) * (1 + trend * i);
    const jitter = 1 + noise * (rand() * 2 - 1);
    rows.push({
      wardId,
      category,
      weekStart: addWeeks(startWeek, i),
      count: Math.max(0, Math.round(base * seasonal * lift * jitter)),
      sourceId: 'synthetic-fixture',
      sourceTimestamp: '2025-01-01T00:00:00Z',
    });
  }
  return rows;
}
