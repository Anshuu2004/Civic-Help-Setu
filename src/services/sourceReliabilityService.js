/**
 * Civic data-source reliability scoring and contradiction resolver (#2824).
 *
 * A pure, in-memory, dependency-free engine that:
 *  1. scores a source for authority, freshness and completeness with explainable factors
 *     and an uncertainty value (deterministic, configurable, versioned);
 *  2. detects conflicting claims about the same subject and field across sources;
 *  3. routes every contradiction to a human editor queue. The engine may show an advisory
 *     suggestion, but it never chooses a value silently: a contested value is reported as
 *     contested until an editor resolves it.
 *
 * Boundaries (see docs/source-reliability-and-contradictions.md):
 *  - Scores describe sources, never people or places. Region, language and topic are not
 *    inputs, so they can not raise or lower a score (tested).
 *  - No fetching and no storage. Sources are supplied by callers (for example an admin
 *    import). URLs are reduced to scheme, host and path; credentials, query strings and
 *    fragments are dropped.
 *  - The audit hash is FNV-1a 64 bit: tamper-evident for casual edits, not cryptographic.
 */

export const CONFIG_SCHEMA_VERSION = 1;
export const ROLES = Object.freeze(['viewer', 'editor', 'senior_editor', 'admin']);
export const PUBLISHER_TYPES = Object.freeze([
  'government',
  'regulator',
  'municipal',
  'public_body',
  'news_media',
  'community',
  'unknown',
]);
export const CASE_STATES = Object.freeze(['open', 'pending_confirmation', 'resolved', 'reopened', 'dissolved']);

export const DEFAULT_CONFIG = Object.freeze({
  schemaVersion: CONFIG_SCHEMA_VERSION,
  version: '1.0.0',
  pseudonymSalt: 'synthetic-dev-salt-change-in-deployment',
  weights: Object.freeze({ authority: 0.45, freshness: 0.35, completeness: 0.2 }),
  authorityByPublisher: Object.freeze({
    government: 0.9,
    regulator: 0.9,
    municipal: 0.85,
    public_body: 0.75,
    news_media: 0.45,
    community: 0.3,
    unknown: 0.15,
  }),
  httpsBonus: 0.05,
  trustedHosts: Object.freeze([]), // set by a deployment; empty means no host bonus
  trustedHostBonus: 0.05,
  // Freshness half-life in days, by field class. Fees and deadlines go stale faster than addresses.
  halfLifeDays: Object.freeze({ default: 365, fee: 180, deadline: 90, hours: 365, address: 730, phone: 365 }),
  undatedFreshness: 0.3,
  requiredSourceFields: Object.freeze(['title', 'publisherType', 'lastUpdatedAt', 'contact', 'retrievedAt']),
  numericTolerance: Object.freeze({ default: 0 }),
  highImpactFields: Object.freeze(['fee', 'deadline', 'eligibility']),
  suggestionMargin: 0.15,
  maxClaimsPerSource: 500,
  maxTextLength: 300,
  lowScoreBelow: 0.4,
});

export class SourceReliabilityError extends Error {
  constructor(code, message, details) {
    super(message || code);
    this.name = 'SourceReliabilityError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DAY_MS = 86400000;
const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const clamp01 = (n) => Math.min(1, Math.max(0, n));
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** FNV-1a 64 bit, hex. Not cryptographic. */
export function fnv1a64(text) {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let i = 0; i < text.length; i += 1) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * prime) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
    .join(',')}}`;
}

function stripHidden(text) {
  let out = '';
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    const hidden =
      (c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127 || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);
    out += hidden ? '' : ch;
  }
  return out.replace(/\s+/g, ' ').trim();
}

const SAFE_ID = /^[A-Za-z0-9_.:-]{1,80}$/;

/** Keep scheme, host and path only. Returns null for anything that is not http(s). */
export function sanitizeUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 500) return null;
  let u;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (!u.hostname) return null;
  return { url: `${u.protocol}//${u.host}${u.pathname}`, host: u.hostname.toLowerCase(), https: u.protocol === 'https:' };
}

function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/.test(value)) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

