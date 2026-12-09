/**
 * src/services/resolutionFeedbackService.js
 *
 * Civic service feedback and satisfaction survey after resolution (#2857).
 *
 * - A case becomes eligible for an optional short survey only after authorised staff
 *   mark it resolved (the official status). The survey itself is citizen-reported.
 * - Distinct states: case `open` / `resolved` (official), survey `offered` / `draft` /
 *   `submitted` / `declined` / `expired` (citizen side).
 * - One submission per case; repeats are rejected with 409 `already_submitted`.
 * - Only the case owner can draft, submit or decline. Admin and reviewer roles can read
 *   aggregates; only admin can change configuration. Every transition is audit-logged
 *   (the audit trail never stores comment text).
 * - Aggregates suppress any group smaller than `minGroupSize` so a single citizen
 *   cannot be singled out, and comments are shown without any owner reference.
 *
 * Persistence is a JSON blob in an injectable storage (localStorage by default, with an
 * in-memory fallback). There is no server-side store or real authentication here: the
 * `actor` is supplied by the caller and must be backed by real sign-in before production.
 */

export const FEEDBACK_STORE_KEY = 'civicbridge_resolution_feedback_v1';

export const FEEDBACK_ROLES = Object.freeze({
  CITIZEN: 'citizen',
  CASE_OFFICER: 'case_officer',
  REVIEWER: 'reviewer',
  ADMIN: 'admin',
});

export const RESOLVE_ROLES = Object.freeze(['case_officer', 'admin']);
export const AGGREGATE_ROLES = Object.freeze(['reviewer', 'admin']);
export const CONFIG_ROLES = Object.freeze(['admin']);

export const SURVEY_STATES = Object.freeze({
  OFFERED: 'offered',
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  DECLINED: 'declined',
  EXPIRED: 'expired',
});

export const FIXED_OPTIONS = Object.freeze(['yes', 'partly', 'no']);

export const DEFAULT_FEEDBACK_CONFIG = Object.freeze({
  enabled: true,
  surveyWindowDays: 14,
  maxCommentLength: 500,
  minGroupSize: 3,
});

const CONFIG_LIMITS = Object.freeze({
  surveyWindowDays: [1, 90],
  maxCommentLength: [50, 2000],
  minGroupSize: [1, 50],
});

const DAY_MS = 86_400_000;
const AUDIT_CAP = 500;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const SECRET_RE = /\b(?:otp|password|pin|passcode)\s*[:=]\s*\S+/i;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Clearly synthetic demo cases. None of these refer to a real person or complaint. */
export const SYNTHETIC_CASES = Object.freeze([
  { caseId: 'SYN-1001', category: 'Water supply', ownerRef: 'demo-citizen-a', resolvedAt: '2026-12-01T09:00:00.000Z' },
  { caseId: 'SYN-1002', category: 'Street lighting', ownerRef: 'demo-citizen-b', resolvedAt: '2026-12-03T09:00:00.000Z' },
  { caseId: 'SYN-1003', category: 'Waste collection', ownerRef: 'demo-citizen-c', resolvedAt: '2026-12-05T09:00:00.000Z' },
  { caseId: 'SYN-1004', category: 'Road repair', ownerRef: 'demo-citizen-d', resolvedAt: null },
  { caseId: 'SYN-1005', category: 'Water supply', ownerRef: 'demo-citizen-e', resolvedAt: '2026-10-01T09:00:00.000Z' },
]);

let memoryBlob = null;

function getDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function freshState() {
  return { config: { ...DEFAULT_FEEDBACK_CONFIG }, cases: {}, auditLog: [], seq: 0 };
}

function readState(storage) {
  let raw;
  try {
    raw = storage ? storage.getItem(FEEDBACK_STORE_KEY) : memoryBlob;
  } catch {
    return freshState();
  }
  if (!raw) return freshState();
  try {
    const parsed = JSON.parse(raw);
    const base = freshState();
    return {
      config: { ...base.config, ...(parsed?.config && typeof parsed.config === 'object' ? parsed.config : {}) },
      cases: parsed?.cases && typeof parsed.cases === 'object' ? parsed.cases : {},
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
      seq: Number.isInteger(parsed?.seq) ? parsed.seq : 0,
    };
  } catch {
    return freshState();
  }
}

