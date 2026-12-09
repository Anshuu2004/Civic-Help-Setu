/**
 * Cross-channel duplicate grievance detection (#2733).
 *
 * A pure, dependency-free core that proposes "this complaint may be the same issue as
 * that one" across web, mobile, email-imported and call-centre channels. It never
 * merges anything by itself: every proposal is a suggestion that a human reviewer must
 * confirm, and every confirmed link can be undone or appealed.
 *
 * Layers (kept separate on purpose):
 *  1. validateComplaint  - whitelist + bounds. Anything not on the whitelist (name,
 *                          phone, email, attachments) is dropped before scoring.
 *  2. rules              - deterministic hard rules (ward, asset, time window).
 *                          Versioned as RULE_VERSION.
 *  3. embedder           - replaceable. The built-in one is a hashed character and word
 *                          n-gram embedding. It is lexical, NOT a learned semantic model,
 *                          and it does not match across languages. A real multilingual
 *                          model can be injected through `options.embedder`.
 *                          Versioned as MODEL_VERSION.
 *  4. scoring + bands    - weighted score, then thresholds into "suggest" / "review".
 *  5. case store         - review queue, confirm / reject / undo / appeal, notification
 *                          outbox and a hash-chained audit log. Complaints are linked,
 *                          never merged, so every complainant keeps their own record,
 *                          updates and appeal rights.
 *  6. evaluation         - precision / recall, per-language and low-quality breakdowns
 *                          and threshold tuning against labelled pairs.
 *
 * Privacy: audit events, notifications and queue entries hold ids, scores and versions,
 * never complaint text, names, phone numbers or e-mail addresses.
 *
 * No storage, network or clock access happens here. Time comes from `options.now`.
 */

export const MODEL_VERSION = 'hashed-ngram-embed-1';
export const RULE_VERSION = 'dup-rules-2026.12.1';
export const SCHEMA_VERSION = 1;

export const CHANNELS = Object.freeze(['web', 'mobile', 'email_import', 'call_centre']);

export const DEFAULT_CONFIG = Object.freeze({
  dim: 256,
  timeWindowHours: 168,
  suggestMin: 0.8,
  reviewMin: 0.6,
  weights: Object.freeze({ semantic: 0.7, asset: 0.2, time: 0.1 }),
  maxCandidates: 5,
  maxTextLength: 2000,
  maxPool: 5000,
  lowQualityTokens: 4,
  maxAuditEvents: 10000,
});

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const WARD_RE = /^[A-Za-z0-9_-]{1,32}$/;
const LANG_RE = /^[a-z]{2,3}(-[A-Za-z]{4})?$/;
const REASON_MIN = 5;
const REASON_MAX = 500;

export class DuplicateGrievanceError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'DuplicateGrievanceError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Hashing helpers
// ---------------------------------------------------------------------------

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const PRIMES = [];
for (let n = 2; PRIMES.length < 64; n += 1) {
  if (PRIMES.every((p) => n % p !== 0)) PRIMES.push(n);
}
const frac = (x) => x - Math.floor(x);
const SHA_K = PRIMES.map((p) => Math.floor(frac(Math.cbrt(p)) * 4294967296) >>> 0);
const SHA_H0 = PRIMES.slice(0, 8).map((p) => Math.floor(frac(Math.sqrt(p)) * 4294967296) >>> 0);

/** SHA-256 of a string (UTF-8), lower-case hex. Used for the audit hash chain. */
export function sha256Hex(input) {
  const msg = new TextEncoder().encode(String(input));
  const len = msg.length;
  const total = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, Math.floor((len * 8) / 4294967296));
  dv.setUint32(total - 4, (len * 8) >>> 0);
  const h = SHA_H0.slice();
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    const v = [a, b, c, d, e, f, g, hh];
    for (let i = 0; i < 8; i += 1) h[i] = (h[i] + v[i]) >>> 0;
  }
  return h.map((x) => x.toString(16).padStart(8, '0')).join('');
}

