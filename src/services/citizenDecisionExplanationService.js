/**
 * Civic AI decision explanation and citizen contestability (#2828).
 *
 * A pure, in-memory, dependency-free core. It keeps a citizen-facing record of which
 * rule or model suggested a service route, which input categories were used, the
 * confidence and the source version. The citizen can contest or correct the suggestion
 * and receives a human response inside a service-level deadline (SLA).
 *
 * Rules enforced here:
 *  - Every suggestion is ADVISORY. For consequential routes, and for low confidence, a
 *    human confirmation is required before the suggestion is treated as final.
 *  - Explanations are versioned. A correction or rollback appends a new version; old
 *    versions are never overwritten.
 *  - Inputs are stored as categories plus a short summary, never raw documents. Values
 *    that look like an email, phone number or long identifier are rejected.
 *  - Roles are separated: citizens see and contest only their own subject, reviewers
 *    work contests, supervisors take escalations, auditors export history. The person
 *    who recorded a decision cannot resolve a contest against it.
 *  - Every state change appends a hash-chained audit event (SHA-256). The export holds
 *    reason codes and lengths, never the citizen's free text.
 *  - Retention redacts free text after a window; deletion keeps a tombstone event.
 *
 * Nothing here talks to a network or a database. The clock is injectable so behaviour
 * is deterministic. Wiring to UI and storage is a separate step.
 */

export const SCHEMA_VERSION = 1;

export const ROLES = Object.freeze(['citizen', 'reviewer', 'supervisor', 'auditor', 'system']);
export const SOURCE_KINDS = Object.freeze(['rule', 'model']);
export const CONTEST_STATES = Object.freeze([
  'open',
  'acknowledged',
  'under_review',
  'escalated',
  'resolved_upheld',
  'resolved_corrected',
  'withdrawn',
]);
export const REASON_CODES = Object.freeze([
  'wrong_route',
  'wrong_input',
  'outdated_rule',
  'unclear_explanation',
  'accessibility_need',
  'other',
]);

const HOUR_MS = 3600 * 1000;

/** Defaults are placeholders for an operator to set, not published commitments. */
export const DEFAULT_CONFIG = Object.freeze({
  /** source id -> list of versions this build can explain. Empty means "accept any well-formed". */
  supportedVersions: {},
  /** route ids that always need a human to confirm. */
  consequentialRoutes: [],
  lowConfidence: 0.5,
  highConfidence: 0.8,
  ackHours: 24,
  slaHours: { standard: 120, urgent: 48 },
  escalationGraceHours: 24,
  retentionDays: 90,
  maxInputs: 20,
  maxStatementLength: 1000,
});

const ID_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const SUBJECT_RE = /^[A-Za-z0-9_-]{6,64}$/;
const PII_PATTERNS = [
  /[^\s@]+@[^\s@]+\.[^\s@]+/, // email
  /(?:\+?\d[\s().-]*){10,}/, // phone-like or long number run
  /\b\d{4}\s?\d{4}\s?\d{4}\b/, // 12 digit national id shape
];
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

const fail = (error, detail) => ({ ok: false, error, ...(detail ? { detail } : {}) });