function writeState(state, storage) {
  const raw = JSON.stringify(state);
  if (!storage) {
    memoryBlob = raw;
    return true;
  }
  try {
    storage.setItem(FEEDBACK_STORE_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

function resolveStorage(options) {
  if (options && Object.prototype.hasOwnProperty.call(options, 'storage')) return options.storage;
  return getDefaultStorage();
}

function fail(status, error, message) {
  return { ok: false, status, error, message };
}

function nowMs(options) {
  const n = options?.now;
  if (n instanceof Date) return n.getTime();
  return Number.isFinite(n) ? n : Date.now();
}

function hasRole(actor, roles) {
  return Boolean(actor && typeof actor.role === 'string' && roles.includes(actor.role.toLowerCase()));
}

function requireActor(actor) {
  if (!actor || typeof actor.role !== 'string' || !actor.role.trim()) {
    return fail(401, 'authentication_required', 'Sign in to continue.');
  }
  return null;
}

export function containsSensitiveContent(text) {
  if (typeof text !== 'string' || !text) return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text) || PAN_RE.test(text) || SECRET_RE.test(text);
}

function appendAudit(state, entry, ms) {
  state.seq += 1;
  state.auditLog.push({
    id: `fb-audit-${state.seq}`,
    at: new Date(ms).toISOString(),
    actorRole: entry.actor?.role ? String(entry.actor.role).toLowerCase() : 'unknown',
    actorId: entry.actor?.id ? String(entry.actor.id).slice(0, 40) : '',
    action: entry.action,
    caseId: entry.caseId || '',
    detail: entry.detail || '',
  });
  if (state.auditLog.length > AUDIT_CAP) state.auditLog.splice(0, state.auditLog.length - AUDIT_CAP);
}

function surveyDeadlineMs(record, config) {
  return Date.parse(record.resolvedAt) + config.surveyWindowDays * DAY_MS;
}

/** Survey state as of `ms`: an unanswered offer/draft past its window reads as expired. */
function effectiveSurveyState(record, config, ms) {
  if (record.status !== 'resolved' || !record.survey) return null;
  const s = record.survey.state;
  if ((s === SURVEY_STATES.OFFERED || s === SURVEY_STATES.DRAFT) && ms > surveyDeadlineMs(record, config)) {
    return SURVEY_STATES.EXPIRED;
  }
  return s;
}

function publicCaseView(record, config, ms) {
  const surveyState = effectiveSurveyState(record, config, ms);
  return {
    caseId: record.caseId,
    category: record.category,
    status: record.status,
    officialStatusLabel: record.status === 'resolved' ? 'Resolved (official, set by staff)' : 'Open',
    resolvedAt: record.resolvedAt,
    surveyState,
    surveyExpiresAt: record.status === 'resolved' ? new Date(surveyDeadlineMs(record, config)).toISOString() : null,
    hasDraft: Boolean(record.survey?.draft),
  };
}

/** Insert the synthetic demo cases once. Existing data is never overwritten. */
export function seedSyntheticCases(options = {}) {
  const storage = resolveStorage(options);
  const state = readState(storage);
  if (Object.keys(state.cases).length > 0) return { ok: true, seeded: false };
  const ms = nowMs(options);
  for (const c of SYNTHETIC_CASES) {
    const resolved = Boolean(c.resolvedAt);
    state.cases[c.caseId] = {
      caseId: c.caseId,
      category: c.category,
      ownerRef: c.ownerRef,
      status: resolved ? 'resolved' : 'open',
      resolvedAt: c.resolvedAt,
      survey: resolved && state.config.enabled ? { state: SURVEY_STATES.OFFERED, draft: null, response: null } : null,
    };
  }
  appendAudit(state, { actor: { role: 'system' }, action: 'seed_synthetic_cases', detail: 'demo data' }, ms);
  const saved = writeState(state, storage);
  return saved ? { ok: true, seeded: true } : fail(500, 'storage_unavailable', 'Could not save data on this device.');
}

export function listCasesForActor(actor, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  const state = readState(resolveStorage(options));
  const ms = nowMs(options);
  const all = Object.values(state.cases);
  const visible = hasRole(actor, [...RESOLVE_ROLES, ...AGGREGATE_ROLES])
    ? all
    : all.filter((c) => c.ownerRef === actor.id);
  return { ok: true, cases: visible.map((c) => publicCaseView(c, state.config, ms)), config: state.config };
}

/** Staff action: mark a case resolved (official) and offer the survey. */
export function markCaseResolved({ actor, caseId } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, RESOLVE_ROLES)) return fail(403, 'forbidden', 'Only case officers or admins can mark a case resolved.');
  const storage = resolveStorage(options);
  const state = readState(storage);
  const record = state.cases[caseId];
  if (!record) return fail(404, 'case_not_found', 'Case not found.');
  if (record.status === 'resolved') return fail(409, 'already_resolved', 'This case is already resolved.');
  const ms = nowMs(options);
  record.status = 'resolved';
  record.resolvedAt = new Date(ms).toISOString();
  record.survey = state.config.enabled ? { state: SURVEY_STATES.OFFERED, draft: null, response: null } : null;
  appendAudit(state, { actor, action: 'case_resolved', caseId, detail: state.config.enabled ? 'survey offered' : 'survey disabled' }, ms);
  if (!writeState(state, storage)) return fail(500, 'storage_unavailable', 'Could not save data on this device.');
  return { ok: true, case: publicCaseView(record, state.config, ms) };
}