// ---------------------------------------------------------------------------
// Text handling
// ---------------------------------------------------------------------------

/**
 * Remove obvious personal identifiers before text reaches an embedder or a log:
 * e-mail addresses, 12-digit national-id-like numbers and phone-like digit runs.
 */
export function redactText(text) {
  return String(text ?? '')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, ' ')
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, ' ')
    .replace(/\+?\d[\d\s-]{8,}\d/g, ' ');
}

function stripControl(str) {
  let out = '';
  for (const ch of str) {
    const code = ch.codePointAt(0);
    const control = code < 0x20 || (code >= 0x7f && code <= 0x9f) || (code >= 0x200b && code <= 0x200f) || (code >= 0x2028 && code <= 0x202e) || code === 0xfeff;
    out += control ? ' ' : ch;
  }
  return out;
}

/** NFKC, lower-case, control characters stripped, whitespace collapsed. */
export function normalizeText(text) {
  return stripControl(String(text ?? '').normalize('NFKC').toLowerCase())
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(text) {
  return normalizeText(redactText(text)).match(/[\p{L}\p{N}\p{M}]+/gu) || [];
}

// ---------------------------------------------------------------------------
// Validation (data minimisation: only whitelisted fields survive)
// ---------------------------------------------------------------------------

function parseTime(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.length <= 40) {
    const t = Date.parse(value);
    if (Number.isFinite(t)) return t;
  }
  return null;
}

/**
 * Validate and minimise one complaint. Returns { ok, errors, value }.
 * `value` has only: id, channel, text, ward, assetId, language, createdAt (ms).
 */
export function validateComplaint(input, config = DEFAULT_CONFIG) {
  const errors = [];
  const c = input && typeof input === 'object' ? input : {};
  if (typeof c.id !== 'string' || !ID_RE.test(c.id)) errors.push('id');
  if (!CHANNELS.includes(c.channel)) errors.push('channel');
  if (typeof c.text !== 'string' || c.text.trim().length === 0 || c.text.length > config.maxTextLength) {
    errors.push('text');
  }
  if (c.ward !== undefined && c.ward !== null && (typeof c.ward !== 'string' || !WARD_RE.test(c.ward))) {
    errors.push('ward');
  }
  if (c.assetId !== undefined && c.assetId !== null && (typeof c.assetId !== 'string' || !ID_RE.test(c.assetId))) {
    errors.push('assetId');
  }
  if (c.language !== undefined && c.language !== null && (typeof c.language !== 'string' || !LANG_RE.test(c.language))) {
    errors.push('language');
  }
  const createdAt = parseTime(c.createdAt);
  if (createdAt === null) errors.push('createdAt');
  if (errors.length) return { ok: false, errors, value: null };
  return {
    ok: true,
    errors: [],
    value: {
      id: c.id,
      channel: c.channel,
      text: c.text,
      ward: c.ward || null,
      assetId: c.assetId || null,
      language: c.language || null,
      createdAt,
    },
  };
}

// ---------------------------------------------------------------------------
// Embedding
// ---------------------------------------------------------------------------

/**
 * Built-in embedder: signed feature hashing of word unigrams and in-word character
 * trigrams, L2 normalised. Deterministic and script-agnostic (works on any language
 * that separates words with spaces), but purely lexical.
 */
export function hashedEmbedding(text, dim = DEFAULT_CONFIG.dim) {
  const vec = new Float64Array(dim);
  const tokens = tokenize(text);
  const add = (feature, weight) => {
    const h = fnv1a(feature);
    const sign = (h >>> 31) & 1 ? -1 : 1;
    vec[h % dim] += sign * weight;
  };
  for (const tok of tokens) {
    add(`w:${tok}`, 1);
    const padded = `^${tok}$`;
    if (padded.length > 3) {
      for (let i = 0; i + 3 <= padded.length; i += 1) add(`c:${padded.slice(i, i + 3)}`, 0.5);
    }
  }
  let norm = 0;
  for (let i = 0; i < dim; i += 1) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) for (let i = 0; i < dim; i += 1) vec[i] /= norm;
  return Array.from(vec);
}

