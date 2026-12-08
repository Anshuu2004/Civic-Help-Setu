/**
 * Public service appointment no-show forecasting and waitlist optimizer (#2819).
 *
 * A pure, deterministic, dependency-free core.
 *
 *  - Forecasts the AGGREGATE no-show rate of a slot class (service, weekday, hour)
 *    from aggregate history rows. There is no per-person feature, score or flag.
 *    Small cells are shrunk towards their parent cell (hierarchical empirical
 *    Bayes) and reported with an uncertainty interval and a source.
 *  - Orders the waitlist ONLY by the published priority rule: priority class in
 *    the published order, then join time, then ticket id. A forecast never changes
 *    who is ahead of whom, and never marks a person.
 *  - Uses the forecast only to suggest how many EXTRA offers staff could make for a
 *    slot that is already full, bounded by a risk limit, a hard cap and a circuit
 *    breaker. Free seats are always offered first, without any forecast.
 *  - All output is advisory. Staff confirm or reduce the suggestion with a reason.
 *    People who are offered a seat can decline without consequence, and people
 *    displaced by an overflow get a recorded priority rebooking claim.
 *
 * No storage, no network. State lives in the object returned by createWaitlistDesk.
 */

export const SCHEMA_VERSION = 1;

export class NoShowError extends Error {
  constructor(message, code = 'invalid_input') {
    super(message);
    this.name = 'NoShowError';
    this.code = code;
  }
}

/* ------------------------------------------------------------ hashing (audit) */

function primesFirst(n) {
  const out = [];
  for (let c = 2; out.length < n; c += 1) if (out.every((p) => c % p !== 0)) out.push(c);
  return out;
}
const frac32 = (x) => Math.floor((x - Math.floor(x)) * 4294967296) >>> 0;
const SHA_K = primesFirst(64).map((p) => frac32(Math.cbrt(p)));
const SHA_H0 = primesFirst(8).map((p) => frac32(Math.sqrt(p)));
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

function sha256Bytes(bytes) {
  const len = bytes.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((len * 8) / 4294967296));
  view.setUint32(padded.length - 4, (len * 8) >>> 0);
  const h = SHA_H0.slice();
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => {
      h[i] = (h[i] + v) >>> 0;
    });
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  h.forEach((v, i) => ov.setUint32(i * 4, v));
  return out;
}