export function validateFeedbackAnswers(answers, config = DEFAULT_FEEDBACK_CONFIG, { partial = false } = {}) {
  const errors = {};
  const src = answers && typeof answers === 'object' ? answers : {};
  const clean = {};

  const rating = src.rating === '' || src.rating == null ? null : Number(src.rating);
  if (rating == null) {
    if (!partial) errors.rating = 'Choose an overall rating from 1 to 5.';
  } else if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    errors.rating = 'Rating must be a whole number from 1 to 5.';
  } else {
    clean.rating = rating;
  }

  const fixed = src.issueFixed == null ? '' : String(src.issueFixed);
  if (!fixed) {
    if (!partial) errors.issueFixed = 'Tell us whether the issue was fixed.';
  } else if (!FIXED_OPTIONS.includes(fixed)) {
    errors.issueFixed = 'Choose yes, partly or no.';
  } else {
    clean.issueFixed = fixed;
  }

  if (src.ease !== '' && src.ease != null) {
    const ease = Number(src.ease);
    if (!Number.isInteger(ease) || ease < 1 || ease > 5) errors.ease = 'Ease of use must be a whole number from 1 to 5.';
    else clean.ease = ease;
  }

  const comment = typeof src.comment === 'string' ? src.comment.replace(CONTROL_RE, '').trim() : '';
  if (src.comment != null && typeof src.comment !== 'string') {
    errors.comment = 'Comment must be text.';
  } else if (comment.length > config.maxCommentLength) {
    errors.comment = `Comment must be ${config.maxCommentLength} characters or fewer.`;
  } else if (containsSensitiveContent(comment)) {
    errors.comment = 'Remove phone numbers, emails, ID numbers and passwords from the comment.';
  } else {
    clean.comment = comment;
  }

  return { valid: Object.keys(errors).length === 0, errors, clean };
}

function loadOwnedCase(state, actor, caseId) {
  const record = state.cases[caseId];
  if (!record) return { error: fail(404, 'case_not_found', 'Case not found.') };
  if (!hasRole(actor, [FEEDBACK_ROLES.CITIZEN]) || record.ownerRef !== actor.id) {
    return { error: fail(403, 'forbidden', 'Only the person who filed this case can answer its survey.') };
  }
  return { record };
}