export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  const v = dot / Math.sqrt(na * nb);
  return Math.max(0, Math.min(1, v));
}

/** Word-set Jaccard similarity. Used as the safe fallback when the embedder fails. */
export function jaccard(textA, textB) {
  const a = new Set(tokenize(textA));
  const b = new Set(tokenize(textB));
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / (a.size + b.size - inter);
}

// ---------------------------------------------------------------------------
// Rules and scoring
// ---------------------------------------------------------------------------

function resolveConfig(options = {}) {
  const cfg = {
    ...DEFAULT_CONFIG,
    ...(options.config || {}),
    weights: { ...DEFAULT_CONFIG.weights, ...((options.config && options.config.weights) || {}) },
  };
  if (!(cfg.reviewMin >= 0 && cfg.suggestMin <= 1 && cfg.reviewMin <= cfg.suggestMin)) {
    throw new DuplicateGrievanceError('bad_config', 'thresholds must satisfy 0 <= reviewMin <= suggestMin <= 1');
  }
  const wsum = cfg.weights.semantic + cfg.weights.asset + cfg.weights.time;
  if (!(wsum > 0) || Math.abs(wsum - 1) > 1e-9) {
    throw new DuplicateGrievanceError('bad_config', 'weights must sum to 1');
  }
  return cfg;
}

/**
 * Deterministic hard rules. Returns { pass, reasons[], components }.
 * Different ward, different asset, or outside the time window can never be proposed,
 * whatever the text similarity is.
 */
export function applyRules(a, b, config = DEFAULT_CONFIG) {
  const reasons = [];
  if (a.ward && b.ward && a.ward !== b.ward) reasons.push('ward_mismatch');
  let assetScore = 0.5;
  if (a.assetId && b.assetId) {
    if (a.assetId === b.assetId) assetScore = 1;
    else reasons.push('asset_mismatch');
  }
  const hours = Math.abs(a.createdAt - b.createdAt) / 3600000;
  if (hours > config.timeWindowHours) reasons.push('outside_time_window');
  const timeScore = Math.max(0, 1 - hours / config.timeWindowHours);
  return { pass: reasons.length === 0, reasons, components: { asset: assetScore, time: timeScore } };
}

function band(score, cfg) {
  if (score >= cfg.suggestMin) return 'suggest';
  if (score >= cfg.reviewMin) return 'review';
  return 'none';
}

/** Score one pair. Returns { pass, score, band, components, reasons, degraded }. */
export function scorePair(a, b, options = {}) {
  const cfg = resolveConfig(options);
  const rules = applyRules(a, b, cfg);
  if (!rules.pass) {
    return { pass: false, score: 0, band: 'none', components: { semantic: 0, ...rules.components }, reasons: rules.reasons, degraded: false };
  }
  let semantic;
  let degraded = false;
  try {
    const embed = options.embedder || ((t) => hashedEmbedding(t, cfg.dim));
    semantic = cosine(embed(redactText(a.text)), embed(redactText(b.text)));
  } catch {
    semantic = jaccard(a.text, b.text);
    degraded = true;
  }
  const w = cfg.weights;
  const score = Math.round((w.semantic * semantic + w.asset * rules.components.asset + w.time * rules.components.time) * 1e6) / 1e6;
  return {
    pass: true,
    score,
    band: band(score, cfg),
    components: { semantic: Math.round(semantic * 1e6) / 1e6, ...rules.components },
    reasons: [],
    degraded,
  };
}

