/**
 * Synthetic account-abuse (automation) risk engine without facial recognition (#2765).
 *
 * A pure, dependency-free core with an injectable clock. It looks only at behaviour
 * counts and timing of an opaque account reference: no face, no biometric, no name,
 * phone, email or raw network address is accepted. It turns those counts into explainable
 * risk signals and a recommended, advisory next step:
 *
 *   low      -> allow
 *   elevated -> step_up       (an accessible extra check, with a non-digital alternative)
 *   high     -> step_up + a human review case
 *
 * The engine never denies a service and never applies a penalty on its own. The strongest
 * automatic effect is a short delay (rate limit) with a retry time, plus the step-up and
 * the review case. Every result carries the alternatives (counter-assisted completion,
 * helpline, step-up) and an appeal route.
 *
 * What it covers:
 *  - sliding-window rate limits per event kind (delay only, with retry-after);
 *  - six explainable signals, each with a weight, the observed value and a threshold;
 *  - counter-assisted events and registered shared devices are excluded from the signals
 *    that would unfairly flag kiosks or assistive technology;
 *  - versioned rule sets: one person proposes, a different approver activates;
 *  - a review queue, claim and resolve, a correction (false positive) path with a
 *    time-limited suppression, and a one-time appeal decided by a different person;
 *  - time-limited operator overrides with a reason, always audited;
 *  - degraded mode that fails open to a manual fallback and never blocks anyone;
 *  - idempotent event ingestion, retention sweeps, erase by account reference;
 *  - a hash-chained audit that holds only a short hash of the account, never the reference;
 *  - evaluateRules(): measured precision, recall and false-positive rate over labelled
 *    samples (the caller supplies the samples; tests use clearly synthetic ones).
 *
 * No storage, network or UI. Weights and thresholds are operator settings with stated
 * defaults, to be tuned and signed off by the owning department; they are not real
 * statistics. Wiring to an API, a queue and notification delivery is left to later work.
 */

import { sha256Hex, hashAuditEvent, verifyAuditChain } from './serviceReferralGraphService.js';

export { verifyAuditChain };

export const SCHEMA_VERSION = 1;

export const EVENT_KINDS = Object.freeze([
  'signup', 'login_attempt', 'login_failure', 'otp_request', 'password_reset', 'form_submit', 'report_submit',
]);
export const BANDS = Object.freeze(['low', 'elevated', 'high']);
export const ACTIONS = Object.freeze(['allow', 'step_up', 'step_up_and_review', 'manual_fallback']);
export const OUTCOMES = Object.freeze(['confirmed_automation', 'false_positive', 'inconclusive']);
export const ALTERNATIVES = Object.freeze(['counter_assisted', 'helpline', 'step_up_check']);
export const SIGNAL_CODES = Object.freeze([
  'burst_rate', 'repeated_failures', 'uniform_intervals', 'superhuman_speed', 'device_fanout', 'duplicate_payload',
]);

export const DEFAULT_RULES = Object.freeze({
  windowMs: 10 * 60 * 1000,
  rateLimits: Object.freeze({
    signup: 3, login_attempt: 10, login_failure: 8, otp_request: 5, password_reset: 4, form_submit: 20, report_submit: 12,
  }),
  retryAfterMs: 60 * 1000,
  weights: Object.freeze({
    burst_rate: 30, burst_rate_severe: 45, repeated_failures: 20, uniform_intervals: 25,
    superhuman_speed: 15, device_fanout: 20, duplicate_payload: 15,
  }),
  failureThreshold: 5,
  uniformMinEvents: 6,
  uniformMaxVariation: 0.05,
  uniformMaxMeanMs: 5000,
  minHumanFormMs: 1500,
  superhumanMinCount: 3,
  fanoutAccounts: 5,
  duplicatePayloadCount: 5,
  elevatedAt: 30,
  highAt: 60,
});

export const DEFAULT_CONFIG = Object.freeze({
  eventRetentionDays: 30,
  caseRetentionDays: 180,
  maxOverrideDays: 30,
  suppressionDays: 14,
  maxEvents: 50000,
  maxEventsPerAccount: 500,
  appealResponseDays: 15,
});

