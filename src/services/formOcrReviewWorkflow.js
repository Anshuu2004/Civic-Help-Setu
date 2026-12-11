/**
 * Government-form OCR review: submission, hand-off and staff workflow (#2755).
 *
 * Application layer over the merged review core in src/services/formOcrCorrectionService.js
 * (#2735, PR #2888). It does not copy the core. Confidence bands, normalisation, validation,
 * confirmation, correction, acknowledgement, readiness, the manual-entry session, masking,
 * SHA-256 and value-free analytics with small-group suppression all come from there.
 *
 * Where each part runs:
 *   - The applicant reviews the form in the browser with createReviewSession /
 *     createManualSession from the core. The OCR result (structured text + confidence, never
 *     an image) stays in that tab until the applicant submits.
 *   - On submit the server does not trust the browser. `replayReview` rebuilds the form with
 *     the core's manual session, enters every value with `correct()`, applies the applicant's
 *     acknowledgements and asks the core's `readiness()`. Only a ready form is accepted, so
 *     every issue the core finds must have been looked at by the applicant.
 *   - The corrected values go to the form's existing service workflow
 *     (formOcrWorkflowHandoff.js) and are stored sealed (encrypted by the API) with a
 *     retention deadline. Identity numbers and registration numbers keep their last four
 *     characters only.
 *   - Staff with a role from server-side account metadata see a queue for their jurisdiction,
 *     ask the applicant for a correction (fixed reason codes, no free text) and complete the
 *     submission, which erases the values.
 *
 * Everything here is deterministic given its inputs. Time, the keyed hash, the random
 * receipt code and the sealing of values are injected, so the same rules run on the API
 * (Firestore, AES-GCM, HMAC) and in the browser demo (memory, no encryption).
 */
import {
  SERVICE_VERSION,
  aggregateAnalytics,
  createManualSession,
  maskForDisplay,
  sha256Hex,
} from './formOcrCorrectionService.js';
import { GOVERNMENT_FORMS, toCoreSchema } from '../data/formOcrGovernmentForms.js';
import { buildWorkflowHandoff, maskReference } from './formOcrWorkflowHandoff.js';

export const WORKFLOW_VERSION = 'form-ocr-review-workflow-1';
export const RECORD_SCHEMA_VERSION = 1;
export const CORE_SERVICE_VERSION = SERVICE_VERSION;

export const FORM_REVIEW_ROLES = Object.freeze(['assistant', 'officer', 'auditor']);
export const SUBMISSION_STATUSES = Object.freeze(['submitted', 'in_review', 'action_required', 'completed']);
/** Staff changes. `submitted` is reached again only when the applicant resubmits. */
export const STAFF_STATUS_TRANSITIONS = Object.freeze({
  submitted: ['in_review', 'action_required', 'completed'],
  in_review: ['action_required', 'completed'],
  action_required: ['in_review', 'completed'],
  completed: [],
});
/** Why staff ask for a correction. Fixed codes, so no free text (and no personal data) is stored. */
export const ACTION_REASON_CODES = Object.freeze(['value_unclear', 'does_not_match_document', 'missing_information', 'visit_office']);

export const PERMISSIONS = Object.freeze({
  citizen: Object.freeze(['submit', 'list_own']),
  assistant: Object.freeze(['submit', 'list_own', 'submit_assisted', 'list_queue']),
  officer: Object.freeze(['submit', 'list_own', 'submit_assisted', 'list_queue', 'view_values', 'set_status', 'analytics', 'purge']),
  auditor: Object.freeze(['submit', 'list_own', 'list_queue', 'audit_log', 'analytics', 'purge']),
});

export const DEFAULT_RETENTION_DAYS = 30;
export const MIN_RETENTION_DAYS = 1;
export const MAX_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_VALUE_LENGTH = 500;
const MAX_ACKNOWLEDGED = 200;
const MAX_HISTORY = 30;
const LIST_LIMIT = 100;
const LAZY_PURGE_LIMIT = 25;
const PURGE_LIMIT = 200;

const CLIENT_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const SUBMISSION_ID_RE = /^fsr-[a-f0-9]{24}$/;
const ENGINE_TEXT_RE = /^[A-Za-z0-9 ._-]{1,40}$/;
const ISSUE_CODE_RE = /^[a-z_]{2,40}$/;
const SCRIPT_RE = /^[A-Za-z]{3,12}$/;
const JURISDICTION_RE = /^[A-Za-z0-9 _.*-]{1,64}$/;
const RECEIPT_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const RECEIPT_RE = /^[A-HJ-NP-Z2-9]{12}$/;
const BANDS = new Set(['high', 'medium', 'low', 'none']);
const DISTANCES = new Set(['none', 'small', 'medium', 'large']);
const LANGUAGES = new Set(['en', 'hi', 'bn', 'ta']);