const MESSAGES = Object.freeze({
  same_asset: 'Both complaints name the same asset.',
  asset_unknown: 'At least one complaint does not name an asset, so the asset was not used as evidence.',
  similar_text: 'The wording is similar.',
  close_in_time: 'They were filed close together in time.',
  same_ward: 'Both complaints are in the same ward.',
  needs_human: 'This is only a suggestion. A reviewer decides, and both complainants keep their own complaint.',
});

/** Plain-language explanation as message codes plus text from a replaceable catalog. */
export function explainCandidate(candidate, catalog = MESSAGES) {
  const codes = [];
  if (candidate.components.semantic >= 0.5) codes.push('similar_text');
  codes.push(candidate.components.asset === 1 ? 'same_asset' : 'asset_unknown');
  if (candidate.components.time >= 0.5) codes.push('close_in_time');
  if (candidate.sameWard) codes.push('same_ward');
  codes.push('needs_human');
  return codes.map((code) => ({ code, text: catalog[code] || MESSAGES[code] }));
}

/**
 * Propose duplicates of `incoming` among `pool`. Never merges and never auto-confirms.
 * Result always carries modelVersion and ruleVersion.
 *  status: 'ok' | 'degraded' (lexical fallback used) | 'invalid' | 'unavailable'
 * When status is 'unavailable' the caller must send the complaint to manual triage.
 */
export function detectDuplicates(incoming, pool, options = {}) {
  const cfg = resolveConfig(options);
  const base = {
    schemaVersion: SCHEMA_VERSION,
    modelVersion: options.modelVersion || MODEL_VERSION,
    ruleVersion: RULE_VERSION,
    requiresHumanConfirmation: true,
    candidates: [],
    excluded: { ward_mismatch: 0, asset_mismatch: 0, outside_time_window: 0, invalid: 0, below_threshold: 0 },
  };
  const inc = validateComplaint(incoming, cfg);
  if (!inc.ok) return { ...base, status: 'invalid', errors: inc.errors };
  base.incomingId = inc.value.id;
  if (!Array.isArray(pool)) return { ...base, status: 'invalid', errors: ['pool'] };
  const list = pool.slice(0, cfg.maxPool);
  let status = 'ok';
  const found = [];
  let scored = 0;
  let failed = 0;
  for (const raw of list) {
    const other = validateComplaint(raw, cfg);
    if (!other.ok) {
      base.excluded.invalid += 1;
      continue;
    }
    if (other.value.id === inc.value.id) continue;
    let r;
    try {
      r = scorePair(inc.value, other.value, options);
    } catch (err) {
      if (err instanceof DuplicateGrievanceError) throw err;
      failed += 1;
      continue;
    }
    scored += 1;
    if (!r.pass) {
      for (const reason of r.reasons) base.excluded[reason] += 1;
      continue;
    }
    if (r.degraded) status = 'degraded';
    if (r.band === 'none') {
      base.excluded.below_threshold += 1;
      continue;
    }
    const cand = {
      complaintId: other.value.id,
      channel: other.value.channel,
      score: r.score,
      band: r.band,
      components: r.components,
      sameWard: Boolean(inc.value.ward && inc.value.ward === other.value.ward),
      degraded: r.degraded,
    };
    cand.explanation = explainCandidate(cand, options.messages);
    found.push(cand);
  }
  if (failed > 0 && scored === 0) return { ...base, status: 'unavailable', errors: ['scoring_failed'] };
  found.sort((x, y) => y.score - x.score || (x.complaintId < y.complaintId ? -1 : 1));
  return { ...base, status, candidates: found.slice(0, cfg.maxCandidates) };
}

// ---------------------------------------------------------------------------
// Review case store: queue, confirm / reject / undo / appeal, audit, notifications
// ---------------------------------------------------------------------------

export const ROLE_PERMISSIONS = Object.freeze({
  system: Object.freeze(['propose']),
  reviewer: Object.freeze(['propose', 'confirm', 'reject', 'undo', 'resolve_appeal']),
  admin: Object.freeze(['propose', 'confirm', 'reject', 'undo', 'resolve_appeal']),
  citizen: Object.freeze(['appeal']),
});