const DAY_MS = 86400000;
const ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const ACCOUNT_RE = /^acct_[a-z0-9]{16,64}$/;
const BUCKET_RE = /^(dev|net)_[a-z0-9]{8,64}$/;
const DIGEST_RE = /^[a-f0-9]{16,64}$/;
const OWN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const fail = (error, detail) => ({ ok: false, error, ...(detail !== undefined ? { detail } : {}) });
const iso = (ms) => new Date(ms).toISOString();
const shortHash = (ref) => sha256Hex(`acct|${ref}`).slice(0, 12);

const PERMISSIONS = {
  reviewer: ['review'],
  rules_author: ['propose_rules'],
  approver: ['activate_rules', 'override', 'decide_appeal'],
  operator: ['degrade', 'sweep'],
  privacy_officer: ['erase'],
  auditor: ['export_audit'],
};

export function can(actor, permission) {
  return Boolean(actor && typeof actor.id === 'string' && ID_RE.test(actor.id) && (PERMISSIONS[actor.role] || []).includes(permission));
}

const clean = (v, max = 200) =>
  typeof v === 'string' ? v.replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Short, plain, localisable explanations. Codes are stable; the text never reveals thresholds. */
export const MESSAGES = Object.freeze({
  burst_rate: 'Many requests arrived in a short time.',
  repeated_failures: 'There were several failed sign-in attempts.',
  uniform_intervals: 'Requests arrived at very regular intervals.',
  superhuman_speed: 'Forms were completed faster than is usual.',
  device_fanout: 'Many accounts were used from one device.',
  duplicate_payload: 'The same content was submitted many times.',
  step_up: 'We need one extra check. You can also finish at a service counter or call the helpline. Your service is not cancelled.',
  review: 'A staff member will look at this. You can ask for a correction or appeal.',
  delay: 'Please wait a little and try again.',
  manual_fallback: 'Checks are paused. You can continue, or finish at a service counter.',
  low: 'No extra check is needed.',
});

/** Validate rules. Pure. Returns { ok, errors[], value }. */
export function validateRules(input) {
  const errors = [];
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  for (const k of Object.keys(src)) if (OWN_KEYS.has(k)) return { ok: false, errors: ['forbidden_key'], value: null };
  const base = { ...DEFAULT_RULES, ...src };
  const int = (name, min, max) => {
    if (!Number.isInteger(base[name]) || base[name] < min || base[name] > max) errors.push(`${name}_out_of_range`);
  };
  int('windowMs', 10000, 3600000);
  int('retryAfterMs', 1000, 3600000);
  int('failureThreshold', 2, 100);
  int('uniformMinEvents', 4, 100);
  int('uniformMaxMeanMs', 100, 60000);
  int('minHumanFormMs', 200, 10000);
  int('superhumanMinCount', 2, 50);
  int('fanoutAccounts', 2, 200);
  int('duplicatePayloadCount', 2, 200);
  int('elevatedAt', 1, 99);
  int('highAt', 2, 100);
  if (base.highAt <= base.elevatedAt) errors.push('bands_not_ordered');
  if (typeof base.uniformMaxVariation !== 'number' || !(base.uniformMaxVariation > 0 && base.uniformMaxVariation <= 0.5)) {
    errors.push('uniformMaxVariation_out_of_range');
  }
  const limits = { ...DEFAULT_RULES.rateLimits, ...(src.rateLimits || {}) };
  for (const kind of EVENT_KINDS) {
    if (!Number.isInteger(limits[kind]) || limits[kind] < 1 || limits[kind] > 1000) errors.push(`rateLimit_${kind}_out_of_range`);
  }
  const weights = { ...DEFAULT_RULES.weights, ...(src.weights || {}) };
  for (const [k, w] of Object.entries(weights)) {
    if (!Number.isInteger(w) || w < 0 || w > 50) errors.push(`weight_${k}_out_of_range`);
  }
  for (const k of [...SIGNAL_CODES, 'burst_rate_severe']) if (!(k in weights)) errors.push(`weight_${k}_missing`);
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors: [], value: { ...base, rateLimits: limits, weights } };
}

const freezeDeep = (o) => {
  Object.values(o).forEach((v) => { if (v && typeof v === 'object') freezeDeep(v); });
  return Object.freeze(o);
};