const SUBMIT_KEYS = new Set(['clientSubmissionId', 'formId', 'formVersion', 'language', 'mode', 'engine', 'values', 'acknowledged', 'ocrAnalytics', 'assisted']);
const RESUBMIT_KEYS = new Set(['formVersion', 'language', 'values', 'acknowledged']);
const STATUS_KEYS = new Set(['status', 'reasonCode', 'fields']);

const copy = (x) => (x === null || x === undefined ? null : JSON.parse(JSON.stringify(x)));
const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

export const jurisdictionKey = (value) => String(value || '').trim().toLowerCase();

// ---------------------------------------------------------------------------
// Roles and jurisdiction (from server-side account metadata only)
// ---------------------------------------------------------------------------

/**
 * Role from Clerk publicMetadata, which only the backend can change. `formReviewRole` wins;
 * an app administrator without it acts as officer; every other signed-in person is a citizen
 * (an applicant). A role chosen in the browser is never read.
 */
export function resolveFormReviewRole(publicMetadata, appRole) {
  const raw = publicMetadata && publicMetadata.formReviewRole;
  if (typeof raw === 'string') {
    const role = raw.trim().toLowerCase();
    if (FORM_REVIEW_ROLES.includes(role)) return role;
  }
  return appRole === 'admin' ? 'officer' : 'citizen';
}

/** Jurisdiction from account metadata. Administrators without one get '*'; others none. */
export function resolveFormReviewJurisdiction(publicMetadata, appRole) {
  const raw = publicMetadata && publicMetadata.jurisdiction;
  if (typeof raw === 'string' && JURISDICTION_RE.test(raw.trim())) return raw.trim();
  return appRole === 'admin' ? '*' : '';
}

export function can(actor, action) {
  return Boolean(actor && typeof actor.ref === 'string' && actor.ref && (PERMISSIONS[actor.role] || []).includes(action));
}

export function inJurisdiction(actor, key) {
  if (!actor || typeof actor.jurisdiction !== 'string' || !actor.jurisdiction) return false;
  if (actor.jurisdiction === '*') return true;
  return jurisdictionKey(actor.jurisdiction) === jurisdictionKey(key);
}

export function clampRetentionDays(value) {
  const n = Number(value);
  if (!Number.isInteger(n)) return DEFAULT_RETENTION_DAYS;
  return Math.min(MAX_RETENTION_DAYS, Math.max(MIN_RETENTION_DAYS, n));
}

// ---------------------------------------------------------------------------
// Receipt codes (assisted submissions)
// ---------------------------------------------------------------------------

/** Upper case, separators removed. Returns '' when it is not a valid receipt code. */
export function normalizeReceiptCode(value) {
  const code = String(value || '').toUpperCase().replace(/[\s-]/g, '');
  return RECEIPT_RE.test(code) ? code : '';
}

/** 12 characters without look-alikes (0/O, 1/I/L), shown as XXXX-XXXX-XXXX. */
export function receiptCodeFromBytes(bytes) {
  let code = '';
  for (let i = 0; i < 12; i += 1) code += RECEIPT_ALPHABET[bytes[i] % RECEIPT_ALPHABET.length];
  return code;
}

export const formatReceiptCode = (code) => (code ? code.match(/.{1,4}/g).join('-') : '');

// ---------------------------------------------------------------------------
// Audit chain (value-free, SHA-256 from the core)
// ---------------------------------------------------------------------------

const AUDIT_FIELDS = new Set(['type', 'atMs', 'submissionId', 'formId', 'workflowId', 'jurisdictionKey', 'actorRole', 'actorRef', 'status', 'fromStatus', 'reasonCode', 'fields', 'codes', 'count', 'mode', 'assisted', 'revision', 'handoffStatus']);

/** JSON with object keys sorted at every level, so a stored entry hashes the same after a round trip. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

/**
 * Next audit entry after `prev` ({ seq, hash } or null). Only the fields in AUDIT_FIELDS are
 * accepted, and each is a code, a count, a pseudonymous reference or a list of field keys, so
 * a form value can never reach the log.
 */
export function chainAuditEntry(prev, fields) {
  for (const key of Object.keys(fields)) if (!AUDIT_FIELDS.has(key)) throw new Error(`audit field not allowed: ${key}`);
  if (typeof fields.type !== 'string' || !/^[a-z_]{2,40}$/.test(fields.type)) throw new Error('audit type required');
  const body = { ...copy(fields), seq: (prev ? prev.seq : 0) + 1, prevHash: prev ? prev.hash : '0'.repeat(64) };
  return { ...body, hash: sha256Hex(canonicalJson(body)) };
}