const CASE_STATUSES = Object.freeze(['pending', 'confirmed', 'rejected', 'undone']);
const CASE_FIELDS = Object.freeze([
  'caseId', 'complaintId', 'matchedId', 'score', 'band', 'components', 'modelVersion', 'ruleVersion',
  'status', 'createdAt', 'decidedBy', 'decisionReason', 'appeal', 'history',
]);

/**
 * Load one case that an earlier store returned (snapshot(), get() or an action) and that the
 * caller kept in persistent storage (#2753). Only the case fields are copied; anything else the
 * caller stored next to them is ignored. Throws DuplicateGrievanceError('bad_case') when the
 * record does not look like a case this module produced.
 */
function restoreCase(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const ids = [s.complaintId, s.matchedId];
  const ok =
    ids.every((id) => typeof id === 'string' && ID_RE.test(id)) &&
    s.complaintId !== s.matchedId &&
    s.caseId === `dup-${[...ids].sort().join('--')}` &&
    CASE_STATUSES.includes(s.status) &&
    typeof s.score === 'number' && s.score >= 0 && s.score <= 1 &&
    Array.isArray(s.history) &&
    (s.appeal === null || s.appeal === undefined || (typeof s.appeal === 'object' && !Array.isArray(s.appeal)));
  if (!ok) throw new DuplicateGrievanceError('bad_case', 'saved case is not valid');
  const c = {};
  for (const field of CASE_FIELDS) c[field] = s[field] === undefined ? null : JSON.parse(JSON.stringify(s[field]));
  return c;
}

function cleanReason(reason) {
  const r = typeof reason === 'string' ? reason.trim() : '';
  if (r.length < REASON_MIN || r.length > REASON_MAX) {
    throw new DuplicateGrievanceError('bad_reason', `reason must be ${REASON_MIN}-${REASON_MAX} characters`);
  }
  return r;
}

/**
 * Create an in-memory case store. Persistence is the caller's job: `snapshot()` returns
 * plain data and `auditLog()` can be exported and checked with `verifyAuditLog`.
 *
 * `options.cases` (optional, #2753): cases saved from an earlier store, loaded before any
 * action so a persistent caller can apply the same rules to stored records. Default: none,
 * so the store starts empty exactly as before.
 */
