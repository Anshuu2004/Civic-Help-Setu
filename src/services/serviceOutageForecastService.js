/**
 * Public service outage prediction and citizen fallback recommender (#2832).
 *
 * A pure, dependency-free core with an injectable clock. It does two separate jobs:
 *
 * 1. FORECAST. From service health samples (success rate and p95 latency over time) it
 *    computes a transparent risk score: robust z-scores against the service's own
 *    baseline (median and MAD), a trend, and a count of recent breaches of the success
 *    target, combined with a logistic function. The weights are hand-set defaults and
 *    NOT fitted to real outages, so the score is a ranking signal, not a calibrated
 *    probability, until `fitCalibration` is run on real labelled history. Too little or
 *    too old data gives `insufficient`, never "low risk". Alerts use hysteresis and a
 *    minimum hold so they do not flap. A prediction is never an outage declaration: only
 *    an operator can declare one, with a reason.
 *
 * 2. FALLBACKS. Alternative channels (office, phone, other portal, paper form) are
 *    submitted by an editor and validated by a different verifier, with evidence, an
 *    expiry and revocation. Only channels that are currently verified are called
 *    "verified"; unverified ones are hidden by default and, if shown, carry a plain
 *    "not verified" label. With no verified channel the recommender gives generic
 *    guidance and invents no contact.
 *
 * Privacy: health samples are aggregate service metrics with no personal data. A
 * recommendation request carries only a service id and optional coarse needs; nothing
 * about the requester is stored. No network access or probing happens here.
 */

export const SCHEMA_VERSION = 1;

export const DEFAULT_CONFIG = Object.freeze({
  windowSize: 12,
  baselineMax: 96,
  minSamples: 12,
  minBaseline: 8,
  maxSampleAgeMs: 30 * 60 * 1000,
  sloSuccess: 0.95,
  breachWindow: 6,
  /** Hand-set, unfitted weights. See the module comment. */
  weights: Object.freeze({ bias: -4, errZ: 0.45, latZ: 0.2, trend: 1.0, breaches: 2.0 }),
  enterThreshold: 0.7,
  exitThreshold: 0.5,
  elevatedThreshold: 0.4,
  exitHoldSamples: 3,
  maxSamplesKept: 2000,
  sampleRetentionDays: 30,
  verifyMaxDays: 180,
  verifyDefaultDays: 90,
  showUnverified: false,
  maxChannelsPerService: 12,
});

const DAY_MS = 86400000;
const ID_RE = /^[a-z][a-z0-9_.-]{1,63}$/;
const fail = (error, detail) => ({ ok: false, error, ...(detail !== undefined ? { detail } : {}) });

export const CHANNEL_KINDS = Object.freeze(['offline_office', 'phone_helpline', 'alternate_portal', 'paper_form']);
export const NEEDS = Object.freeze(['no_internet', 'assistive', 'local_language', 'in_person']);

const PERMISSIONS = {
  collector: ['ingest'],
  operator: ['declare', 'resolve', 'acknowledge', 'outcome', 'purge', 'view_detail'],
  editor: ['submit_channel', 'update_channel', 'view_detail'],
  verifier: ['verify_channel', 'revoke_channel', 'view_detail'],
  auditor: ['export_audit', 'view_detail'],
  public: ['recommend'],
};

export function can(actor, permission) {
  return Boolean(
    actor &&
      typeof actor.role === 'string' &&
      Object.hasOwn(PERMISSIONS, actor.role) &&
      PERMISSIONS[actor.role].includes(permission),
  );
}

/* ---------------------------------------------------------------- hashing */

const K = new Uint32Array(64);
{
  const primes = [];
  for (let n = 2; primes.length < 64; n += 1) if (primes.every((p) => n % p)) primes.push(n);
  primes.forEach((p, i) => {
    K[i] = Math.floor((Math.cbrt(p) % 1) * 0x100000000);
  });
}