/** Checks hashes and links of a window of entries (oldest first). */
export function verifyAuditEntries(entries) {
  for (let i = 0; i < entries.length; i += 1) {
    const { hash, ...body } = entries[i];
    if (sha256Hex(canonicalJson(body)) !== hash) return { ok: false, brokenAt: i };
    if (i > 0 && (body.prevHash !== entries[i - 1].hash || body.seq !== entries[i - 1].seq + 1)) return { ok: false, brokenAt: i };
  }
  return { ok: true, brokenAt: null };
}

// ---------------------------------------------------------------------------
// Request validation (strict whitelists; only `values` may hold applicant text)
// ---------------------------------------------------------------------------

function validateValues(form, values, errors) {
  const out = {};
  if (!isPlainObject(values)) {
    errors.push('values must be an object of field keys to text');
    return out;
  }
  const keys = new Set(form.fields.map((f) => f.key));
  for (const key of Object.keys(values)) {
    if (!keys.has(key)) {
      errors.push('values contains a key that is not in the form');
      continue;
    }
    const v = values[key];
    if (typeof v !== 'string') errors.push(`values.${key} must be text`);
    else if (v.length > MAX_VALUE_LENGTH) errors.push(`values.${key} is too long`);
    else out[key] = v;
  }
  return out;
}

function validateAcknowledged(form, list, errors) {
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.length > MAX_ACKNOWLEDGED) {
    errors.push('acknowledged must be a list');
    return [];
  }
  const keys = new Set(form.fields.map((f) => f.key));
  const out = [];
  for (const item of list) {
    if (!isPlainObject(item) || Object.keys(item).some((k) => k !== 'field' && k !== 'code') || !keys.has(item.field) || typeof item.code !== 'string' || !ISSUE_CODE_RE.test(item.code)) {
      errors.push('acknowledged items need a form field key and an issue code');
      return [];
    }
    out.push({ field: item.field, code: item.code });
  }
  return out;
}

function validateAnalytics(form, input, errors) {
  if (input === undefined || input === null) return null;
  if (!isPlainObject(input) || !isPlainObject(input.perField) || Object.keys(input).some((k) => k !== 'perField')) {
    errors.push('ocrAnalytics must be { perField }');
    return null;
  }
  const keys = new Set(form.fields.map((f) => f.key));
  const perField = {};
  for (const [key, p] of Object.entries(input.perField)) {
    const ok = keys.has(key) && isPlainObject(p) && BANDS.has(p.band) && (p.script === null || p.script === undefined || (typeof p.script === 'string' && SCRIPT_RE.test(p.script)))
      && (p.corrected === 0 || p.corrected === 1) && DISTANCES.has(p.distance);
    if (!ok) {
      errors.push('ocrAnalytics entries need a form key, band, script, corrected (0 or 1) and distance bucket');
      return null;
    }
    perField[key] = { band: p.band, script: p.script || null, corrected: p.corrected, distance: p.distance };
  }
  return perField;
}

/**
 * Validates a submission or resubmission body. Returns { ok, errors, value }. Error messages
 * name keys and rules only, never a submitted value.
 */
export function validateSubmissionBody(body, { forms = GOVERNMENT_FORMS, resubmitOf = null } = {}) {
  const errors = [];
  if (!isPlainObject(body)) return { ok: false, errors: ['body must be an object'], value: null };
  const allowed = resubmitOf ? RESUBMIT_KEYS : SUBMIT_KEYS;
  for (const key of Object.keys(body)) if (!allowed.has(key)) errors.push(`unknown field: ${key.slice(0, 40)}`);
  const formId = resubmitOf ? resubmitOf.formId : body.formId;
  const form = forms.find((f) => f.id === formId) || null;
  if (!form) return { ok: false, errors: [...errors, 'formId is not a known form'], value: null };
  if (body.formVersion !== form.version) errors.push('formVersion does not match the current form');
  if (!resubmitOf && (typeof body.clientSubmissionId !== 'string' || !CLIENT_ID_RE.test(body.clientSubmissionId))) errors.push('clientSubmissionId must be 16-64 letters, digits, - or _');
  const language = body.language === undefined ? 'en' : body.language;
  if (!LANGUAGES.has(language)) errors.push('language must be en, hi, bn or ta');
  const mode = resubmitOf ? 'manual' : body.mode;
  if (mode !== 'ocr' && mode !== 'manual') errors.push('mode must be ocr or manual');
  let engine = { name: 'none', version: 'none' };
  if (!resubmitOf && mode === 'ocr') {
    if (!isPlainObject(body.engine) || !ENGINE_TEXT_RE.test(String(body.engine.name || '')) || !ENGINE_TEXT_RE.test(String(body.engine.version || ''))) errors.push('engine { name, version } is required for an OCR review');
    else engine = { name: body.engine.name, version: body.engine.version };
  } else if (body.engine !== undefined) errors.push('engine is only sent with an OCR review');
  const values = validateValues(form, body.values, errors);
  const acknowledged = validateAcknowledged(form, body.acknowledged, errors);
  let perField = null;
  if (!resubmitOf) {
    if (mode !== 'ocr' && body.ocrAnalytics !== undefined) errors.push('ocrAnalytics is only sent with an OCR review');
    else perField = validateAnalytics(form, body.ocrAnalytics, errors);
  }
  let assisted = false;
  if (!resubmitOf && body.assisted !== undefined) {
    const a = body.assisted;
    if (!isPlainObject(a) || a.applicantPresent !== true || a.applicantConsent !== true || Object.keys(a).length !== 2) errors.push('assisted needs applicantPresent and applicantConsent set to true');
    else assisted = true;
  }
  if (errors.length) return { ok: false, errors: [...new Set(errors)].slice(0, 20), value: null };
  return { ok: true, errors: [], value: { form, clientSubmissionId: body.clientSubmissionId || null, language, mode, engine, values, acknowledged, perField, assisted } };
}