function checkSurveyOpen(record, state, ms) {
  if (record.status !== 'resolved' || !record.survey) {
    return fail(409, 'survey_not_available', 'The survey opens only after the case is marked resolved.');
  }
  const eff = effectiveSurveyState(record, state.config, ms);
  if (eff === SURVEY_STATES.SUBMITTED) return fail(409, 'already_submitted', 'Feedback was already submitted for this case.');
  if (eff === SURVEY_STATES.DECLINED) return fail(409, 'survey_declined', 'You chose to skip this survey.');
  if (eff === SURVEY_STATES.EXPIRED) return fail(410, 'survey_expired', 'The survey window for this case has closed.');
  return null;
}

export function saveFeedbackDraft({ actor, caseId, answers } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  const storage = resolveStorage(options);
  const state = readState(storage);
  const owned = loadOwnedCase(state, actor, caseId);
  if (owned.error) return owned.error;
  const ms = nowMs(options);
  const closed = checkSurveyOpen(owned.record, state, ms);
  if (closed) return closed;
  const result = validateFeedbackAnswers(answers, state.config, { partial: true });
  if (!result.valid) return { ok: false, status: 400, error: 'validation_failed', message: 'Check the highlighted answers.', errors: result.errors };
  owned.record.survey.state = SURVEY_STATES.DRAFT;
  owned.record.survey.draft = { ...result.clean, savedAt: new Date(ms).toISOString() };
  appendAudit(state, { actor, action: 'draft_saved', caseId }, ms);
  if (!writeState(state, storage)) return fail(500, 'storage_unavailable', 'Could not save data on this device.');
  return { ok: true, status: SURVEY_STATES.DRAFT, draft: owned.record.survey.draft };
}

export function getFeedbackDraft({ actor, caseId } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  const state = readState(resolveStorage(options));
  const owned = loadOwnedCase(state, actor, caseId);
  if (owned.error) return owned.error;
  return { ok: true, draft: owned.record.survey?.draft || null };
}

export function submitFeedback({ actor, caseId, answers } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  const storage = resolveStorage(options);
  const state = readState(storage);
  const owned = loadOwnedCase(state, actor, caseId);
  if (owned.error) return owned.error;
  const ms = nowMs(options);
  const closed = checkSurveyOpen(owned.record, state, ms);
  if (closed) return closed;
  const result = validateFeedbackAnswers(answers, state.config);
  if (!result.valid) return { ok: false, status: 400, error: 'validation_failed', message: 'Check the highlighted answers.', errors: result.errors };
  owned.record.survey = {
    state: SURVEY_STATES.SUBMITTED,
    draft: null,
    response: { ...result.clean, submittedAt: new Date(ms).toISOString() },
  };
  appendAudit(state, { actor, action: 'feedback_submitted', caseId, detail: `rating ${result.clean.rating}` }, ms);
  if (!writeState(state, storage)) return fail(500, 'storage_unavailable', 'Could not save data on this device.');
  return { ok: true, status: SURVEY_STATES.SUBMITTED };
}

export function declineSurvey({ actor, caseId } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  const storage = resolveStorage(options);
  const state = readState(storage);
  const owned = loadOwnedCase(state, actor, caseId);
  if (owned.error) return owned.error;
  const ms = nowMs(options);
  const closed = checkSurveyOpen(owned.record, state, ms);
  if (closed) return closed;
  owned.record.survey = { state: SURVEY_STATES.DECLINED, draft: null, response: null };
  appendAudit(state, { actor, action: 'survey_declined', caseId }, ms);
  if (!writeState(state, storage)) return fail(500, 'storage_unavailable', 'Could not save data on this device.');
  return { ok: true, status: SURVEY_STATES.DECLINED };
}

function summarise(responses, minGroupSize) {
  if (responses.length < minGroupSize) {
    return { suppressed: true, count: responses.length, message: `Fewer than ${minGroupSize} responses; details are hidden to protect privacy.` };
  }
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const fixed = { yes: 0, partly: 0, no: 0 };
  let sum = 0;
  for (const r of responses) {
    distribution[r.rating] += 1;
    fixed[r.issueFixed] += 1;
    sum += r.rating;
  }
  return {
    suppressed: false,
    count: responses.length,
    averageRating: Math.round((sum / responses.length) * 100) / 100,
    distribution,
    issueFixed: fixed,
  };
}