/** SHA-256 of a string as lower-case hex. */
export function sha256Hex(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (const v of [Math.floor(bitLen / 0x100000000), bitLen >>> 0]) {
    bytes.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  }
  const h = new Uint32Array(8);
  [2, 3, 5, 7, 11, 13, 17, 19].forEach((p, i) => {
    h[i] = Math.floor((Math.sqrt(p) % 1) * 0x100000000);
  });
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i += 1) {
      const j = off + i * 4;
      w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return [...h].map((x) => x.toString(16).padStart(8, '0')).join('');
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
    .join(',')}}`;
}

const GENESIS = '0'.repeat(64);

export function hashAuditEvent(event, prevHash) {
  const body = { ...event };
  delete body.hash;
  return sha256Hex(`${prevHash}|${canonicalJson(body)}`);
}

export function verifyAuditChain(events) {
  let prev = GENESIS;
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (e.prevHash !== prev || e.seq !== i + 1 || e.hash !== hashAuditEvent(e, prev)) return { ok: false, brokenAt: i + 1 };
    prev = e.hash;
  }
  return { ok: true, brokenAt: null };
}

/* ----------------------------------------------------------------- model */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

function median(values) {
  const a = [...values].sort((x, y) => x - y);
  const n = a.length;
  if (n === 0) return 0;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
}

/** Robust z-score of `value` against a baseline list: (v - median) / (1.4826 * MAD, floored). */
export function robustZ(value, baseline, floor) {
  const m = median(baseline);
  const mad = median(baseline.map((x) => Math.abs(x - m)));
  return (value - m) / Math.max(1.4826 * mad, floor);
}

function slope(ys) {
  const n = ys.length;
  if (n < 2) return 0;
  const mx = (n - 1) / 2;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  let num = 0;
  let den = 0;
  ys.forEach((y, i) => { num += (i - mx) * (y - my); den += (i - mx) ** 2; });
  return num / den;
}

/** Validate one health sample. Returns { ok, sample } or an error. */
export function validateSample(s) {
  if (!s || typeof s !== 'object') return fail('invalid_sample');
  const { at, successRate, p95LatencyMs } = s;
  if (!Number.isInteger(at) || at <= 0) return fail('invalid_time');
  if (typeof successRate !== 'number' || !Number.isFinite(successRate) || successRate < 0 || successRate > 1) return fail('invalid_success_rate');
  if (typeof p95LatencyMs !== 'number' || !Number.isFinite(p95LatencyMs) || p95LatencyMs < 0 || p95LatencyMs > 3600000) return fail('invalid_latency');
  return { ok: true, sample: { at, successRate, p95LatencyMs } };
}

/**
 * Compute the forecast for a time-ordered list of samples at time `now`.
 * Returns { status, score, level, uncertainty, features, reasons }.
 * status is 'insufficient' (not enough or too old data) or 'ok'.
 */
export function computeForecast(samples, now, config = DEFAULT_CONFIG) {
  const n = samples.length;
  const last = n ? samples[n - 1] : null;
  const ageMs = last ? now - last.at : null;
  if (n < config.minSamples) return { status: 'insufficient', reason: 'too_few_samples', samples: n, ageMs, score: null, level: 'unknown' };
  if (ageMs > config.maxSampleAgeMs) return { status: 'insufficient', reason: 'stale_data', samples: n, ageMs, score: null, level: 'unknown' };
  const window = samples.slice(-config.windowSize);
  const base = samples.slice(0, -config.windowSize).slice(-config.baselineMax);
  const errs = window.map((x) => 1 - x.successRate);
  let ewma = errs[0];
  for (const e of errs.slice(1)) ewma = 0.3 * e + 0.7 * ewma;
  const haveBaseline = base.length >= config.minBaseline;
  const baseErr = haveBaseline ? base.map((x) => 1 - x.successRate) : errs.slice(0, Math.max(3, Math.floor(errs.length / 2)));
  const baseLat = haveBaseline ? base.map((x) => x.p95LatencyMs) : window.slice(0, Math.max(3, Math.floor(window.length / 2))).map((x) => x.p95LatencyMs);
  const latNow = median(window.slice(-3).map((x) => x.p95LatencyMs));
  const zErr = clamp(robustZ(ewma, baseErr, 0.01), 0, 8);
  const zLat = clamp(robustZ(latNow, baseLat, Math.max(20, median(baseLat) * 0.05)), 0, 8);
  const trend = clamp((slope(errs) * window.length) / 0.2, 0, 1);
  const recent = samples.slice(-config.breachWindow);
  const breaches = recent.filter((x) => x.successRate < config.sloSuccess).length / recent.length;
  const w = config.weights;
  const score = sigmoid(w.bias + w.errZ * zErr + w.latZ * zLat + w.trend * trend + w.breaches * breaches);
  const spread = Math.min(0.5, 1 / Math.sqrt(n)) * (haveBaseline ? 1 : 1.5);
  const level = score >= config.enterThreshold ? 'high' : score >= config.elevatedThreshold ? 'elevated' : 'low';
  const reasons = [];
  if (zErr >= 2) reasons.push('error_rate_above_baseline');
  if (zLat >= 2) reasons.push('latency_above_baseline');
  if (trend >= 0.5) reasons.push('error_rate_rising');
  if (breaches >= 0.5) reasons.push('success_target_missed_recently');
  return {
    status: 'ok',
    score: Math.round(score * 1000) / 1000,
    level,
    uncertainty: { samples: n, baselineSamples: base.length, lowBaseline: !haveBaseline, ageMs, spread: Math.round(spread * 1000) / 1000, note: 'heuristic spread, not a statistical interval' },
    features: { zErr: round3(zErr), zLat: round3(zLat), trend: round3(trend), breaches: round3(breaches), ewmaError: round3(ewma) },
    reasons,
  };
}

const round3 = (x) => Math.round(x * 1000) / 1000;

/** Deterministic PRNG (mulberry32) for the synthetic generator. */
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

/**
 * SYNTHETIC history for evaluation and tests only: `pre` healthy minutes with noise, then
 * either stay healthy or degrade over `ramp` samples. Not real data and not a claim about
 * any real service.
 */
export function syntheticSeries({ seed, degrade, startAt = 1_700_000_000_000, step = 60000, pre = 60, ramp = 10 }) {
  const rnd = seededRandom(seed);
  const out = [];
  for (let i = 0; i < pre + ramp; i += 1) {
    const sick = degrade && i >= pre ? (i - pre + 1) / ramp : 0;
    const noise = (rnd() - 0.5) * 0.01;
    out.push({
      at: startAt + i * step,
      successRate: clamp(0.995 + noise - sick * 0.35, 0, 1),
      p95LatencyMs: Math.round(400 + (rnd() - 0.5) * 60 + sick * 1800),
    });
  }
  return out;
}

/**
 * Evaluate the forecaster on labelled cases [{ samples, outcome: boolean }]. The forecast
 * is taken at the end of each series. Returns confusion counts, precision, recall, Brier
 * score and a 5-bin reliability table. `insufficient` forecasts count as "no alarm" and
 * are reported separately.
 */
export function evaluateForecaster(cases, { threshold = DEFAULT_CONFIG.enterThreshold, config = DEFAULT_CONFIG } = {}) {
  let tp = 0; let fp = 0; let fn = 0; let tn = 0; let insufficient = 0;
  let brier = 0; let scored = 0;
  const bins = Array.from({ length: 5 }, (_, i) => ({ from: i / 5, to: (i + 1) / 5, n: 0, positives: 0, meanScore: 0 }));
  for (const c of cases) {
    const f = computeForecast(c.samples, c.samples[c.samples.length - 1].at, config);
    if (f.status !== 'ok') { insufficient += 1; if (c.outcome) fn += 1; else tn += 1; continue; }
    const pred = f.score >= threshold;
    if (pred && c.outcome) tp += 1; else if (pred) fp += 1; else if (c.outcome) fn += 1; else tn += 1;
    brier += (f.score - (c.outcome ? 1 : 0)) ** 2;
    scored += 1;
    const b = bins[Math.min(4, Math.floor(f.score * 5))];
    b.n += 1; b.positives += c.outcome ? 1 : 0; b.meanScore += f.score;
  }
  return {
    cases: cases.length, insufficient, tp, fp, fn, tn,
    precision: tp + fp ? tp / (tp + fp) : null,
    recall: tp + fn ? tp / (tp + fn) : null,
    brier: scored ? brier / scored : null,
    reliability: bins.map((b) => ({ ...b, meanScore: b.n ? round3(b.meanScore / b.n) : null, observedRate: b.n ? round3(b.positives / b.n) : null })),
  };
}

/**
 * Fit a bin-wise calibration map from labelled scores [{ score, outcome }], monotone by
 * pool-adjacent-violators. Needs at least `minPerBin` per used bin. Returns a function
 * table; apply it with `applyCalibration`.
 */
export function fitCalibration(points, { bins = 5, minPerBin = 20 } = {}) {
  if (!Array.isArray(points) || points.length < bins * minPerBin) return fail('insufficient_data');
  const groups = Array.from({ length: bins }, () => ({ n: 0, pos: 0, max: 0 }));
  for (const p of points) {
    const g = groups[Math.min(bins - 1, Math.floor(clamp(p.score, 0, 1) * bins))];
    g.n += 1; g.pos += p.outcome ? 1 : 0; g.max = Math.max(g.max, p.score);
  }
  if (groups.some((g) => g.n < minPerBin)) return fail('insufficient_data_in_bin');
  const blocks = groups.map((g, i) => ({ sum: g.pos, n: g.n, from: i, to: i }));
  for (let i = 0; i < blocks.length - 1;) {
    if (blocks[i].sum / blocks[i].n > blocks[i + 1].sum / blocks[i + 1].n) {
      blocks.splice(i, 2, { sum: blocks[i].sum + blocks[i + 1].sum, n: blocks[i].n + blocks[i + 1].n, from: blocks[i].from, to: blocks[i + 1].to });
      i = Math.max(0, i - 1);
    } else i += 1;
  }
  const table = new Array(bins).fill(0);
  for (const b of blocks) for (let i = b.from; i <= b.to; i += 1) table[i] = round3(b.sum / b.n);
  return { ok: true, bins, table };
}

export function applyCalibration(calibration, score) {
  if (!calibration?.ok || typeof score !== 'number') return null;
  return calibration.table[Math.min(calibration.bins - 1, Math.floor(clamp(score, 0, 1) * calibration.bins))];
}

/* -------------------------------------------------------------- channels */

const cleanText = (s, max) =>
  String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** Validate a channel locator: a phone number, an https URL on a public host, or an office reference id. */
export function validateLocator(loc) {
  if (!loc || typeof loc.type !== 'string' || typeof loc.value !== 'string') return fail('invalid_locator');
  if (loc.type === 'phone') {
    const digits = loc.value.replace(/\D/g, '');
    if (!/^\+?[0-9 ()-]{6,20}$/.test(loc.value) || digits.length < 6 || digits.length > 15) return fail('invalid_locator');
    return { ok: true, locator: { type: 'phone', value: loc.value.trim() } };
  }
  if (loc.type === 'office_ref') {
    if (!ID_RE.test(loc.value)) return fail('invalid_locator');
    return { ok: true, locator: { type: 'office_ref', value: loc.value } };
  }
  if (loc.type === 'url') {
    let u;
    try { u = new URL(loc.value); } catch { return fail('invalid_locator'); }
    const host = u.hostname.toLowerCase();
    const privateHost = host === 'localhost' || host.endsWith('.local') || /^[0-9.]+$/.test(host) || host.includes(':') || !host.includes('.');
    if (u.protocol !== 'https:' || u.username || u.password || privateHost) return fail('invalid_locator');
    return { ok: true, locator: { type: 'url', value: u.href } };
  }
  return fail('invalid_locator');
}

/* ----------------------------------------------------------------- store */

export function createOutageForecastStore(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}), weights: { ...DEFAULT_CONFIG.weights, ...(options.config?.weights || {}) } };
  const now = options.now || (() => Date.now());
  const series = new Map(); // serviceId -> samples
  const alerts = new Map(); // serviceId -> { state, since, calm, forecastId, ack }
  const outages = new Map(); // serviceId -> { declaredAt, reasonLength }
  const channels = new Map();
  const forecasts = new Map(); // forecastId -> { serviceId, score, at, outcome }
  const audit = [];
  const metrics = { samples: 0, rejectedSamples: 0, warningsRaised: 0, warningsCleared: 0, outagesDeclared: 0, denied: 0, truePositive: 0, falsePositive: 0, missed: 0 };
  let counter = 0;

  const nextId = (p) => {
    counter += 1;
    return `${p}_${sha256Hex(`${p}|${counter}|${now()}`).slice(0, 12)}`;
  };
  const ref = (actor) => (actor?.id ? sha256Hex(`actor|${actor.id}`).slice(0, 12) : null);

  const emit = (type, actor, targetId, data = {}) => {
    const prevHash = audit.length ? audit[audit.length - 1].hash : GENESIS;
    const e = { seq: audit.length + 1, schema: SCHEMA_VERSION, at: now(), type, actorRole: actor?.role || 'system', actorRef: ref(actor), targetId, data, prevHash };
    e.hash = hashAuditEvent(e, prevHash);
    audit.push(e);
    if (typeof options.onEvent === 'function') {
      try { options.onEvent({ type, at: e.at, role: e.actorRole }); } catch { /* observers must not break the store */ }
    }
  };

  const deny = (actor, action, targetId) => {
    metrics.denied += 1;
    emit('access_denied', actor, targetId, { action });
    return fail('forbidden');
  };

  const validService = (id) => typeof id === 'string' && ID_RE.test(id);

  /* ---- ingest and forecast ---- */

  function evaluate(serviceId) {
    const f = computeForecast(series.get(serviceId) || [], now(), config);
    const a = alerts.get(serviceId) || { state: 'normal', since: null, calm: 0, forecastId: null, ack: null };
    if (f.status === 'ok') {
      if (a.state === 'normal' && f.score >= config.enterThreshold) {
        const id = nextId('fc');
        forecasts.set(id, { serviceId, score: f.score, at: now(), outcome: null });
        a.state = 'warning'; a.since = now(); a.calm = 0; a.forecastId = id; a.ack = null;
        metrics.warningsRaised += 1;
        emit('warning_raised', null, serviceId, { forecastId: id, score: f.score, reasons: f.reasons });
      } else if (a.state === 'warning') {
        if (f.score < config.exitThreshold) a.calm += 1; else a.calm = 0;
        if (a.calm >= config.exitHoldSamples) {
          a.state = 'normal'; a.calm = 0;
          metrics.warningsCleared += 1;
          emit('warning_cleared', null, serviceId, { forecastId: a.forecastId });
        }
      }
    }
    alerts.set(serviceId, a);
    return f;
  }

  function ingest(actor, serviceId, sample) {
    if (!can(actor, 'ingest')) return deny(actor, 'ingest', serviceId ?? null);
    if (!validService(serviceId)) return fail('invalid_service');
    const v = validateSample(sample);
    if (!v.ok) { metrics.rejectedSamples += 1; emit('sample_rejected', actor, serviceId, { error: v.error }); return v; }
    const list = series.get(serviceId) || [];
    if (list.length && v.sample.at <= list[list.length - 1].at) { metrics.rejectedSamples += 1; return fail('out_of_order'); }
    if (v.sample.at > now() + 60000) { metrics.rejectedSamples += 1; return fail('future_sample'); }
    list.push(v.sample);
    if (list.length > config.maxSamplesKept) list.splice(0, list.length - config.maxSamplesKept);
    series.set(serviceId, list);
    metrics.samples += 1;
    const f = evaluate(serviceId);
    return { ok: true, level: f.level, status: f.status };
  }

  /** Outage state for display: confirmed outage beats prediction; insufficient data is "unknown". */
  function statusOf(serviceId) {
    if (outages.has(serviceId)) return { level: 'confirmed_outage', since: outages.get(serviceId).declaredAt };
    const f = computeForecast(series.get(serviceId) || [], now(), config);
    if (f.status !== 'ok') return { level: 'unknown', reason: f.reason };
    const a = alerts.get(serviceId);
    if (a?.state === 'warning') return { level: 'predicted_disruption', since: a.since };
    return { level: f.level === 'elevated' ? 'watch' : 'normal' };
  }

  function getForecast(actor, serviceId) {
    if (!can(actor, 'view_detail')) return deny(actor, 'view_forecast', serviceId ?? null);
    if (!validService(serviceId)) return fail('invalid_service');
    const f = computeForecast(series.get(serviceId) || [], now(), config);
    const a = alerts.get(serviceId) || null;
    return { ok: true, forecast: f, alert: a ? { state: a.state, since: a.since, acknowledged: Boolean(a.ack), forecastId: a.forecastId } : null, weightsNote: 'hand-set defaults, not fitted to real outages' };
  }

  function acknowledge(actor, serviceId, note) {
    if (!can(actor, 'acknowledge')) return deny(actor, 'acknowledge', serviceId ?? null);
    const a = alerts.get(serviceId);
    if (!a || a.state !== 'warning') return fail('no_active_warning');
    if (typeof note !== 'string' || !cleanText(note, 200)) return fail('reason_required');
    a.ack = { at: now(), by: ref(actor) };
    emit('warning_acknowledged', actor, serviceId, { forecastId: a.forecastId });
    return { ok: true };
  }

  /** Human outcome feedback on a raised warning, used for live precision tracking. */
  function recordOutcome(actor, forecastId, outcome) {
    if (!can(actor, 'outcome')) return deny(actor, 'outcome', forecastId ?? null);
    const f = forecasts.get(forecastId);
    if (!f) return fail('not_found');
    if (f.outcome !== null) return fail('already_recorded');
    if (!['outage_occurred', 'no_outage'].includes(outcome)) return fail('invalid_outcome');
    f.outcome = outcome;
    if (outcome === 'outage_occurred') metrics.truePositive += 1; else metrics.falsePositive += 1;
    emit('outcome_recorded', actor, forecastId, { outcome });
    return { ok: true };
  }

  /** Record an outage the forecaster did not warn about. */
  function recordMiss(actor, serviceId) {
    if (!can(actor, 'outcome')) return deny(actor, 'miss', serviceId ?? null);
    if (!validService(serviceId)) return fail('invalid_service');
    metrics.missed += 1;
    emit('miss_recorded', actor, serviceId);
    return { ok: true };
  }

  function declareOutage(actor, serviceId, reason) {
    if (!can(actor, 'declare')) return deny(actor, 'declare', serviceId ?? null);
    if (!validService(serviceId)) return fail('invalid_service');
    const clean = cleanText(reason, 200);
    if (clean.length < 5) return fail('reason_required');
    if (outages.has(serviceId)) return fail('already_declared');
    outages.set(serviceId, { declaredAt: now() });
    metrics.outagesDeclared += 1;
    emit('outage_declared', actor, serviceId, { reasonLength: clean.length });
    return { ok: true };
  }

  function resolveOutage(actor, serviceId, reason) {
    if (!can(actor, 'resolve')) return deny(actor, 'resolve', serviceId ?? null);
    if (!outages.has(serviceId)) return fail('no_outage');
    if (cleanText(reason, 200).length < 5) return fail('reason_required');
    outages.delete(serviceId);
    emit('outage_resolved', actor, serviceId);
    return { ok: true };
  }

  /* ---- fallback channels ---- */

  function normaliseChannel(c, serviceId) {
    if (!c || !CHANNEL_KINDS.includes(c.kind)) return fail('invalid_channel');
    const label = cleanText(c.label, 80);
    if (!label) return fail('invalid_channel');
    const loc = validateLocator(c.locator);
    if (!loc.ok) return loc;
    const supports = Array.isArray(c.supports) ? [...new Set(c.supports)] : [];
    if (!supports.every((x) => NEEDS.includes(x))) return fail('invalid_needs');
    const regionId = c.regionId == null ? null : c.regionId;
    if (regionId !== null && !(typeof regionId === 'string' && ID_RE.test(regionId))) return fail('invalid_region');
    return { ok: true, value: { serviceId, kind: c.kind, label, locator: loc.locator, supports: supports.sort(), regionId } };
  }

  function submitChannel(actor, serviceId, input) {
    if (!can(actor, 'submit_channel')) return deny(actor, 'submit_channel', serviceId ?? null);
    if (!validService(serviceId)) return fail('invalid_service');
    const n = normaliseChannel(input, serviceId);
    if (!n.ok) return n;
    if ([...channels.values()].filter((c) => c.serviceId === serviceId && c.status !== 'revoked').length >= config.maxChannelsPerService) return fail('too_many_channels');
    const id = nextId('ch');
    channels.set(id, { id, ...n.value, status: 'unverified', submittedBy: actor.id, verification: null, createdAt: now() });
    emit('channel_submitted', actor, id, { serviceId, kind: n.value.kind });
    return { ok: true, channelId: id, status: 'unverified' };
  }

  /** Editing a channel drops its verification: the new content must be verified again. */
  function updateChannel(actor, channelId, patch) {
    if (!can(actor, 'update_channel')) return deny(actor, 'update_channel', channelId ?? null);
    const c = channels.get(channelId);
    if (!c || c.status === 'revoked') return fail('not_found');
    const n = normaliseChannel({ ...c, ...(patch || {}) }, c.serviceId);
    if (!n.ok) return n;
    Object.assign(c, n.value, { status: 'unverified', verification: null, submittedBy: actor.id });
    emit('channel_updated', actor, channelId, { reverify: true });
    return { ok: true, status: 'unverified' };
  }

  /** A verifier who did not submit the channel validates it against evidence, with an expiry. */
  function verifyChannel(actor, channelId, { evidenceRef, ttlDays } = {}) {
    if (!can(actor, 'verify_channel')) return deny(actor, 'verify_channel', channelId ?? null);
    const c = channels.get(channelId);
    if (!c || c.status === 'revoked') return fail('not_found');
    if (c.submittedBy === actor.id) { metrics.denied += 1; emit('access_denied', actor, channelId, { action: 'verify_channel', error: 'separation_of_duties' }); return fail('separation_of_duties'); }
    if (typeof evidenceRef !== 'string' || !ID_RE.test(evidenceRef)) return fail('evidence_required');
    const days = ttlDays ?? config.verifyDefaultDays;
    if (!Number.isInteger(days) || days < 1 || days > config.verifyMaxDays) return fail('invalid_ttl');
    c.status = 'verified';
    c.verification = { by: ref(actor), at: now(), expiresAt: now() + days * DAY_MS, evidenceRef };
    emit('channel_verified', actor, channelId, { expiresAt: c.verification.expiresAt });
    return { ok: true, expiresAt: c.verification.expiresAt };
  }

  function revokeChannel(actor, channelId, reason) {
    if (!can(actor, 'revoke_channel')) return deny(actor, 'revoke_channel', channelId ?? null);
    const c = channels.get(channelId);
    if (!c) return fail('not_found');
    if (cleanText(reason, 200).length < 5) return fail('reason_required');
    c.status = 'revoked';
    c.verification = null;
    emit('channel_revoked', actor, channelId, { serviceId: c.serviceId });
    return { ok: true };
  }

  const isVerified = (c) => c.status === 'verified' && c.verification && c.verification.expiresAt > now();

  /**
   * Public recommendation for a service. Only currently verified channels are described as
   * verified. Unverified channels are shown only if `showUnverified` is on, with a clear label.
   * With nothing to show, generic guidance is returned and no contact is invented.
   */
  function recommend(actor, serviceId, { needs = [], regionId = null } = {}) {
    if (!can(actor, 'recommend') && !can(actor, 'view_detail')) return deny(actor, 'recommend', serviceId ?? null);
    if (!validService(serviceId)) return fail('invalid_service');
    const wanted = Array.isArray(needs) ? needs.filter((n) => NEEDS.includes(n)) : [];
    const region = typeof regionId === 'string' && ID_RE.test(regionId) ? regionId : null;
    const status = statusOf(serviceId);
    const rows = [...channels.values()]
      .filter((c) => c.serviceId === serviceId && c.status !== 'revoked')
      .filter((c) => c.regionId === null || c.regionId === region)
      .filter((c) => isVerified(c) || (config.showUnverified && c.status !== 'revoked'))
      .map((c) => {
        const verified = isVerified(c);
        const fit = wanted.filter((n) => c.supports.includes(n)).length;
        return {
          id: c.id, kind: c.kind, label: c.label, locator: { ...c.locator }, supports: [...c.supports],
          verified, matchesNeeds: fit, unmetNeeds: wanted.filter((n) => !c.supports.includes(n)),
          verifiedAt: verified ? c.verification.at : null, verifiedUntil: verified ? c.verification.expiresAt : null,
          note: verified ? 'Verified by the department. Check the date before you rely on it.' : 'Not verified as official. Please confirm with the department before relying on it.',
        };
      })
      .sort((a, b) => Number(b.verified) - Number(a.verified) || b.matchesNeeds - a.matchesNeeds || (a.id < b.id ? -1 : 1));
    const messages = {
      confirmed_outage: 'The department has confirmed a problem with this service.',
      predicted_disruption: 'This service may be disrupted soon. This is a prediction, not a confirmed outage.',
      watch: 'No problem is confirmed. Service health is being watched.',
      normal: 'No problem is expected right now.',
      unknown: 'We do not have enough recent information to say.',
    };
    return {
      ok: true, advisory: true, status, message: messages[status.level], asOf: now(), channels: rows,
      guidance: rows.length === 0 ? 'No verified alternative is listed. Contact the department directly using its published contact details, or visit the nearest office.' : null,
      disclaimer: 'Predictions can be wrong. Only channels marked verified have been checked by the department.',
    };
  }

  /* ---- retention and audit ---- */

  function purgeOld(actor) {
    if (!can(actor, 'purge')) return deny(actor, 'purge', null);
    const cutoff = now() - config.sampleRetentionDays * DAY_MS;
    let removed = 0;
    for (const [id, list] of series) {
      const kept = list.filter((s) => s.at >= cutoff);
      removed += list.length - kept.length;
      if (kept.length) series.set(id, kept); else series.delete(id);
    }
    emit('samples_purged', actor, null, { removed });
    return { ok: true, removed };
  }

  function exportAudit(actor) {
    if (!can(actor, 'export_audit')) return deny(actor, 'export_audit', null);
    emit('audit_exported', actor, null, { events: audit.length });
    return { ok: true, chainOk: verifyAuditChain(audit).ok, events: JSON.parse(JSON.stringify(audit)) };
  }

  function liveStats() {
    const { truePositive: tp, falsePositive: fp, missed } = metrics;
    return { precision: tp + fp ? tp / (tp + fp) : null, recall: tp + missed ? tp / (tp + missed) : null, labelled: tp + fp, missed };
  }

  return {
    config, ingest, getForecast, acknowledge, recordOutcome, recordMiss, declareOutage, resolveOutage,
    submitChannel, updateChannel, verifyChannel, revokeChannel, recommend, purgeOld, exportAudit,
    statusOf, liveStats,
    verifyAudit: () => verifyAuditChain(audit),
    metrics: () => ({ ...metrics }),
  };
}