// ---------------------------------------------------------------------------
// Server-side replay through the core
// ---------------------------------------------------------------------------

/**
 * Rebuilds the form with the core's manual session and checks it is ready, exactly as the
 * browser session did. Returns { ok:true, values, notes, fields } or
 * { ok:false, code:'not_ready', unreviewed, unacknowledged } / { ok:false, code:'invalid_value', field }.
 */
export function replayReview(form, values, acknowledged, { nowMs = Date.now() } = {}) {
  const schema = toCoreSchema(form, 'en');
  const session = createManualSession(schema, { now: () => nowMs });
  try {
    for (const def of schema.fields) {
      try {
        session.correct(def.key, own(values, def.key) ? values[def.key] : '');
      } catch {
        return { ok: false, code: 'invalid_value', field: def.key };
      }
    }
    for (const a of acknowledged) {
      // An acknowledgement for an issue that no longer exists (the value changed) is ignored.
      try {
        session.acknowledge(a.field, a.code);
      } catch {
        /* no such issue */
      }
    }
    const readiness = session.readiness();
    if (!readiness.ready) {
      return { ok: false, code: 'not_ready', unreviewed: readiness.unreviewed, unacknowledged: readiness.unacknowledged };
    }
    const view = session.view();
    const fields = view.fields.map((f) => ({
      key: f.key,
      filled: f.displayValue !== '',
      issues: f.issues.map((i) => i.code),
      acknowledged: f.issues.filter((i) => i.acknowledged).map((i) => i.code),
    }));
    const out = session.submit();
    return { ok: true, values: out.values, notes: out.notes.map((n) => ({ id: n.id, code: n.code, fields: n.fields.slice() })), fields };
  } finally {
    session.cancel();
  }
}

/** What is stored: identity numbers and `retain: 'last4'` fields keep their last four characters only. */
export function valuesForStorage(form, values) {
  const out = {};
  for (const f of form.fields) {
    const v = own(values, f.key) ? values[f.key] : '';
    if (f.type === 'aadhaar') out[f.key] = maskForDisplay({ type: 'aadhaar' }, v);
    else if (f.retain === 'last4') out[f.key] = maskReference(v);
    else out[f.key] = v;
  }
  return out;
}

function jurisdictionOf(form, values) {
  const field = form.fields.find((f) => f.key === form.jurisdictionField);
  const value = field && own(values, field.key) ? values[field.key] : '';
  return field && Array.isArray(field.options) && field.options.includes(value) ? value : 'unassigned';
}

// ---------------------------------------------------------------------------
// Views (what each audience may see)
// ---------------------------------------------------------------------------

export const trackingReference = (submissionId) => `FRV-${String(submissionId).slice(4, 14).toUpperCase()}`;

function handoffView(h) {
  return h ? { workflowId: h.workflowId, route: h.route, serviceId: h.serviceId, status: h.status, code: h.code, summary: copy(h.summary), tracking: copy(h.tracking) } : null;
}

/** For the applicant (and for staff): value-free metadata. */
export function submissionView(record) {
  return {
    submissionId: record.submissionId,
    reference: trackingReference(record.submissionId),
    formId: record.formId,
    formVersion: record.formVersion,
    workflowId: record.workflowId,
    status: record.status,
    revision: record.revision,
    mode: record.mode,
    assisted: record.assisted,
    language: record.language,
    fieldSummary: copy(record.fieldSummary),
    crossNotes: copy(record.crossNotes),
    handoff: handoffView(record.handoff),
    actionRequest: copy(record.actionRequest),
    history: (record.history || []).map((h) => ({ status: h.status, atMs: h.atMs, by: h.by })),
    submittedAtMs: record.submittedAtMs,
    updatedAtMs: record.updatedAtMs,
    expiresAtMs: record.expiresAtMs,
    valuesErased: record.sealed === null,
  };
}