export function createAccountAutomationRiskEngine(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
  const sharedDevices = new Set(Array.isArray(options.sharedDeviceBuckets) ? options.sharedDeviceBuckets.filter((b) => BUCKET_RE.test(b)) : []);

  const rulesets = new Map([[1, { version: 1, rules: freezeDeep(validateRules({}).value), status: 'active', proposedBy: 'system', activatedBy: 'system' }]]);
  let activeVersion = 1;
  const events = []; // { eventId, accountRef, kind, at, deviceBucket, netBucket, payloadDigest, durationMs, assisted }
  const eventIds = new Set();
  const cases = new Map();
  const overrides = new Map(); // accountRef -> { until, reason, by }
  const suppressions = new Map(); // accountRef -> until
  const outbox = [];
  const audit = [];
  let degraded = false;
  let caseSeq = 0;

  const rules = () => rulesets.get(activeVersion).rules;

  function log(type, actor, data) {
    const prevHash = audit.length ? audit[audit.length - 1].hash : '0'.repeat(64);
    const event = { seq: audit.length + 1, at: iso(now()), type, actor: actor ? clean(actor.id, 64) : null, role: actor?.role || null, data, prevHash };
    event.hash = hashAuditEvent(event, prevHash);
    audit.push(event);
  }

  const guard = (actor, permission) => (can(actor, permission) ? null : fail('forbidden', permission));

  function notify(kind, accountRef, extra = {}) {
    outbox.push({ seq: outbox.length + 1, at: iso(now()), kind, account: shortHash(accountRef), ...extra });
  }

  /* ------------------------------------------------------------------ rules */
  function proposeRules(actor, input) {
    const denied = guard(actor, 'propose_rules');
    if (denied) return denied;
    const v = validateRules(input);
    if (!v.ok) return fail('invalid_rules', v.errors);
    const version = Math.max(...rulesets.keys()) + 1;
    rulesets.set(version, { version, rules: freezeDeep(v.value), status: 'proposed', proposedBy: actor.id, activatedBy: null });
    log('rules_proposed', actor, { version });
    return { ok: true, version };
  }

  function activateRules(actor, version) {
    const denied = guard(actor, 'activate_rules');
    if (denied) return denied;
    const rs = rulesets.get(version);
    if (!rs || rs.status !== 'proposed') return fail('rules_not_proposed');
    if (rs.proposedBy === actor.id) return fail('same_person');
    rulesets.get(activeVersion).status = 'superseded';
    rs.status = 'active';
    rs.activatedBy = actor.id;
    const previous = activeVersion;
    activeVersion = version;
    log('rules_activated', actor, { version, previous });
    return { ok: true, version, previous };
  }

  /* ----------------------------------------------------------------- ingest */
  function validateEvent(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('invalid_event');
    for (const k of Object.keys(input)) if (OWN_KEYS.has(k)) return fail('forbidden_key');
    if (typeof input.eventId !== 'string' || !ID_RE.test(input.eventId)) return fail('invalid_event_id');
    if (typeof input.accountRef !== 'string' || !ACCOUNT_RE.test(input.accountRef)) return fail('invalid_account_ref');
    if (!EVENT_KINDS.includes(input.kind)) return fail('invalid_kind');
    for (const f of ['deviceBucket', 'netBucket']) {
      if (input[f] !== undefined && (typeof input[f] !== 'string' || !BUCKET_RE.test(input[f]))) return fail(`invalid_${f}`);
    }
    if (input.payloadDigest !== undefined && (typeof input.payloadDigest !== 'string' || !DIGEST_RE.test(input.payloadDigest))) {
      return fail('invalid_payload_digest');
    }
    if (input.durationMs !== undefined && (!Number.isInteger(input.durationMs) || input.durationMs < 0 || input.durationMs > 86400000)) {
      return fail('invalid_duration');
    }
    if (input.at !== undefined && (!Number.isInteger(input.at) || input.at < 0)) return fail('invalid_time');
    const t = now();
    const at = input.at === undefined ? t : input.at;
    if (at > t + 60000) return fail('event_in_future');
    return {
      ok: true,
      value: {
        eventId: input.eventId, accountRef: input.accountRef, kind: input.kind, at,
        deviceBucket: input.deviceBucket || null, netBucket: input.netBucket || null,
        payloadDigest: input.payloadDigest || null, durationMs: input.durationMs ?? null, assisted: input.assisted === true,
      },
    };
  }

  /* ------------------------------------------------------------ assessment */
  function computeSignals(accountRef, at, r) {
    const from = at - r.windowMs;
    const mine = events.filter((e) => e.accountRef === accountRef && e.at > from && e.at <= at).sort((a, b) => a.at - b.at);
    const signals = [];
    const add = (code, weight, observed, threshold) => {
      if (weight > 0) signals.push({ code, weight, observed, threshold, message: MESSAGES[code] });
    };

    let worst = null;
    for (const kind of EVENT_KINDS) {
      const n = mine.filter((e) => e.kind === kind).length;
      const limit = r.rateLimits[kind];
      if (n > limit && (!worst || n / limit > worst.ratio)) worst = { kind, n, limit, ratio: n / limit };
    }
    if (worst) {
      const severe = worst.n > worst.limit * 2;
      add('burst_rate', severe ? r.weights.burst_rate_severe : r.weights.burst_rate, worst.n, worst.limit);
    }

    const failures = mine.filter((e) => e.kind === 'login_failure').length;
    if (failures >= r.failureThreshold) add('repeated_failures', r.weights.repeated_failures, failures, r.failureThreshold);

    if (mine.length >= r.uniformMinEvents) {
      const gaps = [];
      for (let i = 1; i < mine.length; i += 1) gaps.push(mine[i].at - mine[i - 1].at);
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const variance = gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length;
      const variation = mean > 0 ? Math.sqrt(variance) / mean : 0;
      if (mean > 0 && mean <= r.uniformMaxMeanMs && variation < r.uniformMaxVariation) {
        add('uniform_intervals', r.weights.uniform_intervals, Number(variation.toFixed(4)), r.uniformMaxVariation);
      }
    }

    // Counter-assisted events and registered shared devices never raise speed or fan-out signals.
    const fast = mine.filter((e) => !e.assisted && e.kind === 'form_submit' && e.durationMs !== null && e.durationMs < r.minHumanFormMs).length;
    if (fast >= r.superhumanMinCount) add('superhuman_speed', r.weights.superhuman_speed, fast, r.superhumanMinCount);

    const devices = new Set(mine.filter((e) => !e.assisted && e.deviceBucket && !sharedDevices.has(e.deviceBucket)).map((e) => e.deviceBucket));
    let fan = 0;
    for (const d of devices) {
      const accounts = new Set(events.filter((e) => e.deviceBucket === d && !e.assisted && e.at > from && e.at <= at).map((e) => e.accountRef));
      fan = Math.max(fan, accounts.size);
    }
    if (fan > r.fanoutAccounts) add('device_fanout', r.weights.device_fanout, fan, r.fanoutAccounts);

    const digests = new Map();
    for (const e of mine) if (e.payloadDigest) digests.set(e.payloadDigest, (digests.get(e.payloadDigest) || 0) + 1);
    const dup = Math.max(0, ...digests.values());
    if (dup >= r.duplicatePayloadCount) add('duplicate_payload', r.weights.duplicate_payload, dup, r.duplicatePayloadCount);

    return { signals, mine };
  }

  function assess(accountRef, atMs) {
    if (typeof accountRef !== 'string' || !ACCOUNT_RE.test(accountRef)) return fail('invalid_account_ref');
    const at = atMs === undefined ? now() : atMs;
    const r = rules();
    const base = { ok: true, ruleVersion: activeVersion, denied: false, alternatives: [...ALTERNATIVES], appealAvailable: true };
    if (degraded) {
      return { ...base, band: 'low', score: 0, signals: [], action: 'manual_fallback', degraded: true, delayMs: 0, explanation: MESSAGES.manual_fallback };
    }
    const { signals, mine } = computeSignals(accountRef, at, r);
    let score = Math.min(100, signals.reduce((a, s) => a + s.weight, 0));
    const ov = overrides.get(accountRef);
    const sup = suppressions.get(accountRef);
    let note = null;
    if ((ov && ov.until > at) || (sup && sup > at)) {
      score = 0;
      note = ov && ov.until > at ? 'operator_override' : 'correction_suppression';
    }
    const band = score >= r.highAt ? 'high' : score >= r.elevatedAt ? 'elevated' : 'low';
    const action = band === 'high' ? 'step_up_and_review' : band === 'elevated' ? 'step_up' : 'allow';
    const last = mine[mine.length - 1];
    let delayMs = 0;
    if (last && mine.filter((e) => e.kind === last.kind).length > r.rateLimits[last.kind] && !note) delayMs = r.retryAfterMs;
    const explanation = [
      band === 'low' ? MESSAGES.low : MESSAGES.step_up,
      ...(band === 'high' ? [MESSAGES.review] : []),
      ...(delayMs ? [MESSAGES.delay] : []),
    ].join(' ');
    return { ...base, band, score, signals, action, degraded: false, delayMs, note, explanation };
  }

  function openCaseIfNeeded(accountRef, result) {
    if (result.action !== 'step_up_and_review') return null;
    for (const c of cases.values()) if (c.accountRef === accountRef && (c.state === 'open' || c.state === 'in_review')) return c.id;
    caseSeq += 1;
    const id = `case_${String(caseSeq).padStart(5, '0')}`;
    cases.set(id, {
      id, accountRef, state: 'open', openedAt: now(), band: result.band, score: result.score,
      signals: result.signals.map((s) => ({ code: s.code, weight: s.weight, observed: s.observed, threshold: s.threshold })),
      ruleVersion: result.ruleVersion, reviewer: null, outcome: null, note: null, resolvedAt: null, appeal: null,
    });
    log('case_opened', null, { caseId: id, account: shortHash(accountRef), score: result.score, ruleVersion: result.ruleVersion });
    notify('review_opened', accountRef, { caseId: id });
    return id;
  }

  function recordEvent(input) {
    const v = validateEvent(input);
    if (!v.ok) return v;
    const e = v.value;
    if (eventIds.has(e.eventId)) return { ...assess(e.accountRef, now()), duplicate: true };
    if (events.length >= config.maxEvents) return fail('capacity');
    if (events.filter((x) => x.accountRef === e.accountRef).length >= config.maxEventsPerAccount) {
      // Oldest event for this account makes room; counts in the window stay correct.
      const idx = events.findIndex((x) => x.accountRef === e.accountRef);
      eventIds.delete(events[idx].eventId);
      events.splice(idx, 1);
    }
    events.push(e);
    eventIds.add(e.eventId);
    const result = assess(e.accountRef, Math.max(e.at, 0));
    const caseId = openCaseIfNeeded(e.accountRef, result);
    if (result.action === 'step_up' || result.action === 'step_up_and_review') notify('step_up_required', e.accountRef);
    return { ...result, duplicate: false, caseId };
  }

  /* ------------------------------------------------------------ review queue */
  const view = (c) => ({
    id: c.id, account: shortHash(c.accountRef), state: c.state, openedAt: iso(c.openedAt), band: c.band, score: c.score,
    signals: c.signals.map((s) => ({ ...s })), ruleVersion: c.ruleVersion, reviewer: c.reviewer, outcome: c.outcome,
    note: c.note, resolvedAt: c.resolvedAt ? iso(c.resolvedAt) : null,
    appeal: c.appeal ? { state: c.appeal.state, filedAt: iso(c.appeal.filedAt), dueBy: iso(c.appeal.dueBy), decidedBy: c.appeal.decidedBy, outcome: c.appeal.outcome } : null,
  });

  function listQueue(actor) {
    const denied = guard(actor, 'review');
    if (denied) return denied;
    return { ok: true, cases: [...cases.values()].filter((c) => c.state !== 'resolved' || c.appeal?.state === 'open').map(view) };
  }

  function claimCase(actor, caseId) {
    const denied = guard(actor, 'review');
    if (denied) return denied;
    const c = cases.get(caseId);
    if (!c) return fail('case_not_found');
    if (c.state !== 'open') return fail('case_not_open');
    c.state = 'in_review';
    c.reviewer = actor.id;
    log('case_claimed', actor, { caseId });
    return { ok: true, case: view(c) };
  }

  function resolveCase(actor, caseId, outcome, note) {
    const denied = guard(actor, 'review');
    if (denied) return denied;
    const c = cases.get(caseId);
    if (!c) return fail('case_not_found');
    if (c.state !== 'in_review') return fail('case_not_in_review');
    if (c.reviewer !== actor.id) return fail('not_assigned_reviewer');
    if (!OUTCOMES.includes(outcome)) return fail('invalid_outcome');
    const text = clean(note, 300);
    if (!text) return fail('note_required');
    c.state = 'resolved';
    c.outcome = outcome;
    c.note = text;
    c.resolvedAt = now();
    if (outcome === 'false_positive') suppressions.set(c.accountRef, now() + config.suppressionDays * DAY_MS);
    log('case_resolved', actor, { caseId, outcome });
    notify('decision', c.accountRef, { caseId, outcome });
    return { ok: true, case: view(c) };
  }

  /* ------------------------------------------------------ account-facing */
  function getAccountStatus(accountRef) {
    const a = assess(accountRef);
    if (!a.ok) return a;
    const mine = [...cases.values()].filter((c) => c.accountRef === accountRef).map(view);
    return {
      ok: true, band: a.band, action: a.action, denied: false, degraded: a.degraded, explanation: a.explanation,
      reasons: a.signals.map((s) => ({ code: s.code, message: s.message })), alternatives: a.alternatives,
      cases: mine, appealAvailable: true,
    };
  }

  const PERSONAL_RE = /(\d[\s-]?){10,}|[^\s@]+@[^\s@]+/;

  function fileAppeal(input) {
    if (!input || typeof input !== 'object') return fail('invalid_appeal');
    const c = cases.get(input.caseId);
    if (!c || c.accountRef !== input.accountRef) return fail('case_not_found');
    if (c.state !== 'resolved' || c.outcome === 'false_positive') return fail('appeal_not_applicable');
    if (c.appeal) return fail('appeal_already_filed');
    const statement = clean(input.statement, 500);
    if (!statement) return fail('statement_required');
    if (PERSONAL_RE.test(statement)) return fail('personal_data_in_statement');
    const t = now();
    c.appeal = { state: 'open', statement, filedAt: t, dueBy: t + config.appealResponseDays * DAY_MS, decidedBy: null, outcome: null };
    log('appeal_filed', null, { caseId: c.id });
    return { ok: true, caseId: c.id, dueBy: iso(c.appeal.dueBy) };
  }

  function decideAppeal(actor, caseId, outcome, note) {
    const denied = guard(actor, 'decide_appeal');
    if (denied) return denied;
    const c = cases.get(caseId);
    if (!c || !c.appeal) return fail('appeal_not_found');
    if (c.appeal.state !== 'open') return fail('appeal_already_decided');
    if (c.reviewer === actor.id) return fail('same_person');
    if (!['upheld', 'overturned'].includes(outcome)) return fail('invalid_outcome');
    const text = clean(note, 300);
    if (!text) return fail('note_required');
    c.appeal.state = 'decided';
    c.appeal.decidedBy = actor.id;
    c.appeal.outcome = outcome;
    c.appeal.note = text;
    if (outcome === 'overturned') suppressions.set(c.accountRef, now() + config.suppressionDays * DAY_MS);
    log('appeal_decided', actor, { caseId, outcome });
    notify('decision', c.accountRef, { caseId, outcome: `appeal_${outcome}` });
    return { ok: true, case: view(c) };
  }

  /* -------------------------------------------------- overrides and modes */
  function overrideAccount(actor, accountRef, days, reason) {
    const denied = guard(actor, 'override');
    if (denied) return denied;
    if (typeof accountRef !== 'string' || !ACCOUNT_RE.test(accountRef)) return fail('invalid_account_ref');
    if (!Number.isInteger(days) || days < 1 || days > config.maxOverrideDays) return fail('days_out_of_range');
    const text = clean(reason, 200);
    if (!text) return fail('reason_required');
    overrides.set(accountRef, { until: now() + days * DAY_MS, reason: text, by: actor.id });
    log('override_set', actor, { account: shortHash(accountRef), days, reason: text });
    return { ok: true, until: iso(now() + days * DAY_MS) };
  }

  function setDegraded(actor, on, reason) {
    const denied = guard(actor, 'degrade');
    if (denied) return denied;
    degraded = on === true;
    log('degraded_mode', actor, { on: degraded, reason: clean(reason, 200) });
    return { ok: true, degraded };
  }

  /* ------------------------------------------------- retention and erasure */
  function sweep(actor) {
    const denied = guard(actor, 'sweep');
    if (denied) return denied;
    const t = now();
    const evCut = t - config.eventRetentionDays * DAY_MS;
    const before = events.length;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      if (events[i].at < evCut) { eventIds.delete(events[i].eventId); events.splice(i, 1); }
    }
    let removedCases = 0;
    for (const [id, c] of cases) {
      if (c.state === 'resolved' && c.resolvedAt < t - config.caseRetentionDays * DAY_MS && (!c.appeal || c.appeal.state === 'decided')) {
        cases.delete(id);
        removedCases += 1;
      }
    }
    for (const [k, v] of overrides) if (v.until <= t) overrides.delete(k);
    for (const [k, v] of suppressions) if (v <= t) suppressions.delete(k);
    log('sweep', actor, { eventsRemoved: before - events.length, casesRemoved: removedCases });
    return { ok: true, eventsRemoved: before - events.length, casesRemoved: removedCases };
  }

  function eraseAccount(actor, accountRef) {
    const denied = guard(actor, 'erase');
    if (denied) return denied;
    if (typeof accountRef !== 'string' || !ACCOUNT_RE.test(accountRef)) return fail('invalid_account_ref');
    let removed = 0;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      if (events[i].accountRef === accountRef) { eventIds.delete(events[i].eventId); events.splice(i, 1); removed += 1; }
    }
    let casesRemoved = 0;
    for (const [id, c] of cases) if (c.accountRef === accountRef) { cases.delete(id); casesRemoved += 1; }
    overrides.delete(accountRef);
    suppressions.delete(accountRef);
    log('account_erased', actor, { account: shortHash(accountRef), eventsRemoved: removed, casesRemoved });
    return { ok: true, eventsRemoved: removed, casesRemoved };
  }

  function exportAudit(actor) {
    const denied = guard(actor, 'export_audit');
    if (denied) return denied;
    return { ok: true, events: audit.map((e) => ({ ...e, data: { ...e.data } })), chain: verifyAuditChain(audit) };
  }

  const snapshot = () => ({
    schemaVersion: SCHEMA_VERSION, activeRuleVersion: activeVersion, degraded, eventCount: events.length,
    openCases: [...cases.values()].filter((c) => c.state === 'open' || c.state === 'in_review').length,
    ruleVersions: [...rulesets.values()].map((r) => ({ version: r.version, status: r.status })),
    notifications: outbox.map((n) => ({ ...n })),
  });

  return {
    recordEvent, assess, getAccountStatus, proposeRules, activateRules, listQueue, claimCase, resolveCase,
    fileAppeal, decideAppeal, overrideAccount, setDegraded, sweep, eraseAccount, exportAudit, snapshot,
  };
}