export function createDuplicateCaseStore(options = {}) {
  const cfg = resolveConfig(options);
  const now = options.now || (() => Date.now());
  const cases = new Map();
  for (const saved of Array.isArray(options.cases) ? options.cases : []) {
    const restored = restoreCase(saved);
    cases.set(restored.caseId, restored);
  }
  const audit = [];
  const outbox = [];
  let seq = 0;

  function record(type, caseId, actor, extra = {}) {
    seq += 1;
    const prevHash = audit.length ? audit[audit.length - 1].hash : '0'.repeat(64);
    const body = {
      seq,
      at: now(),
      type,
      caseId: caseId || null,
      actorId: actor && actor.id ? actor.id : null,
      actorRole: actor && actor.role ? actor.role : null,
      modelVersion: MODEL_VERSION,
      ruleVersion: RULE_VERSION,
      ...extra,
      prevHash,
    };
    body.hash = sha256Hex(JSON.stringify(body));
    audit.push(body);
    if (audit.length > cfg.maxAuditEvents) audit.shift();
    return body;
  }

  function checkActor(actor, permission, caseId) {
    const ok =
      actor &&
      typeof actor === 'object' &&
      typeof actor.id === 'string' &&
      ID_RE.test(actor.id) &&
      Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS, actor.role) &&
      ROLE_PERMISSIONS[actor.role].includes(permission);
    if (!ok) {
      record('denied', caseId, actor && typeof actor === 'object' ? { id: ID_RE.test(String(actor.id)) ? actor.id : null, role: actor.role } : null, { permission });
      throw new DuplicateGrievanceError('forbidden', `not allowed to ${permission}`);
    }
  }

  function getCase(caseId) {
    const c = cases.get(caseId);
    if (!c) throw new DuplicateGrievanceError('not_found', 'case not found');
    return c;
  }

  function notify(c, code) {
    for (const id of [c.complaintId, c.matchedId]) outbox.push({ to: id, code, caseId: c.caseId, at: now() });
  }

  const view = (c) => JSON.parse(JSON.stringify(c));

  return {
    /** Add a suggested pair to the review queue. `candidate` comes from detectDuplicates. */
    propose(actor, detection, candidate) {
      checkActor(actor, 'propose', null);
      const incomingId = detection && detection.incomingId;
      if (!detection || detection.requiresHumanConfirmation !== true || !ID_RE.test(String(incomingId))) {
        throw new DuplicateGrievanceError('bad_detection', 'detection result with incomingId required');
      }
      if (!candidate || !ID_RE.test(String(candidate.complaintId)) || candidate.complaintId === incomingId) {
        throw new DuplicateGrievanceError('bad_candidate', 'candidate invalid');
      }
      if (!(candidate.score >= 0 && candidate.score <= 1) || !['suggest', 'review'].includes(candidate.band)) {
        throw new DuplicateGrievanceError('bad_candidate', 'candidate score or band invalid');
      }
      const [x, y] = [incomingId, candidate.complaintId].sort();
      const caseId = `dup-${x}--${y}`;
      if (cases.has(caseId)) return view(cases.get(caseId));
      const c = {
        caseId,
        complaintId: incomingId,
        matchedId: candidate.complaintId,
        score: candidate.score,
        band: candidate.band,
        components: { ...candidate.components },
        modelVersion: detection.modelVersion,
        ruleVersion: detection.ruleVersion,
        status: 'pending',
        createdAt: now(),
        decidedBy: null,
        decisionReason: null,
        appeal: null,
        history: [],
      };
      cases.set(caseId, c);
      record('proposed', caseId, actor, { score: c.score, band: c.band, detectionModel: c.modelVersion, detectionRules: c.ruleVersion });
      return view(c);
    },

    /** Pending cases, highest score first, then id. */
    queue() {
      return [...cases.values()]
        .filter((c) => c.status === 'pending')
        .sort((a, b) => b.score - a.score || (a.caseId < b.caseId ? -1 : 1))
        .map(view);
    },

    get(caseId) {
      return view(getCase(caseId));
    },

    confirm(actor, caseId, reason) {
      checkActor(actor, 'confirm', caseId);
      const c = getCase(caseId);
      if (c.status !== 'pending') throw new DuplicateGrievanceError('bad_state', `cannot confirm a ${c.status} case`);
      const why = cleanReason(reason);
      c.status = 'confirmed';
      c.decidedBy = actor.id;
      c.decisionReason = why;
      c.history.push({ at: now(), action: 'confirmed', by: actor.id });
      record('confirmed', caseId, actor);
      notify(c, 'linked');
      return view(c);
    },

    reject(actor, caseId, reason) {
      checkActor(actor, 'reject', caseId);
      const c = getCase(caseId);
      if (c.status !== 'pending') throw new DuplicateGrievanceError('bad_state', `cannot reject a ${c.status} case`);
      const why = cleanReason(reason);
      c.status = 'rejected';
      c.decidedBy = actor.id;
      c.decisionReason = why;
      c.history.push({ at: now(), action: 'rejected', by: actor.id });
      record('rejected', caseId, actor);
      return view(c);
    },

    /** False-merge undo. Both complaints stay as they were, so nothing needs restoring. */
    undo(actor, caseId, reason) {
      checkActor(actor, 'undo', caseId);
      const c = getCase(caseId);
      if (c.status !== 'confirmed') throw new DuplicateGrievanceError('bad_state', `cannot undo a ${c.status} case`);
      cleanReason(reason);
      c.status = 'undone';
      c.history.push({ at: now(), action: 'undone', by: actor.id, reason: reason.trim() });
      record('undone', caseId, actor);
      notify(c, 'unlinked');
      return view(c);
    },

    /** A complainant on either side of a confirmed link can appeal it. */
    appeal(actor, caseId, reason) {
      checkActor(actor, 'appeal', caseId);
      const c = getCase(caseId);
      if (![c.complaintId, c.matchedId].includes(actor.complaintId)) {
        record('denied', caseId, actor, { permission: 'appeal_not_party' });
        throw new DuplicateGrievanceError('forbidden', 'only a party to the link can appeal it');
      }
      if (c.status !== 'confirmed') throw new DuplicateGrievanceError('bad_state', `cannot appeal a ${c.status} case`);
      if (c.appeal && c.appeal.status === 'open') throw new DuplicateGrievanceError('bad_state', 'appeal already open');
      c.appeal = { status: 'open', by: actor.complaintId, reason: cleanReason(reason), at: now(), resolvedBy: null };
      c.history.push({ at: now(), action: 'appeal_opened', by: actor.complaintId });
      record('appeal_opened', caseId, { id: actor.id, role: actor.role });
      return view(c);
    },

    /** Resolution needs a reviewer other than the one who confirmed the link. */
    resolveAppeal(actor, caseId, outcome, reason) {
      checkActor(actor, 'resolve_appeal', caseId);
      const c = getCase(caseId);
      if (!c.appeal || c.appeal.status !== 'open') throw new DuplicateGrievanceError('bad_state', 'no open appeal');
      if (actor.id === c.decidedBy) {
        record('denied', caseId, actor, { permission: 'resolve_appeal_same_reviewer' });
        throw new DuplicateGrievanceError('forbidden', 'a different reviewer must resolve the appeal');
      }
      if (!['upheld', 'reversed'].includes(outcome)) throw new DuplicateGrievanceError('bad_outcome', 'outcome must be upheld or reversed');
      const r = cleanReason(reason);
      c.appeal.status = outcome;
      c.appeal.resolvedBy = actor.id;
      c.appeal.resolution = r;
      if (outcome === 'reversed') {
        c.status = 'undone';
        notify(c, 'unlinked');
      }
      c.history.push({ at: now(), action: `appeal_${outcome}`, by: actor.id });
      record(`appeal_${outcome}`, caseId, actor);
      return view(c);
    },

    /** Every complaint id linked to `complaintId` through confirmed cases (including itself). */
    group(complaintId) {
      const seen = new Set([complaintId]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const c of cases.values()) {
          if (c.status !== 'confirmed') continue;
          const a = seen.has(c.complaintId);
          const b = seen.has(c.matchedId);
          if (a !== b) {
            seen.add(c.complaintId);
            seen.add(c.matchedId);
            grew = true;
          }
        }
      }
      return [...seen].sort();
    },

    /** Everyone who must receive an update about the issue, one entry per complainant. */
    recipients(complaintId) {
      return this.group(complaintId);
    },

    notifications() {
      return outbox.map((n) => ({ ...n }));
    },

    auditLog() {
      return audit.map((e) => ({ ...e }));
    },

    snapshot() {
      return { schemaVersion: SCHEMA_VERSION, cases: [...cases.values()].map(view) };
    },
  };
}