export const sha256Hex = (text) => [...sha256Bytes(new TextEncoder().encode(String(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/* ------------------------------------------------------------------- config */

export const DEFAULT_CONFIG = Object.freeze({
  version: 'noshow-1',
  priorityOrder: Object.freeze(['urgent', 'priority', 'standard']), // the published rule
  minCellCount: 30, // booked appointments needed before a cell is trusted on its own
  priorStrength: 20, // pseudo-observations given to the parent rate
  intervalZ: 1.645, // about a 90 percent interval
  maxOverflowRisk: 0.05,
  maxExtraOffers: 3,
  maxExtraShare: 0.1, // extra offers never exceed this share of capacity (rounded up)
  breaker: Object.freeze({ window: 20, maxOverflows: 3 }),
  ml: Object.freeze({ enabled: false, weight: 0.2 }),
});

export function validateConfig(c) {
  const e = [];
  if (!c || typeof c !== 'object') return ['config must be an object'];
  if (typeof c.version !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,39}$/i.test(c.version)) e.push('version must be a short identifier');
  if (!Array.isArray(c.priorityOrder) || c.priorityOrder.length < 1 || c.priorityOrder.length > 10 || new Set(c.priorityOrder).size !== c.priorityOrder.length || !c.priorityOrder.every((x) => typeof x === 'string' && /^[a-z][a-z0-9_]{1,23}$/.test(x))) {
    e.push('priorityOrder must be 1 to 10 unique class ids');
  }
  const num = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  if (!Number.isInteger(c.minCellCount) || c.minCellCount < 5) e.push('minCellCount must be an integer of at least 5');
  if (!num(c.priorStrength, 1, 1000)) e.push('priorStrength must be 1..1000');
  if (!num(c.intervalZ, 0.5, 4)) e.push('intervalZ must be 0.5..4');
  if (!num(c.maxOverflowRisk, 0, 0.5)) e.push('maxOverflowRisk must be 0..0.5');
  if (!Number.isInteger(c.maxExtraOffers) || c.maxExtraOffers < 0 || c.maxExtraOffers > 20) e.push('maxExtraOffers must be an integer 0..20');
  if (!num(c.maxExtraShare, 0, 0.25)) e.push('maxExtraShare must be 0..0.25');
  if (!c.breaker || !Number.isInteger(c.breaker.window) || c.breaker.window < 1 || !Number.isInteger(c.breaker.maxOverflows) || c.breaker.maxOverflows < 1) e.push('breaker needs integer window and maxOverflows');
  if (!c.ml || typeof c.ml.enabled !== 'boolean' || !num(c.ml.weight, 0, 0.5)) e.push('ml must be { enabled, weight 0..0.5 }');
  return e;
}

/* -------------------------------------------------------------- aggregate data */

const SERVICE_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const HISTORY_FIELDS = ['service', 'weekday', 'hour', 'booked', 'noShow'];
// Anything person-level is refused outright.
const FORBIDDEN_RE = /(name|phone|mobile|e-?mail|address|gender|sex|age|dob|birth|religion|caste|aadhaar|aadhar|pan|disab|income|ticket|citizen|user|applicant|person|history|previous|score|risk)/i;

function checkKeys(obj, allowed, label) {
  Object.keys(obj).forEach((k) => {
    if (allowed.includes(k)) return;
    if (FORBIDDEN_RE.test(k)) throw new NoShowError(`${label} must not contain "${k}" (aggregate data only).`, 'forbidden_field');
    if (!allowed.includes(k)) throw new NoShowError(`Unknown ${label} field "${k}".`, 'unknown_field');
  });
}

export function validateHistoryRow(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new NoShowError('History row must be an object.');
  checkKeys(r, HISTORY_FIELDS, 'history row');
  if (typeof r.service !== 'string' || !SERVICE_RE.test(r.service)) throw new NoShowError('Invalid service id.');
  if (!Number.isInteger(r.weekday) || r.weekday < 0 || r.weekday > 6) throw new NoShowError('weekday must be 0..6.');
  if (!Number.isInteger(r.hour) || r.hour < 0 || r.hour > 23) throw new NoShowError('hour must be 0..23.');
  if (!Number.isInteger(r.booked) || r.booked < 0 || r.booked > 1e7) throw new NoShowError('booked must be a non-negative integer.');
  if (!Number.isInteger(r.noShow) || r.noShow < 0 || r.noShow > r.booked) throw new NoShowError('noShow must be an integer from 0 to booked.');
  return { service: r.service, weekday: r.weekday, hour: r.hour, booked: r.booked, noShow: r.noShow };
}

const cellKey = (s, d, h) => `${s}|${d}|${h}`;
const round6 = (x) => Math.round(x * 1e6) / 1e6;

/**
 * Builds the forecast table from aggregate rows. Rows for the same cell are summed.
 * Hierarchy: cell -> service+weekday -> service -> global.
 */
export function buildForecastTable(rows, config = DEFAULT_CONFIG) {
  const problems = validateConfig(config);
  if (problems.length) throw new NoShowError(`Invalid config: ${problems.join('; ')}`, 'invalid_config');
  if (!Array.isArray(rows) || rows.length > 200000) throw new NoShowError('rows must be a list of up to 200000 aggregates.');
  const sum = (m, k, r) => {
    const cur = m.get(k) || { booked: 0, noShow: 0 };
    cur.booked += r.booked;
    cur.noShow += r.noShow;
    m.set(k, cur);
  };
  const cells = new Map();
  const sd = new Map();
  const sv = new Map();
  const global = { booked: 0, noShow: 0 };
  rows.forEach((raw) => {
    const r = validateHistoryRow(raw);
    sum(cells, cellKey(r.service, r.weekday, r.hour), r);
    sum(sd, `${r.service}|${r.weekday}`, r);
    sum(sv, r.service, r);
    global.booked += r.booked;
    global.noShow += r.noShow;
  });
  const s = config.priorStrength;
  const globalRate = global.booked > 0 ? global.noShow / global.booked : null;
  const shrink = (obs, parent) => (obs.noShow + s * parent) / (obs.booked + s);
  const rateOf = (obs, parent) => (obs.booked > 0 ? shrink(obs, parent) : parent);
  const svRate = new Map([...sv].map(([k, v]) => [k, rateOf(v, globalRate)]));
  const sdRate = new Map([...sd].map(([k, v]) => [k, rateOf(v, svRate.get(k.split('|')[0]))]));
  return { config, cells, sd, sv, global, globalRate, svRate, sdRate, rows: rows.length };
}

/** Beta posterior mean and interval for a cell given a parent rate. */
function posterior(obs, parent, config) {
  const a = obs.noShow + config.priorStrength * parent;
  const b = obs.booked - obs.noShow + config.priorStrength * (1 - parent);
  const n = a + b;
  const mean = a / n;
  const sd = Math.sqrt((a * b) / (n * n * (n + 1)));
  const half = config.intervalZ * sd;
  return { rate: mean, low: Math.max(0, mean - half), high: Math.min(1, mean + half) };
}

/**
 * Forecast for one slot class. Returns null rate when there is no history at all.
 * A cell below `minCellCount` bookings is not trusted on its own: the parent rate
 * is used and the source says so (small-cell suppression).
 */
export function forecastSlot(table, slot, options = {}) {
  const { config } = table;
  if (!slot || typeof slot.service !== 'string' || !SERVICE_RE.test(slot.service) || !Number.isInteger(slot.weekday) || slot.weekday < 0 || slot.weekday > 6 || !Number.isInteger(slot.hour) || slot.hour < 0 || slot.hour > 23) {
    throw new NoShowError('slot needs service, weekday 0..6 and hour 0..23.');
  }
  const cell = table.cells.get(cellKey(slot.service, slot.weekday, slot.hour));
  const parentRate = table.sdRate.get(`${slot.service}|${slot.weekday}`) ?? table.svRate.get(slot.service) ?? table.globalRate;
  if (parentRate === null || parentRate === undefined) {
    return { rate: null, low: null, high: null, source: 'no_history', evidence: 0, modelUsed: false, fallback: 'no_history' };
  }
  const evidence = cell ? cell.booked : 0;
  const trusted = evidence >= config.minCellCount;
  const base = posterior(trusted ? cell : { booked: 0, noShow: 0 }, parentRate, config);
  let { rate, low, high } = base;
  let modelUsed = false;
  let fallback = null;
  if (config.ml.enabled && options.model) {
    try {
      const out = options.model.predict({ service: slot.service, weekday: slot.weekday, hour: slot.hour });
      if (!Number.isFinite(out) || out < 0 || out > 1) throw new Error('out of range');
      const w = config.ml.weight;
      const blended = (1 - w) * rate + w * out;
      const spread = Math.abs(out - rate) * w;
      rate = blended;
      low = Math.max(0, Math.min(low, blended - spread));
      high = Math.min(1, Math.max(high, blended + spread));
      modelUsed = true;
    } catch {
      fallback = 'model_error';
    }
  }
  return {
    rate: round6(rate),
    low: round6(low),
    high: round6(high),
    source: trusted ? 'cell' : 'parent',
    evidence,
    modelUsed,
    fallback,
  };
}

/* -------------------------------------------------------------- waitlist plan */

const TICKET_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/i;

/** Published order: priority class rank, then join time, then ticket id. Nothing else. */
export function orderWaitlist(waitlist, config = DEFAULT_CONFIG) {
  if (!Array.isArray(waitlist) || waitlist.length > 5000) throw new NoShowError('waitlist must be a list of up to 5000 entries.');
  const seen = new Set();
  const rank = new Map(config.priorityOrder.map((c, i) => [c, i]));
  const items = waitlist.map((w) => {
    if (!w || typeof w !== 'object') throw new NoShowError('Waitlist entry must be an object.');
    checkKeys(w, ['ticket', 'priorityClass', 'joinedAt'], 'waitlist entry');
    if (typeof w.ticket !== 'string' || !TICKET_RE.test(w.ticket)) throw new NoShowError('Invalid ticket id.');
    if (seen.has(w.ticket)) throw new NoShowError('Duplicate ticket id.', 'duplicate_id');
    seen.add(w.ticket);
    if (!rank.has(w.priorityClass)) throw new NoShowError('priorityClass is not in the published order.', 'unknown_priority');
    if (!Number.isFinite(w.joinedAt)) throw new NoShowError('joinedAt must be a number (epoch ms).');
    return { ticket: w.ticket, priorityClass: w.priorityClass, joinedAt: w.joinedAt, r: rank.get(w.priorityClass) };
  });
  return items
    .sort((a, b) => a.r - b.r || a.joinedAt - b.joinedAt || (a.ticket < b.ticket ? -1 : a.ticket > b.ticket ? 1 : 0))
    .map((x, i) => ({ ticket: x.ticket, priorityClass: x.priorityClass, joinedAt: x.joinedAt, position: i + 1 }));
}

/** P(Binomial(n, p) > k), by a stable recurrence on the pmf. */
export function binomialUpperTail(n, p, k) {
  if (k >= n) return 0;
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const logq = Math.log(1 - p);
  const logp = Math.log(p);
  let logPmf = n * logq; // P(X = 0)
  let tail = 0;
  for (let i = 0; i <= n; i += 1) {
    if (i > k) tail += Math.exp(logPmf);
    logPmf += Math.log(n - i) - Math.log(i + 1) + logp - logq;
  }
  return Math.min(1, tail);
}

export function planWaitlist(table, input, options = {}) {
  const { config } = table;
  const { slot, waitlist } = input || {};
  if (!slot || !Number.isInteger(slot.capacity) || slot.capacity < 1 || slot.capacity > 500 || !Number.isInteger(slot.booked) || slot.booked < 0 || slot.booked > slot.capacity) {
    throw new NoShowError('slot needs capacity 1..500 and booked between 0 and capacity.');
  }
  const ordered = orderWaitlist(waitlist || [], config);
  const forecast = forecastSlot(table, slot, options);
  const free = slot.capacity - slot.booked;
  const direct = ordered.slice(0, free);
  const reasons = [];
  let extra = 0;
  let risk = 0;
  const breakerOpen = Boolean(options.breakerOpen);
  if (breakerOpen) reasons.push('extra offers are paused after recent overflows');
  else if (forecast.rate === null) reasons.push('no history, so no extra offers');
  else if (forecast.source !== 'cell') reasons.push('too little history for this exact slot, so no extra offers');
  else if (direct.length < free) reasons.push('free seats are not yet filled, so no extra offers');
  else {
    const cap = Math.min(config.maxExtraOffers, Math.ceil(config.maxExtraShare * slot.capacity), ordered.length - direct.length);
    const showProb = 1 - forecast.low; // conservative: fewest no-shows
    for (let x = 0; x <= cap; x += 1) {
      const r = binomialUpperTail(slot.capacity + x, showProb, slot.capacity);
      if (r <= config.maxOverflowRisk) {
        extra = x;
        risk = r;
      } else break;
    }
    if (extra === 0) reasons.push('risk of more arrivals than seats is above the limit, so no extra offers');
    else reasons.push(`${extra} extra offer(s) keep the estimated risk of more arrivals than seats at or below ${config.maxOverflowRisk}`);
  }
  if (free > ordered.length) reasons.push('fewer people waiting than free seats');
  return {
    advisory: true,
    configVersion: config.version,
    forecast,
    free,
    directOffers: direct,
    extraOffers: ordered.slice(direct.length, direct.length + extra),
    suggestedExtra: extra,
    overflowRisk: round6(risk),
    order: ordered,
    reasons,
    notes: [
      'Order follows the published priority rule only.',
      'Offers can be declined without consequence.',
      'If more people arrive than seats, those with the earliest bookings are seated first and the rest get a priority rebooking claim.',
    ],
  };
}

/** Backtest: mean absolute error and Brier-style calibration against a pooled baseline. Evaluator tool. */
export function backtest(trainRows, testRows, config = DEFAULT_CONFIG) {
  const table = buildForecastTable(trainRows, config);
  const test = testRows.map(validateHistoryRow).filter((r) => r.booked > 0);
  if (test.length === 0) return { cells: 0, mae: null, baselineMae: null, improved: null };
  let err = 0;
  let base = 0;
  let w = 0;
  test.forEach((r) => {
    const f = forecastSlot(table, r);
    const actual = r.noShow / r.booked;
    err += r.booked * Math.abs((f.rate ?? table.globalRate ?? 0) - actual);
    base += r.booked * Math.abs((table.globalRate ?? 0) - actual);
    w += r.booked;
  });
  return { cells: test.length, mae: round6(err / w), baselineMae: round6(base / w), improved: err <= base };
}

/**
 * Calibration by group for evaluators. `groupOf(row)` is evaluator-supplied (for
 * example a ward) and is never an input to the forecast. Large gaps between groups
 * mean the forecast under- or over-states no-shows for some areas.
 */
export function calibrationByGroup(table, rows, groupOf) {
  const g = new Map();
  rows.map(validateHistoryRow).forEach((r) => {
    if (r.booked === 0) return;
    const f = forecastSlot(table, r);
    const cur = g.get(groupOf(r)) || { booked: 0, expected: 0, actual: 0 };
    cur.booked += r.booked;
    cur.expected += r.booked * (f.rate ?? 0);
    cur.actual += r.noShow;
    g.set(groupOf(r), cur);
  });
  const out = [...g.entries()]
    .map(([group, v]) => ({ group, booked: v.booked, expectedRate: round6(v.expected / v.booked), actualRate: round6(v.actual / v.booked), gap: round6(v.expected / v.booked - v.actual / v.booked) }))
    .sort((a, b) => (a.group < b.group ? -1 : 1));
  const maxGap = out.reduce((m, r) => Math.max(m, Math.abs(r.gap)), 0);
  return { groups: out, maxAbsGap: round6(maxGap), flagForReview: maxGap > 0.05 };
}

/* ------------------------------------------------------------- synthetic data */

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

/** Seeded synthetic aggregates. The rates are invented for tests and describe no real service. */
export function buildSyntheticHistory(seed = 1, weeks = 12) {
  const rnd = mulberry32(seed);
  const services = [
    { id: 'syn-records', base: 0.12 },
    { id: 'syn-licence', base: 0.2 },
  ];
  const rows = [];
  services.forEach((s) => {
    for (let wk = 0; wk < weeks; wk += 1) {
      for (let day = 0; day < 5; day += 1) {
        for (let hour = 9; hour < 16; hour += 1) {
          const booked = 8 + Math.floor(rnd() * 8);
          const p = Math.min(0.9, s.base + (hour >= 14 ? 0.08 : 0) + (day === 4 ? 0.05 : 0));
          let noShow = 0;
          for (let i = 0; i < booked; i += 1) if (rnd() < p) noShow += 1;
          rows.push({ service: s.id, weekday: day, hour, booked, noShow });
        }
      }
    }
  });
  return rows;
}

/* ------------------------------------------------------------------ the desk */

const ROLE_PERMISSIONS = Object.freeze({
  admin: ['config:write', 'config:activate', 'breaker:reset', 'audit:read', 'plan:run', 'plan:decide', 'complaint:resolve', 'outcome:record'],
  scheduler: ['plan:run', 'plan:decide', 'outcome:record', 'complaint:resolve'],
  auditor: ['audit:read'],
  citizen: ['complaint:file'],
});
export const can = (role, permission) => Boolean(ROLE_PERMISSIONS[role] && ROLE_PERMISSIONS[role].includes(permission));

const MIN_REASON = 10;

export function createWaitlistDesk(options = {}) {
  const now = options.now || (() => Date.now());
  const model = options.model || null;
  const configs = new Map();
  const active = [];
  const audit = [];
  const outcomes = new Map(); // service -> array of booleans (overflow)
  const breakerOpen = new Set();
  const complaints = new Map();
  const claims = [];
  let table = options.table || null;
  let seq = 0;

  const activeConfig = () => (active.length ? configs.get(active[active.length - 1]) : DEFAULT_CONFIG);

  function log(actor, action, subject, detail = {}) {
    seq += 1;
    const prev = audit.length ? audit[audit.length - 1].hash : 'genesis';
    const body = { seq, at: new Date(now()).toISOString(), actorId: actor.id, actorRole: actor.role, action, subject: subject || null, detail };
    audit.push({ ...body, prev, hash: sha256Hex(`${prev}|${canonicalJson(body)}`) });
  }
  function need(actor, permission) {
    if (!actor || typeof actor.id !== 'string' || !can(actor.role, permission)) throw new NoShowError(`Role is not allowed to perform ${permission}.`, 'forbidden');
  }
  function reasonOf(reason) {
    if (typeof reason !== 'string' || reason.trim().length < MIN_REASON || reason.length > 500) throw new NoShowError(`A reason of ${MIN_REASON} to 500 characters is required.`, 'reason_required');
    return reason.trim();
  }

  return {
    registerConfig(actor, config, reason) {
      need(actor, 'config:write');
      const why = reasonOf(reason);
      const problems = validateConfig(config);
      if (problems.length) throw new NoShowError(`Invalid config: ${problems.join('; ')}`, 'invalid_config');
      if (configs.has(config.version)) throw new NoShowError('Config version already exists; versions are immutable.', 'version_exists');
      configs.set(config.version, JSON.parse(JSON.stringify(config)));
      log(actor, 'config.register', config.version, { reason: why, digest: sha256Hex(canonicalJson(config)).slice(0, 16) });
    },
    activateConfig(actor, version, reason) {
      need(actor, 'config:activate');
      const why = reasonOf(reason);
      if (!configs.has(version)) throw new NoShowError('Unknown config version.', 'unknown_version');
      active.push(version);
      table = null; // history table is rebuilt under the new settings
      log(actor, 'config.activate', version, { reason: why });
    },
    rollbackConfig(actor, reason) {
      need(actor, 'config:activate');
      const why = reasonOf(reason);
      if (!active.length) throw new NoShowError('Nothing to roll back.', 'nothing_to_rollback');
      const from = active.pop();
      table = null;
      log(actor, 'config.rollback', from, { reason: why });
      return activeConfig().version;
    },
    activeConfigVersion: () => activeConfig().version,
    loadHistory(actor, rows) {
      need(actor, 'config:write');
      table = buildForecastTable(rows, activeConfig());
      log(actor, 'history.load', null, { rows: rows.length, cells: table.cells.size, digest: sha256Hex(canonicalJson(rows)).slice(0, 16) });
    },
    plan(actor, input) {
      need(actor, 'plan:run');
      if (!table || table.config.version !== activeConfig().version) table = buildForecastTable(options.history || [], activeConfig());
      const service = input && input.slot && input.slot.service;
      const result = planWaitlist(table, input, { model, breakerOpen: breakerOpen.has(service) });
      log(actor, 'plan.run', service, { slot: `${input.slot.weekday}/${input.slot.hour}`, free: result.free, suggestedExtra: result.suggestedExtra, forecastSource: result.forecast.source, risk: result.overflowRisk, modelUsed: result.forecast.modelUsed, fallback: result.forecast.fallback });
      return result;
    },
    /** Staff decide how many extra offers to make: any number from 0 up to the suggestion. */
    decide(actor, plan, extraCount, reason) {
      need(actor, 'plan:decide');
      const why = reasonOf(reason);
      if (!Number.isInteger(extraCount) || extraCount < 0) throw new NoShowError('extraCount must be a non-negative integer.');
      if (extraCount > plan.suggestedExtra) throw new NoShowError('Staff may not exceed the bounded suggestion.', 'above_cap');
      log(actor, extraCount === plan.suggestedExtra ? 'plan.accept' : 'plan.reduce', null, { extraCount, suggested: plan.suggestedExtra, reason: why });
      return { directOffers: plan.directOffers, extraOffers: plan.extraOffers.slice(0, extraCount) };
    },
    recordOutcome(actor, service, { capacity, arrived, displacedTickets = [] }) {
      need(actor, 'outcome:record');
      if (!Number.isInteger(capacity) || !Number.isInteger(arrived) || capacity < 1 || arrived < 0) throw new NoShowError('capacity and arrived must be integers.');
      const overflow = arrived > capacity;
      if (overflow && displacedTickets.length !== arrived - capacity) throw new NoShowError('Every displaced ticket must be listed.', 'displaced_mismatch');
      const win = outcomes.get(service) || [];
      win.push(overflow);
      while (win.length > activeConfig().breaker.window) win.shift();
      outcomes.set(service, win);
      if (win.filter(Boolean).length >= activeConfig().breaker.maxOverflows) breakerOpen.add(service);
      displacedTickets.forEach((t) => claims.push({ ticket: t, service, claim: 'priority_rebooking', at: now() }));
      log(actor, overflow ? 'outcome.overflow' : 'outcome.ok', service, { capacity, arrived, displaced: displacedTickets.length, breakerOpen: breakerOpen.has(service) });
      return { overflow, breakerOpen: breakerOpen.has(service) };
    },
    resetBreaker(actor, service, reason) {
      need(actor, 'breaker:reset');
      const why = reasonOf(reason);
      breakerOpen.delete(service);
      outcomes.set(service, []);
      log(actor, 'breaker.reset', service, { reason: why });
    },
    isBreakerOpen: (service) => breakerOpen.has(service),
    rebookingClaims: () => claims.map((c) => ({ ...c })),
    fileComplaint(actor, { service, text }) {
      need(actor, 'complaint:file');
      if (typeof service !== 'string' || !SERVICE_RE.test(service)) throw new NoShowError('Invalid service id.');
      if (typeof text !== 'string' || text.trim().length < 10 || text.length > 1000) throw new NoShowError('Complaint text must be 10 to 1000 characters.');
      const id = `cmp_${sha256Hex(`${actor.id}|${service}|${seq}`).slice(0, 12)}`;
      complaints.set(id, { id, service, status: 'open' });
      log({ id: 'citizen', role: 'citizen' }, 'complaint.file', service, { complaintId: id });
      return id;
    },
    resolveComplaint(actor, id, outcome, reason) {
      need(actor, 'complaint:resolve');
      const why = reasonOf(reason);
      const c = complaints.get(id);
      if (!c || c.status !== 'open') throw new NoShowError('Complaint is not open.', 'invalid_complaint');
      if (!['upheld', 'dismissed'].includes(outcome)) throw new NoShowError('Outcome must be upheld or dismissed.');
      c.status = outcome;
      log(actor, 'complaint.resolve', c.service, { complaintId: id, outcome, reason: why });
    },
    exportAudit(actor) {
      need(actor, 'audit:read');
      return audit.map((e) => JSON.parse(JSON.stringify(e)));
    },
    exportAggregate(actor, k = 5) {
      need(actor, 'audit:read');
      if (!Number.isInteger(k) || k < 2) throw new NoShowError('k must be an integer of at least 2.', 'invalid_k');
      const counts = new Map();
      audit.forEach((e) => counts.set(e.action, (counts.get(e.action) || 0) + 1));
      return [...counts.entries()].sort().map(([action, n]) => ({ action, count: n >= k ? n : null, suppressed: n < k }));
    },
    verifyAuditChain(entries = audit) {
      let prev = 'genesis';
      for (const e of entries) {
        const { prev: p, hash, ...body } = e;
        if (p !== prev || sha256Hex(`${prev}|${canonicalJson(body)}`) !== hash) return { ok: false, brokenAt: e.seq };
        prev = hash;
      }
      return { ok: true, brokenAt: null };
    },
  };
}