/**
 * Measured evaluation of a rule set. Samples are supplied by the caller:
 * [{ label: 'automated' | 'human', assisted?: boolean, events: [{ kind, at, ... }] }].
 * A sample counts as flagged when its band is elevated or high. Pure and deterministic.
 */
export function evaluateRules(samples, ruleInput = {}) {
  const v = validateRules(ruleInput);
  if (!v.ok) return fail('invalid_rules', v.errors);
  if (!Array.isArray(samples) || samples.length === 0) return fail('no_samples');
  const m = { truePositive: 0, falsePositive: 0, trueNegative: 0, falseNegative: 0, assistedFalsePositive: 0 };
  samples.forEach((s, i) => {
    if (!s || !['automated', 'human'].includes(s.label) || !Array.isArray(s.events) || s.events.length === 0) return;
    const last = Math.max(...s.events.map((e) => e.at));
    const engine = createAccountAutomationRiskEngine({ now: () => last, config: { maxEvents: 100000 } });
    const proposer = { id: 'eval_author', role: 'rules_author' };
    const approver = { id: 'eval_approver', role: 'approver' };
    const proposed = engine.proposeRules(proposer, v.value);
    engine.activateRules(approver, proposed.version);
    const ref = `acct_${String(i).padStart(16, '0')}`;
    s.events.forEach((e, j) => engine.recordEvent({ ...e, eventId: `ev_${i}_${j}`, accountRef: ref }));
    const flagged = engine.assess(ref, last).band !== 'low';
    if (s.label === 'automated') m[flagged ? 'truePositive' : 'falseNegative'] += 1;
    else {
      m[flagged ? 'falsePositive' : 'trueNegative'] += 1;
      if (flagged && s.events.some((e) => e.assisted)) m.assistedFalsePositive += 1;
    }
  });
  const ratio = (a, b) => (b === 0 ? null : Number((a / b).toFixed(4)));
  return {
    ok: true, ...m,
    precision: ratio(m.truePositive, m.truePositive + m.falsePositive),
    recall: ratio(m.truePositive, m.truePositive + m.falseNegative),
    falsePositiveRate: ratio(m.falsePositive, m.falsePositive + m.trueNegative),
  };
}