/** Check the hash chain of an exported audit log. Returns { ok, brokenAt }. */
export function verifyAuditLog(events) {
  let prev = null;
  for (let i = 0; i < events.length; i += 1) {
    const { hash, ...body } = events[i];
    if (sha256Hex(JSON.stringify(body)) !== hash) return { ok: false, brokenAt: i };
    if (prev !== null && body.prevHash !== prev) return { ok: false, brokenAt: i };
    prev = hash;
  }
  return { ok: true, brokenAt: null };
}

// ---------------------------------------------------------------------------
// Evaluation and threshold tuning
// ---------------------------------------------------------------------------

function confusion(rows, threshold) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  for (const r of rows) {
    const predicted = r.score >= threshold;
    if (predicted && r.label) tp += 1;
    else if (predicted && !r.label) fp += 1;
    else if (!predicted && r.label) fn += 1;
    else tn += 1;
  }
  const precision = tp + fp === 0 ? null : tp / (tp + fp);
  const recall = tp + fn === 0 ? null : tp / (tp + fn);
  return { tp, fp, fn, tn, precision, recall, n: rows.length };
}

/**
 * Score labelled pairs. Each item: { a, b, label (true = same issue), language? }.
 * Returns the scored rows. Pairs that fail validation are skipped and counted.
 */