/** For staff: adds jurisdiction, engine and the value-free per-field analytics. */
export function staffSubmissionView(record) {
  return { ...submissionView(record), jurisdiction: record.jurisdiction, engine: copy(record.engine), analytics: copy(record.analytics) };
}

/** For a receipt-code holder: status only. */
export function receiptView(record) {
  return {
    reference: trackingReference(record.submissionId),
    formId: record.formId,
    status: record.status,
    actionRequest: copy(record.actionRequest),
    updatedAtMs: record.updatedAtMs,
    expiresAtMs: record.expiresAtMs,
    valuesErased: record.sealed === null,
  };
}

// ---------------------------------------------------------------------------
// The workflow
// ---------------------------------------------------------------------------

/**
 * createFormOcrReviewWorkflow({ store, sealer, keyedHash, randomBytes, nowMs, retentionDays, forms })
 *   store       see formOcrReviewMemoryStore.js for the interface
 *   sealer      { mode, seal(obj, aad) -> sealed, open(sealed, aad) -> obj }
 *   keyedHash   (purpose, input) -> hex string (HMAC on the server)
 *   randomBytes (n) -> Uint8Array
 */
export function createFormOcrReviewWorkflow({
  store,
  sealer,
  keyedHash,
  randomBytes,
  nowMs = () => Date.now(),
  retentionDays = DEFAULT_RETENTION_DAYS,
  forms = GOVERNMENT_FORMS,
} = {}) {
  if (!store || !sealer || typeof keyedHash !== 'function' || typeof randomBytes !== 'function') throw new Error('store, sealer, keyedHash and randomBytes are required');
  const retentionMs = clampRetentionDays(retentionDays) * DAY_MS;
  const formById = (id) => forms.find((f) => f.id === id) || null;
  const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
  const expired = (record, at) => record.expiresAtMs <= at;
  const actorTag = (actor) => (actor.role === 'citizen' ? { actorRole: 'applicant' } : { actorRole: actor.role, actorRef: actor.ref });

  function permissionsOf(actor) {
    return [...(PERMISSIONS[actor.role] || [])];
  }

  async function deleteExpired(record, reason) {
    await store.runInTransaction(async (tx) => {
      const current = await tx.getSubmission(record.submissionId);
      if (!current) return;
      tx.deleteSubmission(record.submissionId);
      tx.appendAudit({ type: reason, atMs: nowMs(), submissionId: record.submissionId, formId: record.formId, jurisdictionKey: record.jurisdictionKey, status: current.status });
    });
  }

  /** Retention enforcement: deletes submissions past their deadline, oldest first. */
  async function purgeExpiredNow(limit) {
    const due = await store.listExpired(nowMs(), { limit });
    for (const record of due) await deleteExpired(record, 'purged_expired');
    return due.length;
  }

  async function lazyPurge() {
    try {
      await purgeExpiredNow(LAZY_PURGE_LIMIT);
    } catch {
      // Retention is also enforced on every read and by the purge endpoint; a failed sweep is retried next time.
    }
  }

  /** A record that is past its deadline is treated as gone (and deleted) even before a sweep. */
  async function loadLive(id) {
    if (typeof id !== 'string' || !SUBMISSION_ID_RE.test(id)) return null;
    const record = await store.getSubmission(id);
    if (!record) return null;
    if (expired(record, nowMs())) {
      await deleteExpired(record, 'purged_expired');
      return null;
    }
    return record;
  }

  function buildRecordParts(form, replay, handoff, submissionId) {
    const stored = valuesForStorage(form, replay.values);
    return {
      fieldSummary: replay.fields,
      crossNotes: replay.notes,
      handoff: {
        version: handoff.version || null,
        workflowId: handoff.workflowId,
        route: handoff.route || null,
        serviceId: handoff.serviceId || null,
        status: handoff.status,
        code: handoff.code || null,
        summary: copy(handoff.summary) || {},
        tracking: copy(handoff.tracking) || null,
      },
      sealed: sealer.seal({ values: stored, handoffDetail: handoff.detail || null }, submissionId),
    };
  }

  async function submit(actor, body) {
    if (!can(actor, 'submit')) return fail('forbidden');
    const v = validateSubmissionBody(body, { forms });
    if (!v.ok) return fail('invalid_submission', { errors: v.errors });
    const input = v.value;
    if (input.assisted && !can(actor, 'submit_assisted')) return fail('forbidden');
    const submissionId = `fsr-${keyedHash('submission', `${actor.ref}:${input.clientSubmissionId}`).slice(0, 24)}`;

    const prior = await store.getSubmission(submissionId);
    if (prior && !expired(prior, nowMs())) return { ok: true, duplicate: true, submission: submissionView(prior), trackingReference: trackingReference(submissionId), receiptCode: null };

    const at = nowMs();
    const replay = replayReview(input.form, input.values, input.acknowledged, { nowMs: at });
    if (!replay.ok) return fail(replay.code, replay.code === 'not_ready' ? { unreviewed: replay.unreviewed, unacknowledged: replay.unacknowledged } : { field: replay.field });
    const handoff = buildWorkflowHandoff(input.form, replay.values, { nowMs: at });
    const jurisdiction = jurisdictionOf(input.form, replay.values);
    const receiptCode = input.assisted ? receiptCodeFromBytes(randomBytes(12)) : null;
    const record = {
      schemaVersion: RECORD_SCHEMA_VERSION,
      workflowVersion: WORKFLOW_VERSION,
      coreServiceVersion: SERVICE_VERSION,
      submissionId,
      formId: input.form.id,
      formVersion: input.form.version,
      workflowId: handoff.workflowId,
      jurisdiction,
      jurisdictionKey: jurisdictionKey(jurisdiction),
      status: 'submitted',
      revision: 1,
      mode: input.mode,
      engine: input.engine,
      language: input.language,
      assisted: input.assisted,
      ownerRef: input.assisted ? null : actor.ref,
      assistedByRef: input.assisted ? actor.ref : null,
      receiptHash: receiptCode ? keyedHash('receipt', receiptCode) : null,
      ...buildRecordParts(input.form, replay, handoff, submissionId),
      analytics: input.perField
        ? { schemaId: input.form.id, schemaVersion: input.form.version, engineName: input.engine.name, engineVersion: input.engine.version, mode: 'ocr', perField: input.perField, totals: { shown: Object.keys(input.perField).length, corrected: Object.values(input.perField).reduce((s, p) => s + p.corrected, 0) } }
        : null,
      actionRequest: null,
      history: [{ status: 'submitted', atMs: at, by: input.assisted ? 'assistant' : 'applicant' }],
      submittedAtMs: at,
      updatedAtMs: at,
      expiresAtMs: at + retentionMs,
      valuesErasedAtMs: null,
    };

    const result = await store.runInTransaction(async (tx) => {
      const existing = await tx.getSubmission(submissionId);
      if (existing && !expired(existing, at)) return { duplicate: true, record: existing };
      tx.putSubmission(record);
      tx.appendAudit({
        type: 'submitted', atMs: at, submissionId, formId: record.formId, workflowId: record.workflowId, jurisdictionKey: record.jurisdictionKey,
        ...actorTag(actor), status: 'submitted', mode: record.mode, assisted: record.assisted, revision: 1, handoffStatus: record.handoff.status,
        count: replay.fields.filter((f) => f.acknowledged.length).length,
      });
      return { duplicate: false, record };
    });
    return {
      ok: true,
      duplicate: result.duplicate,
      submission: submissionView(result.record),
      trackingReference: trackingReference(submissionId),
      receiptCode: result.duplicate ? null : receiptCode,
    };
  }

  async function listOwn(actor) {
    if (!can(actor, 'list_own')) return fail('forbidden');
    await lazyPurge();
    const at = nowMs();
    const rows = await store.listByOwner(actor.ref, { limit: LIST_LIMIT });
    return { ok: true, submissions: rows.filter((r) => !expired(r, at)).map(submissionView) };
  }

  async function ownRecord(actor, id) {
    if (!can(actor, 'list_own')) return { error: fail('forbidden') };
    const record = await loadLive(id);
    // Someone else's submission looks the same as a missing one.
    if (!record || record.ownerRef !== actor.ref) return { error: fail('not_found') };
    return { record };
  }

  async function getOwn(actor, id) {
    const { record, error } = await ownRecord(actor, id);
    return error || { ok: true, submission: submissionView(record) };
  }

  async function readValues(record, actor, type) {
    if (record.sealed === null) return fail('values_erased');
    let opened;
    try {
      opened = sealer.open(record.sealed, record.submissionId);
    } catch {
      // Wrong key, or the sealed data was changed: never return a partial or forged value.
      return fail('values_unreadable');
    }
    await store.runInTransaction(async (tx) => {
      tx.appendAudit({ type, atMs: nowMs(), submissionId: record.submissionId, formId: record.formId, jurisdictionKey: record.jurisdictionKey, ...actorTag(actor), status: record.status });
    });
    return { ok: true, submissionId: record.submissionId, formId: record.formId, values: opened.values, handoffDetail: opened.handoffDetail || null };
  }

  async function ownValues(actor, id) {
    const { record, error } = await ownRecord(actor, id);
    return error || readValues(record, actor, 'values_viewed');
  }

  async function resubmit(actor, id, body) {
    const { record, error } = await ownRecord(actor, id);
    if (error) return error;
    if (record.status !== 'action_required') return fail('bad_state');
    const form = formById(record.formId);
    const v = validateSubmissionBody(body, { forms, resubmitOf: record });
    if (!v.ok) return fail('invalid_submission', { errors: v.errors });
    const at = nowMs();
    const replay = replayReview(form, v.value.values, v.value.acknowledged, { nowMs: at });
    if (!replay.ok) return fail(replay.code, replay.code === 'not_ready' ? { unreviewed: replay.unreviewed, unacknowledged: replay.unacknowledged } : { field: replay.field });
    const handoff = buildWorkflowHandoff(form, replay.values, { nowMs: at });
    const jurisdiction = jurisdictionOf(form, replay.values);
    return store.runInTransaction(async (tx) => {
      const current = await tx.getSubmission(record.submissionId);
      if (!current || current.status !== 'action_required') return fail('bad_state');
      const next = {
        ...current,
        ...buildRecordParts(form, replay, handoff, current.submissionId),
        workflowId: handoff.workflowId,
        jurisdiction,
        jurisdictionKey: jurisdictionKey(jurisdiction),
        language: v.value.language,
        status: 'submitted',
        revision: current.revision + 1,
        actionRequest: null,
        history: [...current.history, { status: 'submitted', atMs: at, by: 'applicant' }].slice(-MAX_HISTORY),
        updatedAtMs: at,
        expiresAtMs: at + retentionMs,
        valuesErasedAtMs: null,
      };
      tx.putSubmission(next);
      tx.appendAudit({
        type: 'resubmitted', atMs: at, submissionId: next.submissionId, formId: next.formId, workflowId: next.workflowId, jurisdictionKey: next.jurisdictionKey,
        ...actorTag(actor), status: 'submitted', fromStatus: 'action_required', revision: next.revision, handoffStatus: next.handoff.status,
      });
      return { ok: true, submission: submissionView(next) };
    });
  }

  async function removeRecord(record, actor, type) {
    await store.runInTransaction(async (tx) => {
      const current = await tx.getSubmission(record.submissionId);
      if (!current) return;
      tx.deleteSubmission(record.submissionId);
      tx.appendAudit({ type, atMs: nowMs(), submissionId: record.submissionId, formId: record.formId, jurisdictionKey: record.jurisdictionKey, ...(actor ? actorTag(actor) : { actorRole: 'receipt_holder' }), fromStatus: current.status });
    });
    return { ok: true, deleted: true };
  }

  /** The applicant deletes the whole submission at any time: values, hand-off and status. */
  async function deleteOwn(actor, id) {
    const { record, error } = await ownRecord(actor, id);
    return error || removeRecord(record, actor, 'deleted_by_applicant');
  }

  async function staffRecord(actor, id, action) {
    if (!can(actor, action)) return { error: fail('forbidden') };
    const record = await loadLive(id);
    if (!record) return { error: fail('not_found') };
    if (!inJurisdiction(actor, record.jurisdictionKey)) return { error: fail('wrong_jurisdiction') };
    return { record };
  }

  async function listQueue(actor, query = {}) {
    if (!can(actor, 'list_queue')) return fail('forbidden');
    if (!actor.jurisdiction) return fail('jurisdiction_required');
    const status = query.status === undefined || query.status === '' ? null : query.status;
    if (status !== null && !SUBMISSION_STATUSES.includes(status)) return fail('invalid_query');
    await lazyPurge();
    const at = nowMs();
    const rows = await store.listQueue({ jurisdictionKey: actor.jurisdiction === '*' ? null : jurisdictionKey(actor.jurisdiction), status, limit: LIST_LIMIT });
    return { ok: true, submissions: rows.filter((r) => !expired(r, at)).map(staffSubmissionView) };
  }

  async function getForStaff(actor, id) {
    const { record, error } = await staffRecord(actor, id, 'list_queue');
    return error || { ok: true, submission: staffSubmissionView(record) };
  }

  async function staffValues(actor, id) {
    const { record, error } = await staffRecord(actor, id, 'view_values');
    return error || readValues(record, actor, 'values_viewed');
  }

  function validateStatusBody(form, body) {
    if (!isPlainObject(body) || Object.keys(body).some((k) => !STATUS_KEYS.has(k))) return { error: 'status, reasonCode and fields only' };
    if (!SUBMISSION_STATUSES.includes(body.status) || body.status === 'submitted') return { error: 'status must be in_review, action_required or completed' };
    if (body.status === 'action_required') {
      if (!ACTION_REASON_CODES.includes(body.reasonCode)) return { error: `reasonCode must be one of ${ACTION_REASON_CODES.join(', ')}` };
      const keys = new Set(form.fields.map((f) => f.key));
      if (!Array.isArray(body.fields) || body.fields.length < 1 || body.fields.length > form.fields.length || body.fields.some((k) => !keys.has(k))) return { error: 'fields must list the form fields to correct' };
      return { value: { status: body.status, reasonCode: body.reasonCode, fields: [...new Set(body.fields)] } };
    }
    if (body.reasonCode !== undefined || body.fields !== undefined) return { error: 'reasonCode and fields are only sent with action_required' };
    return { value: { status: body.status } };
  }

  async function setStatus(actor, id, body) {
    const { record, error } = await staffRecord(actor, id, 'set_status');
    if (error) return error;
    const form = formById(record.formId);
    const check = validateStatusBody(form, body);
    if (check.error) return fail('invalid_status', { errors: [check.error] });
    const change = check.value;
    return store.runInTransaction(async (tx) => {
      const current = await tx.getSubmission(record.submissionId);
      if (!current) return fail('not_found');
      if (!(STAFF_STATUS_TRANSITIONS[current.status] || []).includes(change.status)) return fail('bad_state');
      const at = nowMs();
      const next = {
        ...current,
        status: change.status,
        actionRequest: change.status === 'action_required' ? { reasonCode: change.reasonCode, fields: change.fields, requestedAtMs: at } : null,
        history: [...current.history, { status: change.status, atMs: at, by: actor.role }].slice(-MAX_HISTORY),
        updatedAtMs: at,
      };
      if (change.status === 'completed') {
        // Done with the form: the values are not needed any more and are erased now.
        next.sealed = null;
        next.valuesErasedAtMs = at;
      }
      tx.putSubmission(next);
      tx.appendAudit({
        type: change.status === 'completed' ? 'completed_values_erased' : 'status_changed', atMs: at, submissionId: next.submissionId, formId: next.formId, jurisdictionKey: next.jurisdictionKey,
        ...actorTag(actor), status: change.status, fromStatus: current.status, ...(change.reasonCode ? { reasonCode: change.reasonCode, fields: change.fields } : {}),
      });
      return { ok: true, submission: staffSubmissionView(next) };
    });
  }

  async function receiptRecord(code) {
    const normalized = normalizeReceiptCode(code);
    if (!normalized) return null;
    const found = await store.findByReceiptHash(keyedHash('receipt', normalized));
    if (!found) return null;
    return loadLive(found.submissionId);
  }

  async function receiptStatus(code) {
    const record = await receiptRecord(code);
    return record ? { ok: true, submission: receiptView(record) } : fail('not_found');
  }

  async function receiptDelete(code) {
    const record = await receiptRecord(code);
    return record ? removeRecord(record, null, 'deleted_by_receipt_holder') : fail('not_found');
  }

  async function auditLog(actor, query = {}) {
    if (!can(actor, 'audit_log')) return fail('forbidden');
    const limit = Math.min(200, Math.max(1, Number.parseInt(query.limit, 10) || 100));
    const entries = await store.listAudit({ limit });
    return { ok: true, entries, chain: verifyAuditEntries(entries) };
  }

  async function analytics(actor, { minCount = 5 } = {}) {
    if (!can(actor, 'analytics')) return fail('forbidden');
    if (!actor.jurisdiction) return fail('jurisdiction_required');
    const rows = await store.listQueue({ jurisdictionKey: actor.jurisdiction === '*' ? null : jurisdictionKey(actor.jurisdiction), status: null, limit: 500 });
    const byStatus = Object.fromEntries(SUBMISSION_STATUSES.map((s) => [s, 0]));
    const byMode = { ocr: 0, manual: 0 };
    const byHandoff = { prepared: 0, needs_staff: 0 };
    for (const r of rows) {
      byStatus[r.status] = (byStatus[r.status] || 0) + 1;
      byMode[r.mode] = (byMode[r.mode] || 0) + 1;
      byHandoff[r.handoff.status] = (byHandoff[r.handoff.status] || 0) + 1;
    }
    const corrections = aggregateAnalytics(rows.map((r) => r.analytics).filter(Boolean), { minCount });
    return { ok: true, total: rows.length, byStatus, byMode, byHandoff, corrections, minCount };
  }

  async function purgeExpired(actor, { limit = PURGE_LIMIT } = {}) {
    if (!can(actor, 'purge')) return fail('forbidden');
    const purged = await purgeExpiredNow(Math.min(PURGE_LIMIT, Math.max(1, limit)));
    return { ok: true, purged };
  }

  async function whoami(actor) {
    return {
      ok: true,
      actor: { ref: actor.ref, role: actor.role, jurisdiction: actor.jurisdiction || '' },
      permissions: permissionsOf(actor),
      retentionDays: retentionMs / DAY_MS,
      storage: store.mode,
      sealing: sealer.mode,
    };
  }

  return {
    retentionDays: retentionMs / DAY_MS,
    whoami,
    submit,
    listOwn,
    getOwn,
    ownValues,
    resubmit,
    deleteOwn,
    listQueue,
    getForStaff,
    staffValues,
    setStatus,
    receiptStatus,
    receiptDelete,
    auditLog,
    analytics,
    purgeExpired,
  };
}