function fieldClass(field, config) {
  return Object.prototype.hasOwnProperty.call(config.halfLifeDays, field) ? field : 'default';
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export function normalizeValue(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value;
  return String(value)
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9.\s:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Validate a source description with its structured claims. Free text is limited and
 * stripped of hidden characters. Unknown fields are rejected.
 */
export function validateSource(input, config = DEFAULT_CONFIG) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: [{ field: 'body', code: 'not_object' }], value: null };
  }
  const allowed = new Set(['id', 'url', 'title', 'publisherType', 'lastUpdatedAt', 'retrievedAt', 'contact', 'claims']);
  for (const k of Object.keys(input)) if (!allowed.has(k)) errors.push({ field: k, code: 'unknown_field' });

  if (typeof input.id !== 'string' || !SAFE_ID.test(input.id)) errors.push({ field: 'id', code: 'invalid' });
  if (!PUBLISHER_TYPES.includes(input.publisherType)) errors.push({ field: 'publisherType', code: 'invalid' });

  const value = { id: input.id, publisherType: input.publisherType, claims: [] };
  const text = (field, required) => {
    if (input[field] === undefined || input[field] === null || input[field] === '') {
      if (required) errors.push({ field, code: 'required' });
      return;
    }
    if (typeof input[field] !== 'string') return errors.push({ field, code: 'not_text' });
    const t = stripHidden(input[field]);
    if (t.length === 0 || t.length > config.maxTextLength) return errors.push({ field, code: t.length ? 'too_long' : 'empty' });
    value[field] = t;
  };
  text('title', true);
  text('contact', false);

  if (input.url !== undefined) {
    const u = sanitizeUrl(input.url);
    if (!u) errors.push({ field: 'url', code: 'invalid' });
    else {
      value.url = u.url;
      value.host = u.host;
      value.https = u.https;
    }
  }
  for (const f of ['lastUpdatedAt', 'retrievedAt']) {
    if (input[f] === undefined || input[f] === null) continue;
    if (parseDate(input[f]) === null) errors.push({ field: f, code: 'invalid_date' });
    else value[f] = input[f];
  }
  if (!value.retrievedAt && input.retrievedAt === undefined) errors.push({ field: 'retrievedAt', code: 'required' });

  if (!Array.isArray(input.claims)) errors.push({ field: 'claims', code: 'required' });
  else if (input.claims.length > config.maxClaimsPerSource) errors.push({ field: 'claims', code: 'too_many' });
  else {
    input.claims.forEach((c, i) => {
      const at = `claims[${i}]`;
      if (!c || typeof c !== 'object' || Array.isArray(c)) return errors.push({ field: at, code: 'not_object' });
      for (const k of Object.keys(c)) {
        if (!['subject', 'field', 'value', 'effectiveFrom', 'effectiveTo'].includes(k)) errors.push({ field: `${at}.${k}`, code: 'unknown_field' });
      }
      if (typeof c.subject !== 'string' || !SAFE_ID.test(c.subject)) errors.push({ field: `${at}.subject`, code: 'invalid' });
      if (typeof c.field !== 'string' || !/^[a-z][a-z0-9_]{0,40}$/.test(c.field)) errors.push({ field: `${at}.field`, code: 'invalid' });
      const v = c.value;
      const okValue = (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean' || (typeof v === 'string' && stripHidden(v).length > 0 && stripHidden(v).length <= config.maxTextLength);
      if (!okValue) errors.push({ field: `${at}.value`, code: 'invalid' });
      for (const f of ['effectiveFrom', 'effectiveTo']) {
        if (c[f] !== undefined && parseDate(c[f]) === null) errors.push({ field: `${at}.${f}`, code: 'invalid_date' });
      }
      if (c.effectiveFrom && c.effectiveTo && parseDate(c.effectiveFrom) > parseDate(c.effectiveTo)) {
        errors.push({ field: `${at}.effectiveTo`, code: 'before_from' });
      }
      if (errors.length === 0 || okValue) {
        value.claims.push({
          subject: c.subject,
          field: c.field,
          value: typeof v === 'string' ? stripHidden(v) : v,
          ...(c.effectiveFrom ? { effectiveFrom: c.effectiveFrom } : {}),
          ...(c.effectiveTo ? { effectiveTo: c.effectiveTo } : {}),
        });
      }
    });
  }
  return errors.length ? { ok: false, errors, value: null } : { ok: true, errors: [], value };
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

/**
 * Score one source. Returns authority, freshness, completeness (each 0..1), the weighted
 * total, a band, an uncertainty value and the factors behind every number.
 */
export function scoreSource(source, nowMs, config = DEFAULT_CONFIG, field = 'default') {
  const factors = [];
  let authority = config.authorityByPublisher[source.publisherType] ?? config.authorityByPublisher.unknown;
  factors.push({ code: `publisher_${source.publisherType}`, value: authority, why: `Publisher type ${source.publisherType}.` });
  if (source.https) {
    authority += config.httpsBonus;
    factors.push({ code: 'https', value: config.httpsBonus, why: 'Served over https.' });
  }
  if (source.host && config.trustedHosts.includes(source.host)) {
    authority += config.trustedHostBonus;
    factors.push({ code: 'trusted_host', value: config.trustedHostBonus, why: 'Host is on the configured trusted list.' });
  }
  authority = clamp01(authority);

  let uncertainty = 0.1;
  let freshness;
  const updated = source.lastUpdatedAt ? parseDate(source.lastUpdatedAt) : null;
  const anomalies = [];
  if (updated === null) {
    freshness = config.undatedFreshness;
    uncertainty += 0.25;
    factors.push({ code: 'undated', value: freshness, why: 'No last-updated date, so freshness is assumed low.' });
  } else {
    let ageDays = (nowMs - updated) / DAY_MS;
    if (ageDays < 0) {
      anomalies.push('last_updated_in_future');
      ageDays = 0;
      uncertainty += 0.15;
    }
    const half = config.halfLifeDays[fieldClass(field, config)];
    freshness = 0.5 ** (ageDays / half);
    factors.push({ code: 'age', value: round(freshness), why: `${Math.round(ageDays)} days old, half-life ${half} days.` });
  }

  const missing = config.requiredSourceFields.filter((f) => source[f] === undefined || source[f] === null || source[f] === '');
  const datedClaims = source.claims.filter((c) => c.effectiveFrom).length;
  const claimShare = source.claims.length ? datedClaims / source.claims.length : 0;
  const present = (config.requiredSourceFields.length - missing.length) / config.requiredSourceFields.length;
  const completeness = clamp01(0.8 * present + 0.2 * claimShare);
  factors.push({ code: 'completeness', value: round(completeness), why: missing.length ? `Missing: ${missing.join(', ')}.` : 'All required descriptive fields present.' });
  if (!source.claims.length) uncertainty += 0.1;

  const w = config.weights;
  const total = clamp01(w.authority * authority + w.freshness * freshness + w.completeness * completeness);
  return {
    advisory: true,
    total: round(total),
    band: total >= 0.7 ? 'high' : total >= config.lowScoreBelow ? 'medium' : 'low',
    authority: round(authority),
    freshness: round(freshness),
    completeness: round(completeness),
    uncertainty: round(clamp01(uncertainty), 2),
    anomalies,
    factors,
    configVersion: config.version,
  };
}

// ---------------------------------------------------------------------------
// Contradiction detection
// ---------------------------------------------------------------------------

function overlaps(a, b) {
  const aFrom = a.effectiveFrom ? parseDate(a.effectiveFrom) : -Infinity;
  const aTo = a.effectiveTo ? parseDate(a.effectiveTo) : Infinity;
  const bFrom = b.effectiveFrom ? parseDate(b.effectiveFrom) : -Infinity;
  const bTo = b.effectiveTo ? parseDate(b.effectiveTo) : Infinity;
  return aFrom <= bTo && bFrom <= aTo;
}

function sameValue(a, b, field, config) {
  const x = normalizeValue(a);
  const y = normalizeValue(b);
  if (typeof x === 'number' && typeof y === 'number') {
    const tol = config.numericTolerance[field] ?? config.numericTolerance.default;
    return Math.abs(x - y) <= tol;
  }
  return x === y;
}

/**
 * Find contradictions across sources. Two claims conflict when they are about the same
 * subject and field, come from different sources, have overlapping effective periods and
 * differ in value. Output is sorted and deterministic.
 */
export function detectContradictions(sources, nowMs, config = DEFAULT_CONFIG) {
  const groups = new Map();
  for (const s of sources) {
    for (const c of s.claims) {
      const key = `${c.subject}|${c.field}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ sourceId: s.id, claim: c, source: s });
    }
  }
  const out = [];
  for (const [key, entries] of [...groups.entries()].sort((a, b) => cmp(a[0], b[0]))) {
    const [subject, field] = key.split('|');
    // Cluster entries that agree with each other.
    const clusters = [];
    let conflicting = false;
    for (const e of entries.sort((a, b) => cmp(a.sourceId, b.sourceId))) {
      const home = clusters.find((cl) => sameValue(cl.value, e.claim.value, field, config));
      if (home) home.members.push(e);
      else clusters.push({ value: e.claim.value, members: [e] });
    }
    if (clusters.length > 1) {
      // Only a conflict if some pair from different clusters overlaps in time.
      for (let i = 0; i < clusters.length && !conflicting; i += 1) {
        for (let j = i + 1; j < clusters.length && !conflicting; j += 1) {
          conflicting = clusters[i].members.some((a) => clusters[j].members.some((b) => a.sourceId !== b.sourceId && overlaps(a.claim, b.claim)));
        }
      }
    }
    if (!conflicting) continue;
    const scored = clusters.map((cl) => {
      const scores = cl.members.map((m) => scoreSource(m.source, nowMs, config, field).total);
      return {
        value: cl.value,
        sourceIds: cl.members.map((m) => m.sourceId),
        bestScore: round(Math.max(...scores)),
      };
    });
    scored.sort((a, b) => b.bestScore - a.bestScore || cmp(String(a.value), String(b.value)));
    const margin = round(scored[0].bestScore - scored[1].bestScore);
    out.push({
      id: `CT-${fnv1a64(key).slice(0, 10)}`,
      subject,
      field,
      highImpact: config.highImpactFields.includes(field),
      clusters: scored,
      fingerprint: fnv1a64(stableStringify(scored.map((c) => [c.value, c.sourceIds]))),
      suggestion:
        margin >= config.suggestionMargin
          ? { advisory: true, value: scored[0].value, sourceIds: scored[0].sourceIds, margin, why: `Backed by the more reliable source(s) by a margin of ${margin}. An editor must confirm.` }
          : null,
      noClearLeader: margin < config.suggestionMargin,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export function validateConfig(cfg) {
  const errors = [];
  if (!cfg || typeof cfg !== 'object') return { ok: false, errors: ['config_not_object'] };
  if (cfg.schemaVersion !== CONFIG_SCHEMA_VERSION) errors.push('schema_version_mismatch');
  if (typeof cfg.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(cfg.version)) errors.push('version_invalid');
  const w = cfg.weights || {};
  const sum = (w.authority || 0) + (w.freshness || 0) + (w.completeness || 0);
  if (Math.abs(sum - 1) > 1e-9 || [w.authority, w.freshness, w.completeness].some((x) => !(x >= 0))) errors.push('weights_must_sum_to_1');
  for (const t of PUBLISHER_TYPES) {
    const a = cfg.authorityByPublisher?.[t];
    if (!(a >= 0 && a <= 1)) errors.push(`authority_${t}_range`);
  }
  if (!(cfg.halfLifeDays?.default > 0)) errors.push('halfLife_default_required');
  for (const [k, v] of Object.entries(cfg.halfLifeDays || {})) if (!(v > 0)) errors.push(`halfLife_${k}_positive`);
  if (!(cfg.suggestionMargin >= 0 && cfg.suggestionMargin <= 1)) errors.push('suggestionMargin_range');
  if (typeof cfg.pseudonymSalt !== 'string' || cfg.pseudonymSalt.length < 8) errors.push('pseudonymSalt_short');
  if (!Array.isArray(cfg.highImpactFields)) errors.push('highImpactFields_required');
  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Registry: sources, contradiction queue, editor actions, audit
// ---------------------------------------------------------------------------

const CAPABILITIES = Object.freeze({
  ingest: ['editor', 'senior_editor', 'admin'],
  resolve: ['editor', 'senior_editor', 'admin'],
  confirm: ['senior_editor', 'admin'],
  reopen: ['viewer', 'editor', 'senior_editor', 'admin'],
  viewQueue: ['editor', 'senior_editor', 'admin'],
  configure: ['admin'],
  exportAudit: ['senior_editor', 'admin'],
});

export function createReliabilityRegistry({ config = DEFAULT_CONFIG, now = () => Date.now() } = {}) {
  const first = validateConfig(config);
  if (!first.ok) throw new SourceReliabilityError('invalid_config', 'Configuration rejected', first.errors);
  let active = config;
  const configHistory = [config];
  const sources = new Map();
  const revisions = new Map();
  const cases = new Map(); // id -> case record
  const audit = [];
  const iso = () => new Date(now()).toISOString();
  const pseudonym = (id) => `u_${fnv1a64(`${active.pseudonymSalt}|${id}`).slice(0, 12)}`;

  const requireRole = (actor, capability) => {
    if (!actor || typeof actor.id !== 'string' || !actor.id || !ROLES.includes(actor.role)) {
      throw new SourceReliabilityError('unauthenticated', 'A valid actor is required');
    }
    if (!CAPABILITIES[capability].includes(actor.role)) {
      throw new SourceReliabilityError('forbidden', `Role ${actor.role} may not ${capability}`);
    }
  };

  const record = (type, actor, data) => {
    const prev = audit.length ? audit[audit.length - 1].hash : 'genesis';
    const entry = {
      seq: audit.length + 1,
      at: iso(),
      type,
      actorRef: actor ? pseudonym(actor.id) : 'system',
      actorRole: actor ? actor.role : 'system',
      configVersion: active.version,
      data: data || {},
      prevHash: prev,
    };
    entry.hash = fnv1a64(`${prev}|${stableStringify({ ...entry, hash: undefined })}`);
    audit.push(entry);
  };

  const getCase = (id) => {
    const c = cases.get(id);
    if (!c) throw new SourceReliabilityError('not_found', 'Case not found');
    return c;
  };

  const publicCase = (c) => ({
    id: c.id,
    subject: c.subject,
    field: c.field,
    state: c.state,
    highImpact: c.highImpact,
    clusters: c.clusters.map((x) => ({ value: x.value, sourceIds: [...x.sourceIds], bestScore: x.bestScore })),
    suggestion: c.suggestion,
    noClearLeader: c.noClearLeader,
    resolution: c.resolution ? { ...c.resolution } : null,
    history: c.history.map((h) => ({ ...h })),
  });

  /** Recompute contradictions against the current sources and reconcile with the queue. */
  const reconcile = (actor) => {
    const detected = detectContradictions([...sources.values()], now(), active);
    const seen = new Set();
    for (const d of detected) {
      seen.add(d.id);
      const existing = cases.get(d.id);
      if (!existing) {
        cases.set(d.id, { ...d, state: 'open', resolution: null, history: [{ at: iso(), event: 'detected' }] });
        record('case.detected', actor, { caseId: d.id, field: d.field });
      } else if (existing.fingerprint !== d.fingerprint || existing.state === 'dissolved') {
        const wasResolved = existing.state === 'resolved' || existing.state === 'pending_confirmation';
        Object.assign(existing, d, { state: wasResolved || existing.state === 'dissolved' ? 'reopened' : existing.state });
        existing.history.push({ at: iso(), event: wasResolved ? 'reopened_new_evidence' : 'updated' });
        record('case.updated', actor, { caseId: d.id, state: existing.state });
      } else {
        Object.assign(existing, { suggestion: d.suggestion, clusters: d.clusters, noClearLeader: d.noClearLeader });
      }
    }
    for (const c of cases.values()) {
      if (!seen.has(c.id) && c.state !== 'dissolved') {
        c.state = 'dissolved';
        c.history.push({ at: iso(), event: 'dissolved_no_conflict' });
        record('case.dissolved', actor, { caseId: c.id });
      }
    }
  };

  return {
    get config() {
      return active;
    },

    ingestSource(actor, input) {
      requireRole(actor, 'ingest');
      const checked = validateSource(input, active);
      if (!checked.ok) throw new SourceReliabilityError('validation_failed', 'Source rejected by validation', checked.errors);
      const rev = (revisions.get(checked.value.id) || 0) + 1;
      revisions.set(checked.value.id, rev);
      sources.set(checked.value.id, checked.value);
      record('source.ingested', actor, { sourceId: checked.value.id, revision: rev, claims: checked.value.claims.length });
      reconcile(actor);
      return { id: checked.value.id, revision: rev, score: scoreSource(checked.value, now(), active) };
    },

    removeSource(actor, id, reason) {
      requireRole(actor, 'ingest');
      if (!sources.has(id)) throw new SourceReliabilityError('not_found', 'Source not found');
      const r = stripHidden(typeof reason === 'string' ? reason : '');
      if (!r) throw new SourceReliabilityError('note_required', 'A reason is required');
      sources.delete(id);
      record('source.removed', actor, { sourceId: id });
      reconcile(actor);
    },

    scoreOf(id, field = 'default') {
      const s = sources.get(id);
      if (!s) throw new SourceReliabilityError('not_found', 'Source not found');
      return scoreSource(s, now(), active, field);
    },

    queue(actor, { state } = {}) {
      requireRole(actor, 'viewQueue');
      return [...cases.values()]
        .filter((c) => (state ? c.state === state : c.state !== 'dissolved'))
        .sort((a, b) => Number(b.highImpact) - Number(a.highImpact) || cmp(a.id, b.id))
        .map(publicCase);
    },

    /**
     * What a public page may show. Contested values are never resolved by the engine: the
     * result says so and lists the sources, so the page can say "sources disagree".
     */
    currentValue(subject, field) {
      const claims = [];
      for (const s of sources.values()) for (const c of s.claims) if (c.subject === subject && c.field === field) claims.push({ s, c });
      if (claims.length === 0) return { status: 'unknown', value: null };
      const c = [...cases.values()].find((x) => x.subject === subject && x.field === field && x.state !== 'dissolved');
      if (!c) return { status: 'agreed', value: claims.sort((a, b) => cmp(a.s.id, b.s.id))[0].c.value, sourceIds: claims.map((x) => x.s.id).sort() };
      if (c.state === 'resolved') {
        return c.resolution.type === 'choose'
          ? { status: 'resolved', value: c.resolution.value, caseId: c.id }
          : { status: 'resolved_note', value: null, caseId: c.id, note: c.resolution.note, type: c.resolution.type };
      }
      return { status: 'contested', value: null, caseId: c.id, candidates: c.clusters.map((x) => ({ value: x.value, sourceIds: [...x.sourceIds] })) };
    },

    /**
     * Editor decision. type: 'choose' (needs value), 'both_valid' or 'cannot_determine'
     * (both need a note). Fields in highImpactFields wait for a senior second confirmation.
     */
    resolveCase(actor, id, decision) {
      requireRole(actor, 'resolve');
      const c = getCase(id);
      if (!['open', 'reopened'].includes(c.state)) throw new SourceReliabilityError('invalid_transition', `Cannot resolve a case in state ${c.state}`);
      if (!decision || !['choose', 'both_valid', 'cannot_determine'].includes(decision.type)) throw new SourceReliabilityError('invalid_decision', 'Unknown decision type');
      const note = stripHidden(typeof decision.note === 'string' ? decision.note : '');
      if (!note || note.length > active.maxTextLength) throw new SourceReliabilityError('note_required', 'A short reason is required');
      let value;
      if (decision.type === 'choose') {
        const match = c.clusters.find((cl) => sameValue(cl.value, decision.value, c.field, active));
        if (!match) throw new SourceReliabilityError('value_not_a_candidate', 'The chosen value must be one of the claimed values');
        value = match.value;
      }
      c.resolution = { type: decision.type, ...(decision.type === 'choose' ? { value } : {}), note, resolvedBy: pseudonym(actor.id), resolvedByRole: actor.role, at: iso() };
      if (c.highImpact) {
        c.state = 'pending_confirmation';
        c.history.push({ at: iso(), event: 'resolution_proposed' });
      } else {
        c.state = 'resolved';
        c.history.push({ at: iso(), event: 'resolved' });
      }
      record('case.resolve', actor, { caseId: id, type: decision.type, state: c.state });
      return publicCase(c);
    },

    /** Second pair of eyes for high-impact fields. Must be a different, senior person. */
    confirmCase(actor, id, approve, note) {
      requireRole(actor, 'confirm');
      const c = getCase(id);
      if (c.state !== 'pending_confirmation') throw new SourceReliabilityError('invalid_transition', `Cannot confirm a case in state ${c.state}`);
      if (pseudonym(actor.id) === c.resolution.resolvedBy) throw new SourceReliabilityError('conflict_of_interest', 'The confirmer must be a different person');
      const n = stripHidden(typeof note === 'string' ? note : '');
      if (!approve && !n) throw new SourceReliabilityError('note_required', 'A reason is required to send it back');
      if (approve) {
        c.state = 'resolved';
        c.resolution.confirmedBy = pseudonym(actor.id);
        c.history.push({ at: iso(), event: 'confirmed' });
      } else {
        c.state = 'reopened';
        c.resolution = null;
        c.history.push({ at: iso(), event: 'sent_back' });
      }
      record(approve ? 'case.confirmed' : 'case.sent_back', actor, { caseId: id });
      return publicCase(c);
    },

    /** Anyone (including a publisher or resident via an editor) can ask for a second look. */
    requestReview(actor, id, reason) {
      requireRole(actor, 'reopen');
      const c = getCase(id);
      if (c.state !== 'resolved') throw new SourceReliabilityError('invalid_transition', `Cannot reopen a case in state ${c.state}`);
      const r = stripHidden(typeof reason === 'string' ? reason : '');
      if (!r || r.length > active.maxTextLength) throw new SourceReliabilityError('note_required', 'A short reason is required');
      c.state = 'reopened';
      c.resolution = null;
      c.history.push({ at: iso(), event: 'review_requested' });
      record('case.review_requested', actor, { caseId: id });
      return publicCase(c);
    },

    setConfig(actor, next) {
      requireRole(actor, 'configure');
      const checked = validateConfig(next);
      if (!checked.ok) throw new SourceReliabilityError('invalid_config', 'Configuration rejected', checked.errors);
      if (configHistory.some((c) => c.version === next.version)) throw new SourceReliabilityError('version_exists', 'Configuration versions are immutable; use a new version');
      const from = active.version;
      active = Object.freeze({ ...next });
      configHistory.push(active);
      record('config.changed', actor, { from, to: next.version });
      reconcile(actor);
      return active.version;
    },

    rollbackConfig(actor, version) {
      requireRole(actor, 'configure');
      const target = configHistory.find((c) => c.version === version);
      if (!target) throw new SourceReliabilityError('unknown_version', 'No such configuration version');
      const from = active.version;
      active = target;
      record('config.rolled_back', actor, { from, to: version });
      reconcile(actor);
      return active.version;
    },

    configVersions() {
      return configHistory.map((c) => c.version);
    },

    verifyAudit() {
      let prev = 'genesis';
      for (const e of audit) {
        const expected = fnv1a64(`${prev}|${stableStringify({ ...e, hash: undefined })}`);
        if (e.prevHash !== prev || e.hash !== expected) return { ok: false, brokenAt: e.seq };
        prev = e.hash;
      }
      return { ok: true, entries: audit.length, head: prev };
    },

    /** Pseudonymous refs only; no editor free text. */
    exportAudit(actor) {
      requireRole(actor, 'exportAudit');
      const verification = this.verifyAudit();
      record('audit.exported', actor, { entries: audit.length });
      return { schema: 'source-reliability-audit/1', exportedAt: iso(), verification, entries: audit.map((e) => JSON.parse(JSON.stringify(e))) };
    },

    _auditForTest() {
      return audit;
    },
  };
}