/** Admin and reviewer view. Groups below `minGroupSize` are suppressed. */
export function getFeedbackAggregate({ actor, category = '' } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, AGGREGATE_ROLES)) return fail(403, 'forbidden', 'Only reviewers and admins can view feedback results.');
  const state = readState(resolveStorage(options));
  const ms = nowMs(options);
  const resolved = Object.values(state.cases).filter((c) => c.status === 'resolved' && c.survey);
  const scoped = category ? resolved.filter((c) => c.category === category) : resolved;
  const counts = { offered: 0, draft: 0, submitted: 0, declined: 0, expired: 0 };
  for (const c of scoped) counts[effectiveSurveyState(c, state.config, ms)] += 1;
  const responses = scoped.filter((c) => c.survey.response).map((c) => ({ ...c.survey.response, category: c.category }));
  const minGroupSize = state.config.minGroupSize;
  const overall = summarise(responses, minGroupSize);
  const byCategory = {};
  for (const cat of [...new Set(scoped.map((c) => c.category))].sort()) {
    byCategory[cat] = summarise(responses.filter((r) => r.category === cat), minGroupSize);
  }
  const eligible = scoped.length;
  return {
    ok: true,
    totals: {
      resolvedCases: eligible,
      ...counts,
      responseRate: eligible ? Math.round((counts.submitted / eligible) * 1000) / 10 : 0,
    },
    overall,
    byCategory,
    categories: [...new Set(resolved.map((c) => c.category))].sort(),
    // Comments are released only when the overall group is large enough, and never carry an owner reference.
    comments: overall.suppressed
      ? []
      : responses.filter((r) => r.comment).map((r) => ({ category: r.category, rating: r.rating, comment: r.comment, submittedAt: r.submittedAt })),
    config: state.config,
  };
}

export function updateFeedbackConfig({ actor, patch } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, CONFIG_ROLES)) return fail(403, 'forbidden', 'Only admins can change survey settings.');
  const src = patch && typeof patch === 'object' ? patch : {};
  const next = {};
  const errors = {};
  if ('enabled' in src) {
    if (typeof src.enabled !== 'boolean') errors.enabled = 'Enabled must be true or false.';
    else next.enabled = src.enabled;
  }
  for (const [key, [lo, hi]] of Object.entries(CONFIG_LIMITS)) {
    if (!(key in src)) continue;
    const v = Number(src[key]);
    if (!Number.isInteger(v) || v < lo || v > hi) errors[key] = `Must be a whole number from ${lo} to ${hi}.`;
    else next[key] = v;
  }
  if (Object.keys(errors).length) return { ok: false, status: 400, error: 'validation_failed', message: 'Check the settings.', errors };
  if (!Object.keys(next).length) return fail(400, 'no_changes', 'No settings were provided.');
  const storage = resolveStorage(options);
  const state = readState(storage);
  const before = { ...state.config };
  state.config = { ...state.config, ...next };
  const detail = Object.keys(next).map((k) => `${k}: ${before[k]} -> ${next[k]}`).join('; ');
  appendAudit(state, { actor, action: 'config_changed', detail }, nowMs(options));
  if (!writeState(state, storage)) return fail(500, 'storage_unavailable', 'Could not save data on this device.');
  return { ok: true, config: state.config };
}

export function getFeedbackAuditLog({ actor } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, AGGREGATE_ROLES)) return fail(403, 'forbidden', 'Only reviewers and admins can read the audit log.');
  const state = readState(resolveStorage(options));
  return { ok: true, entries: [...state.auditLog].reverse() };
}

/** Clear all stored data (demo reset). Admin only. */
export function resetFeedbackStore({ actor } = {}, options = {}) {
  const denied = requireActor(actor);
  if (denied) return denied;
  if (!hasRole(actor, CONFIG_ROLES)) return fail(403, 'forbidden', 'Only admins can reset demo data.');
  const storage = resolveStorage(options);
  writeState(freshState(), storage);
  return { ok: true };
}