/* ------------------------------------------------------------------ sha256 */

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Bytes(str) {
  const out = [];
  for (const ch of String(str)) {
    let c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

/** SHA-256 of a string, lower-case hex. Sync and dependency free. */
export function sha256Hex(text) {
  const bytes = utf8Bytes(text);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  for (const v of [hi, lo]) bytes.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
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
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  return [...h].map((x) => x.toString(16).padStart(8, '0')).join('');
}

/** Stable JSON: object keys sorted, so equal data hashes equal. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
    .join(',')}}`;
}

/* -------------------------------------------------------------- validation */

/** Remove control characters and angle brackets, trim, clip. */
export function sanitizeText(text, max) {
  return String(text ?? '')
    .replace(CONTROL_RE, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function looksLikePii(text) {
  return PII_PATTERNS.some((re) => re.test(String(text)));
}

export function confidenceBand(confidence, config = DEFAULT_CONFIG) {
  if (confidence < config.lowConfidence) return 'low';
  if (confidence < config.highConfidence) return 'medium';
  return 'high';
}

/**
 * Validate a decision input. Returns { ok, value } with a normalised copy, or
 * { ok: false, error }.
 */
export function validateDecisionInput(input, config = DEFAULT_CONFIG) {
  if (!input || typeof input !== 'object') return fail('invalid_input');
  const { subjectRef, route, source, confidence, inputs } = input;
  if (typeof subjectRef !== 'string' || !SUBJECT_RE.test(subjectRef)) return fail('invalid_subject_ref');
  if (!route || typeof route.id !== 'string' || !ID_RE.test(route.id)) return fail('invalid_route');
  const routeLabel = sanitizeText(route.label ?? route.id, 80);
  if (!routeLabel || looksLikePii(routeLabel)) return fail('invalid_route');
  if (!source || !SOURCE_KINDS.includes(source.kind) || typeof source.id !== 'string' || !ID_RE.test(source.id)) {
    return fail('invalid_source');
  }
  if (typeof source.version !== 'string' || !VERSION_RE.test(source.version)) return fail('invalid_source_version');
  if (typeof confidence !== 'number' || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    return fail('invalid_confidence');
  }
  if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > config.maxInputs) {
    return fail('invalid_inputs');
  }
  const seen = new Set();
  const cleanInputs = [];
  for (const item of inputs) {
    if (!item || typeof item.key !== 'string' || !KEY_RE.test(item.key) || seen.has(item.key)) {
      return fail('invalid_inputs');
    }
    seen.add(item.key);
    const summary = sanitizeText(item.summary ?? '', 80);
    if (looksLikePii(summary)) return fail('pii_detected', item.key);
    const weight = item.weight === undefined ? null : item.weight;
    if (weight !== null && (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 1)) {
      return fail('invalid_inputs');
    }
    cleanInputs.push({ key: item.key, summary, weight });
  }
  cleanInputs.sort((a, b) => a.key.localeCompare(b.key));
  return {
    ok: true,
    value: {
      subjectRef,
      route: { id: route.id, label: routeLabel },
      source: { kind: source.kind, id: source.id, version: source.version },
      confidence: Math.round(confidence * 1000) / 1000,
      inputs: cleanInputs,
    },
  };
}

/* ---------------------------------------------------------- audit chain */

const GENESIS = '0'.repeat(64);

export function hashAuditEvent(event, prevHash) {
  const body = { ...event };
  delete body.hash;
  return sha256Hex(`${prevHash}|${canonicalJson(body)}`);
}

/** Verify a list of audit events. Returns { ok, brokenAt }. */
export function verifyAuditChain(events) {
  let prev = GENESIS;
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (e.prevHash !== prev || e.hash !== hashAuditEvent(e, prev) || e.seq !== i + 1) {
      return { ok: false, brokenAt: i + 1 };
    }
    prev = e.hash;
  }
  return { ok: true, brokenAt: null };
}

/* ----------------------------------------------------------- permissions */

const PERMISSIONS = {
  citizen: ['view_own', 'contest_own', 'withdraw_own'],
  reviewer: ['view_any', 'record', 'acknowledge', 'review', 'resolve', 'confirm', 'rollback'],
  supervisor: ['view_any', 'resolve', 'resolve_escalated', 'confirm', 'rollback'],
  auditor: ['view_any', 'export_audit'],
  system: ['record', 'sweep'],
};

export function can(actor, permission) {
  return Boolean(
    actor &&
      typeof actor.role === 'string' &&
      Object.hasOwn(PERMISSIONS, actor.role) &&
      PERMISSIONS[actor.role].includes(permission),
  );
}

/* -------------------------------------------------------- citizen text */

/**
 * Plain-language explanation for the citizen. Short sentences, no jargon, no
 * colour-only cues, headings as plain text so a screen reader reads them in order.
 */
export function renderExplanation(record) {
  const v = record.versions[record.versions.length - 1];
  const lines = [];
  lines.push('What was suggested');
  lines.push(`We suggested the route "${v.route.label}". This is a suggestion, not a final decision.`);
  lines.push('Why');
  lines.push(
    v.source.kind === 'rule'
      ? `A fixed rule (${v.source.id}, version ${v.source.version}) matched the details you gave.`
      : `An automated model (${v.source.id}, version ${v.source.version}) estimated this route.`,
  );
  lines.push(`Details used: ${v.inputs.map((i) => i.key.replace(/_/g, ' ')).join(', ')}.`);
  lines.push('How sure it is');
  lines.push(`Confidence is ${v.confidenceBand} (${Math.round(v.confidence * 100)} out of 100).`);
  lines.push('What happens next');
  lines.push(
    record.requiresHumanConfirmation && record.humanConfirmation.status === 'pending'
      ? 'A staff member must confirm this before it is final.'
      : record.humanConfirmation.status === 'confirmed'
        ? 'A staff member has confirmed this suggestion.'
        : 'You can ask for a person to check it at any time.',
  );
  lines.push('If you disagree');
  lines.push('You can contest this suggestion or ask for a correction. A person will reply.');
  lines.push('Limits');
  lines.push('The suggestion can be wrong. It uses only the details listed above.');
  return lines;
}

/** Accessibility checks for generated citizen text. Returns a list of problems. */
export function checkAccessibleText(lines, { maxSentenceWords = 25 } = {}) {
  const problems = [];
  lines.forEach((line, index) => {
    if (/[^\x20-\x7e]/.test(line)) problems.push({ line: index, issue: 'non_ascii_or_symbol' });
    if (/[<>]/.test(line)) problems.push({ line: index, issue: 'markup' });
    for (const sentence of line.split(/[.!?]+/)) {
      const words = sentence.trim().split(/\s+/).filter(Boolean).length;
      if (words > maxSentenceWords) problems.push({ line: index, issue: 'long_sentence', words });
    }
  });
  return problems;
}

/* ------------------------------------------------------------------ store */

/**
 * Create an in-memory decision store.
 * options: { now: () => epoch ms, config }
 */
export function createDecisionStore(options = {}) {
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const now = options.now || (() => Date.now());
  const records = new Map();
  const contests = new Map();
  const audit = [];
  const metrics = { recorded: 0, contested: 0, resolved: 0, escalated: 0, denied: 0, overdue: 0 };
  let counter = 0;

  const nextId = (prefix) => {
    counter += 1;
    return `${prefix}_${sha256Hex(`${prefix}|${counter}|${now()}`).slice(0, 12)}`;
  };

  const emit = (type, actor, targetId, data = {}) => {
    const prevHash = audit.length ? audit[audit.length - 1].hash : GENESIS;
    const event = {
      seq: audit.length + 1,
      schema: SCHEMA_VERSION,
      at: now(),
      type,
      actorRole: actor?.role || 'unknown',
      actorRef: actor?.id ? sha256Hex(`actor|${actor.id}`).slice(0, 12) : null,
      targetId,
      data,
      prevHash,
    };
    event.hash = hashAuditEvent(event, prevHash);
    audit.push(event);
    if (typeof options.onEvent === 'function') {
      try {
        options.onEvent({ type, at: event.at, targetId, role: event.actorRole });
      } catch {
        /* observers must not break the store */
      }
    }
    return event;
  };

  const deny = (actor, action, targetId, error = 'forbidden') => {
    metrics.denied += 1;
    emit('access_denied', actor, targetId, { action, error });
    return fail(error);
  };

  const ownsRecord = (actor, record) => actor.role === 'citizen' && actor.subjectRef === record.subjectRef;

  const publicView = (record) => ({
    id: record.id,
    schema: record.schema,
    advisory: true,
    requiresHumanConfirmation: record.requiresHumanConfirmation,
    humanConfirmation: { ...record.humanConfirmation },
    currentVersion: record.versions.length,
    version: structuredCloneSafe(record.versions[record.versions.length - 1]),
    explanation: renderExplanation(record),
    contestIds: [...record.contestIds],
    deleted: record.deleted,
  });

  function structuredCloneSafe(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function buildVersion(base, number, extra = {}) {
    return {
      number,
      createdAt: now(),
      route: base.route,
      source: base.source,
      confidence: base.confidence,
      confidenceBand: confidenceBand(base.confidence, config),
      inputs: base.inputs,
      fallback: Boolean(extra.fallback),
      note: extra.note || null,
    };
  }

  /** Record a new suggestion. Unknown source versions fall back to manual routing. */
  function record(actor, input) {
    if (!can(actor, 'record')) return deny(actor, 'record', null);
    const checked = validateDecisionInput(input, config);
    if (!checked.ok) {
      emit('record_rejected', actor, null, { error: checked.error });
      return checked;
    }
    const v = checked.value;
    const supported = config.supportedVersions[v.source.id];
    let fallback = false;
    let base = v;
    if (supported && !supported.includes(v.source.version)) {
      // Safe fallback: do not present an unexplainable suggestion as a normal one.
      fallback = true;
      base = { ...v, route: { id: 'manual_review', label: 'Manual review by staff' }, confidence: 0 };
    }
    const consequential = config.consequentialRoutes.includes(v.route.id);
    const band = confidenceBand(base.confidence, config);
    const id = nextId('dec');
    const rec = {
      id,
      schema: SCHEMA_VERSION,
      subjectRef: v.subjectRef,
      createdBy: { id: actor.id, role: actor.role },
      createdAt: now(),
      requiresHumanConfirmation: consequential || band === 'low' || fallback,
      humanConfirmation: { status: 'pending', by: null, at: null },
      versions: [buildVersion(base, 1, { fallback, note: fallback ? 'unsupported_source_version' : null })],
      contestIds: [],
      deleted: false,
    };
    records.set(id, rec);
    metrics.recorded += 1;
    emit('decision_recorded', actor, id, {
      source: `${v.source.kind}:${v.source.id}@${v.source.version}`,
      band,
      fallback,
    });
    return { ok: true, id, record: publicView(rec) };
  }

  function get(actor, id) {
    const rec = records.get(id);
    if (!rec) return fail('not_found');
    if (!(ownsRecord(actor || {}, rec) && can(actor, 'view_own')) && !can(actor, 'view_any')) {
      return deny(actor, 'view', id);
    }
    if (rec.deleted) return fail('deleted');
    emit('decision_viewed', actor, id);
    return { ok: true, record: publicView(rec) };
  }

  function confirm(actor, id) {
    if (!can(actor, 'confirm')) return deny(actor, 'confirm', id);
    const rec = records.get(id);
    if (!rec || rec.deleted) return fail('not_found');
    if (rec.createdBy.id === actor.id) return deny(actor, 'confirm', id, 'separation_of_duties');
    rec.humanConfirmation = { status: 'confirmed', by: sha256Hex(`actor|${actor.id}`).slice(0, 12), at: now() };
    emit('decision_confirmed', actor, id);
    return { ok: true, record: publicView(rec) };
  }

  function slaFor(priority, from) {
    const hours = config.slaHours[priority] ?? config.slaHours.standard;
    return {
      ackDueAt: from + config.ackHours * HOUR_MS,
      respondDueAt: from + hours * HOUR_MS,
    };
  }

  function contest(actor, id, { reasonCode, statement = '', priority = 'standard', requestedRoute } = {}) {
    const rec = records.get(id);
    if (!rec || rec.deleted) return fail('not_found');
    if (!can(actor, 'contest_own') || !ownsRecord(actor, rec)) return deny(actor, 'contest', id);
    if (!REASON_CODES.includes(reasonCode)) return fail('invalid_reason');
    if (!['standard', 'urgent'].includes(priority)) return fail('invalid_priority');
    if (typeof statement !== 'string' || statement.length > config.maxStatementLength) return fail('statement_too_long');
    let routeRequest = null;
    if (requestedRoute !== undefined) {
      if (typeof requestedRoute !== 'string' || !ID_RE.test(requestedRoute)) return fail('invalid_route');
      routeRequest = requestedRoute;
    }
    const open = rec.contestIds.map((cid) => contests.get(cid)).find((c) => !isTerminal(c.state));
    if (open) return fail('contest_already_open', open.id);
    const at = now();
    const c = {
      id: nextId('con'),
      decisionId: id,
      subjectRef: rec.subjectRef,
      reasonCode,
      statement: sanitizeText(statement, config.maxStatementLength),
      statementRedacted: false,
      priority,
      requestedRoute: routeRequest,
      state: 'open',
      createdAt: at,
      ...slaFor(priority, at),
      history: [{ at, state: 'open', byRole: 'citizen' }],
      assignee: null,
      resolution: null,
      overdueFlagged: false,
    };
    contests.set(c.id, c);
    rec.contestIds.push(c.id);
    metrics.contested += 1;
    emit('contest_opened', actor, c.id, {
      decisionId: id,
      reasonCode,
      priority,
      statementLength: c.statement.length,
    });
    return { ok: true, contest: contestView(c) };
  }

  function isTerminal(state) {
    return state === 'resolved_upheld' || state === 'resolved_corrected' || state === 'withdrawn';
  }

  function contestView(c) {
    return {
      id: c.id,
      decisionId: c.decisionId,
      state: c.state,
      reasonCode: c.reasonCode,
      priority: c.priority,
      statement: c.statementRedacted ? null : c.statement,
      statementRedacted: c.statementRedacted,
      ackDueAt: c.ackDueAt,
      respondDueAt: c.respondDueAt,
      resolution: c.resolution ? { ...c.resolution } : null,
      history: c.history.map((h) => ({ ...h })),
    };
  }

  function getContest(actor, contestId) {
    const c = contests.get(contestId);
    if (!c) return fail('not_found');
    const mine = actor?.role === 'citizen' && actor.subjectRef === c.subjectRef;
    if (!mine && !can(actor, 'view_any')) return deny(actor, 'view_contest', contestId);
    return { ok: true, contest: contestView(c) };
  }

  const TRANSITIONS = {
    acknowledge: { from: ['open'], to: 'acknowledged', perm: 'acknowledge' },
    start_review: { from: ['acknowledged'], to: 'under_review', perm: 'review' },
    escalate: { from: ['acknowledged', 'under_review'], to: 'escalated', perm: 'review' },
    uphold: { from: ['under_review', 'escalated'], to: 'resolved_upheld', perm: 'resolve' },
    correct: { from: ['under_review', 'escalated'], to: 'resolved_corrected', perm: 'resolve' },
    withdraw: {
      from: ['open', 'acknowledged', 'under_review', 'escalated'],
      to: 'withdrawn',
      perm: 'withdraw_own',
    },
  };

  /**
   * Move a contest. action: acknowledge | start_review | escalate | uphold | correct | withdraw.
   * payload for uphold/correct: { reason } and for correct also { route: { id, label }, confidence }.
   */
  function transition(actor, contestId, action, payload = {}) {
    const c = contests.get(contestId);
    if (!c) return fail('not_found');
    const t = typeof action === 'string' && Object.hasOwn(TRANSITIONS, action) ? TRANSITIONS[action] : null;
    if (!t) return fail('invalid_action');
    if (!can(actor, t.perm)) return deny(actor, action, contestId);
    if (action === 'withdraw' && !(actor.role === 'citizen' && actor.subjectRef === c.subjectRef)) {
      return deny(actor, action, contestId);
    }
    if (!t.from.includes(c.state)) return fail('invalid_transition', `${c.state}->${action}`);
    const rec = records.get(c.decisionId);
    if (action === 'uphold' || action === 'correct') {
      if (c.state === 'escalated' && !can(actor, 'resolve_escalated')) return deny(actor, action, contestId);
      if (rec.createdBy.id === actor.id) return deny(actor, action, contestId, 'separation_of_duties');
      const reason = sanitizeText(payload.reason ?? '', 500);
      if (!reason) return fail('reason_required');
      c.resolution = { outcome: action === 'uphold' ? 'upheld' : 'corrected', reason, at: now() };
      if (action === 'correct') {
        const checked = validateDecisionInput(
          {
            subjectRef: rec.subjectRef,
            route: payload.route,
            source: { kind: 'rule', id: 'human_review', version: '1.0.0' },
            confidence: payload.confidence ?? 1,
            inputs: payload.inputs || rec.versions[rec.versions.length - 1].inputs,
          },
          config,
        );
        if (!checked.ok) {
          c.resolution = null;
          return checked;
        }
        const number = rec.versions.length + 1;
        rec.versions.push(buildVersion(checked.value, number, { note: `corrected_via_${c.id}` }));
        rec.humanConfirmation = { status: 'confirmed', by: sha256Hex(`actor|${actor.id}`).slice(0, 12), at: now() };
        c.resolution.newVersion = number;
      }
      metrics.resolved += 1;
    }
    if (action === 'acknowledge' || action === 'start_review') c.assignee = sha256Hex(`actor|${actor.id}`).slice(0, 12);
    if (action === 'escalate') metrics.escalated += 1;
    c.state = t.to;
    c.history.push({ at: now(), state: t.to, byRole: actor.role });
    emit(`contest_${t.to}`, actor, contestId, { action, decisionId: c.decisionId });
    return { ok: true, contest: contestView(c), record: action === 'correct' ? publicView(rec) : undefined };
  }

  /**
   * Roll an explanation back to an earlier version. It appends a NEW version that copies
   * the old one, so history stays complete.
   */
  function rollback(actor, id, toVersion, reason) {
    if (!can(actor, 'rollback')) return deny(actor, 'rollback', id);
    const rec = records.get(id);
    if (!rec || rec.deleted) return fail('not_found');
    const target = rec.versions.find((v) => v.number === toVersion);
    if (!target) return fail('unknown_version');
    const clean = sanitizeText(reason ?? '', 200);
    if (!clean) return fail('reason_required');
    const number = rec.versions.length + 1;
    rec.versions.push({ ...JSON.parse(JSON.stringify(target)), number, createdAt: now(), note: `rollback_to_${toVersion}` });
    emit('decision_rolled_back', actor, id, { toVersion, newVersion: number });
    return { ok: true, record: publicView(rec) };
  }

  /**
   * Time-driven pass: flags contests past their respond deadline and escalates them
   * after the grace period. Returns the ids touched.
   */
  function sweep(actor = { id: 'scheduler', role: 'system' }) {
    if (!can(actor, 'sweep')) return deny(actor, 'sweep', null);
    const at = now();
    const flagged = [];
    const escalated = [];
    for (const c of contests.values()) {
      if (isTerminal(c.state)) continue;
      if (at > c.respondDueAt && !c.overdueFlagged) {
        c.overdueFlagged = true;
        metrics.overdue += 1;
        flagged.push(c.id);
        emit('contest_overdue', actor, c.id, { dueAt: c.respondDueAt });
      }
      if (at > c.respondDueAt + config.escalationGraceHours * HOUR_MS && c.state !== 'escalated') {
        c.state = 'escalated';
        c.history.push({ at, state: 'escalated', byRole: 'system' });
        metrics.escalated += 1;
        escalated.push(c.id);
        emit('contest_escalated', actor, c.id, { automatic: true });
      }
    }
    return { ok: true, flagged, escalated };
  }

  /** Export the audit history for one decision, safe to share with an auditor. */
  function exportAudit(actor, id) {
    if (!can(actor, 'export_audit')) return deny(actor, 'export_audit', id);
    const rec = records.get(id);
    if (!rec) return fail('not_found');
    const ids = new Set([id, ...rec.contestIds]);
    const events = audit.filter((e) => ids.has(e.targetId));
    emit('audit_exported', actor, id, { events: events.length });
    return {
      ok: true,
      schema: SCHEMA_VERSION,
      decisionId: id,
      chainOk: verifyAuditChain(audit).ok,
      events: events.map((e) => JSON.parse(JSON.stringify(e))),
      versions: rec.versions.map((v) => ({
        number: v.number,
        routeId: v.route.id,
        source: `${v.source.kind}:${v.source.id}@${v.source.version}`,
        confidenceBand: v.confidenceBand,
        fallback: v.fallback,
        note: v.note,
      })),
    };
  }

  /** Redact free text from contests older than the retention window. */
  function applyRetention(actor = { id: 'scheduler', role: 'system' }) {
    if (!can(actor, 'sweep')) return deny(actor, 'retention', null);
    const cutoff = now() - config.retentionDays * 24 * HOUR_MS;
    let redacted = 0;
    for (const c of contests.values()) {
      if (isTerminal(c.state) && c.createdAt < cutoff && !c.statementRedacted) {
        c.statement = '';
        c.statementRedacted = true;
        if (c.resolution) c.resolution.reason = '[redacted]';
        redacted += 1;
        emit('retention_redacted', actor, c.id);
      }
    }
    return { ok: true, redacted };
  }

  /** Citizen or supervisor deletion. Content is removed, a tombstone event remains. */
  function deleteDecision(actor, id) {
    const rec = records.get(id);
    if (!rec) return fail('not_found');
    if (!((can(actor, 'contest_own') && ownsRecord(actor, rec)) || can(actor, 'resolve_escalated'))) {
      return deny(actor, 'delete', id);
    }
    for (const cid of rec.contestIds) {
      const c = contests.get(cid);
      c.statement = '';
      c.statementRedacted = true;
      if (!isTerminal(c.state)) c.state = 'withdrawn';
    }
    rec.versions = rec.versions.map((v) => ({
      number: v.number,
      createdAt: v.createdAt,
      route: { id: 'deleted', label: 'deleted' },
      source: v.source,
      confidence: 0,
      confidenceBand: 'low',
      inputs: [],
      fallback: v.fallback,
      note: 'deleted',
    }));
    rec.subjectRef = sha256Hex(`deleted|${rec.id}`).slice(0, 16);
    rec.deleted = true;
    emit('decision_deleted', actor, id);
    return { ok: true };
  }

  return {
    config,
    record,
    get,
    confirm,
    contest,
    getContest,
    transition,
    rollback,
    sweep,
    exportAudit,
    applyRetention,
    deleteDecision,
    auditLog: () => audit.map((e) => JSON.parse(JSON.stringify(e))),
    verifyAudit: () => verifyAuditChain(audit),
    metrics: () => ({ ...metrics, openContests: [...contests.values()].filter((c) => !isTerminal(c.state)).length }),
  };
}