export function scoreLabelledPairs(pairs, options = {}) {
  const rows = [];
  let skipped = 0;
  const cfg = resolveConfig(options);
  for (const p of pairs) {
    const a = validateComplaint(p.a, cfg);
    const b = validateComplaint(p.b, cfg);
    if (!a.ok || !b.ok || typeof p.label !== 'boolean') {
      skipped += 1;
      continue;
    }
    const r = scorePair(a.value, b.value, options);
    const lowQuality = Math.min(tokenize(a.value.text).length, tokenize(b.value.text).length) < cfg.lowQualityTokens;
    rows.push({ score: r.score, label: p.label, language: p.language || a.value.language || 'unknown', lowQuality });
  }
  return { rows, skipped };
}

/** Precision and recall overall, per language and for low-quality (very short) text. */
export function evaluatePairs(pairs, options = {}) {
  const cfg = resolveConfig(options);
  const threshold = options.threshold ?? cfg.suggestMin;
  const { rows, skipped } = scoreLabelledPairs(pairs, options);
  const byLanguage = {};
  for (const lang of [...new Set(rows.map((r) => r.language))].sort()) {
    byLanguage[lang] = confusion(rows.filter((r) => r.language === lang), threshold);
  }
  return {
    modelVersion: options.modelVersion || MODEL_VERSION,
    ruleVersion: RULE_VERSION,
    threshold,
    skipped,
    overall: confusion(rows, threshold),
    byLanguage,
    lowQuality: confusion(rows.filter((r) => r.lowQuality), threshold),
    normalQuality: confusion(rows.filter((r) => !r.lowQuality), threshold),
  };
}

/**
 * Threshold tuning. Sweeps thresholds 0..1 and returns the sweep table plus the lowest
 * threshold whose precision is at least `minPrecision` (that keeps recall as high as the
 * precision target allows). `chosen` is null when no threshold meets the target.
 */
export function tuneThreshold(pairs, { minPrecision = 0.95, step = 0.01, ...options } = {}) {
  if (!(minPrecision > 0 && minPrecision <= 1) || !(step > 0 && step <= 0.5)) {
    throw new DuplicateGrievanceError('bad_config', 'minPrecision in (0,1] and step in (0,0.5] required');
  }
  const { rows } = scoreLabelledPairs(pairs, options);
  const table = [];
  let chosen = null;
  const steps = Math.round(1 / step);
  for (let i = 0; i <= steps; i += 1) {
    const t = Math.round((i / steps) * 1e6) / 1e6;
    const c = confusion(rows, t);
    table.push({ threshold: t, precision: c.precision, recall: c.recall, tp: c.tp, fp: c.fp, fn: c.fn });
    if (chosen === null && c.precision !== null && c.precision >= minPrecision && c.tp > 0) chosen = table[table.length - 1];
  }
  return { modelVersion: options.modelVersion || MODEL_VERSION, ruleVersion: RULE_VERSION, minPrecision, chosen, table };
}

