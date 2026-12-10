/**
 * src/services/handwrittenIntakeWorkflow.js
 *
 * Handwritten application intake at civic counters: the rules shared by the staff page,
 * the in-browser demo and the API (#2756). It builds on the counter intake core merged in
 * #2901 (src/services/handwrittenCounterIntakeService.js) and does not repeat it:
 *  - the counter record, per-field staff verification, uncertainty reasons, post-processing,
 *    the audit chain and the offline queue all come from that service;
 *  - this file adds the form layouts' link to the counter journey (#843), the payload that
 *    is queued and sent, the server-side checks of that payload, roles, office scope,
 *    idempotent storage of received records, deletion and retention.
 *
 * Server-side checks repeat the safeguards of the core instead of trusting the device:
 *  - every field of the layout must have a `verified` event in the record's own hash-chained
 *    audit log after its last edit (checked with the core's verifyAuditLog);
 *  - the audit log and analytics may only hold the core's value-free keys;
 *  - the non-eligibility disclaimer must be present. Nothing here decides eligibility.
 *
 * Pure: no network, no storage, no clock (injected). Storage is a store object with the
 * interface of handwrittenIntakeMemoryStore.js.
 */
import {
  DEFAULT_CONFIG,
  DISCLAIMER,
  SERVICE_VERSION,
  STAFF_ROLES,
  SUPPORTED_SCRIPTS,
  sha256Hex,
  toAsciiDigits,
  verifyAuditLog,
} from './handwrittenCounterIntakeService.js';
import { HANDWRITTEN_INTAKE_FORMS, INTAKE_FORMS_VERSION } from '../data/handwrittenIntakeForms.js';
import { getCounterJourneyById, getJourneyOffice } from '../data/civicCounterJourneyData.js';

export const INTAKE_WORKFLOW_VERSION = 'handwritten-intake/1';
/** Client-generated record id; also the idempotency key of the submission. */
export const INTAKE_ID_RE = /^hci-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const DEFAULT_RETENTION_DAYS = 90;
export const MAX_SUBMISSION_CHARS = 64 * 1024;
export const MAX_AUDIT_EVENTS = 400;
export const DELETE_REASONS = Object.freeze(['entered_in_error', 'duplicate_paper_form', 'applicant_request']);
export const FORM_SCRIPTS = SUPPORTED_SCRIPTS;

export const ROLE_PERMISSIONS = Object.freeze({
  counter_staff: Object.freeze(['submit', 'view_status']),
  supervisor: Object.freeze(['submit', 'view_status', 'list', 'delete', 'run_retention', 'view_audit', 'wipe_device']),
});

/** Codes after which sending the same payload again cannot succeed. */
export const PERMANENT_SUBMIT_CODES = Object.freeze([
  'invalid_record', 'unknown_form', 'not_verified', 'audit_invalid', 'identity_number_rejected',
  'idempotency_conflict', 'wrong_office', 'office_required', 'staff_role_required', 'forbidden',
  'payload_mismatch', 'unseal_failed', 'invalid_body', 'body_too_large',
]);

const STAFF_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const OFFICE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RECORD_KEYS = ['schemaId', 'schemaVersion', 'values', 'verifiedBy', 'disclaimer', 'serviceVersion', 'engine', 'analytics', 'context', 'audit'];
const CONTEXT_KEYS = ['journeyId', 'counterId', 'officeId', 'formScript', 'formsVersion'];
const AUDIT_KEYS = new Set(['seq', 'at', 'type', 'serviceVersion', 'schemaId', 'schemaVersion', 'mode', 'engineName', 'engineVersion', 'preprocessVersion', 'dropped', 'field', 'staffId', 'band', 'script', 'distance', 'corrected', 'action', 'prevHash', 'hash']);
const AUDIT_TYPES = new Set(['record_started', 'edited', 'verified', 'denied', 'completed']);
const BANDS = ['high', 'medium', 'low', 'none'];
const DISTANCES = ['none', 'small', 'medium', 'large'];
const ZERO_HASH = '0'.repeat(64);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sameKeys = (obj, keys) => isPlainObject(obj) && Object.keys(obj).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(obj, k));
const shortString = (v, max = 40) => typeof v === 'string' && v.length >= 1 && v.length <= max;

// ---------------------------------------------------------------------------
// Roles and office scope (from Clerk publicMetadata on the server only)
// ---------------------------------------------------------------------------

/** `counter_staff` or `supervisor` from publicMetadata.counterIntakeRole; an app admin without one is a supervisor. */
export function resolveIntakeRole(publicMetadata, appRole) {
  const raw = typeof publicMetadata?.counterIntakeRole === 'string' ? publicMetadata.counterIntakeRole.trim().toLowerCase() : '';
  if (STAFF_ROLES.includes(raw)) return raw;
  return appRole === 'admin' ? 'supervisor' : null;
}

/** Office id from publicMetadata.counterOfficeId. An app admin without one covers every office ('*'). */
export function resolveIntakeOffice(publicMetadata, appRole) {
  const raw = typeof publicMetadata?.counterOfficeId === 'string' ? publicMetadata.counterOfficeId.trim() : '';
  if (raw && raw.length <= 64 && OFFICE_RE.test(raw)) return raw;
  return appRole === 'admin' ? '*' : '';
}

export const officeAllows = (actorOffice, officeId) => Boolean(actorOffice) && (actorOffice === '*' || actorOffice === officeId);
export const canIntake = (actor, permission) => Boolean(actor && ROLE_PERMISSIONS[actor.role] && ROLE_PERMISSIONS[actor.role].includes(permission));

// ---------------------------------------------------------------------------
// Form layouts and the counter journey
// ---------------------------------------------------------------------------

/** A layout with its counter journey step and office resolved from civicCounterJourneyData.js. */
export function describeIntakeForm(form) {
  const journey = form ? getCounterJourneyById(form.journeyId) : null;
  const counter = journey ? journey.counters.find((c) => c.id === form.counterId) || null : null;
  const office = journey ? getJourneyOffice(journey.officeId) : null;
  if (!form || !journey || !counter || !office) return null;
  return {
    id: form.id,
    version: form.version,
    title: form.title,
    serviceId: journey.serviceId,
    journeyId: journey.id,
    journeyTitle: journey.title,
    counterId: counter.id,
    counterOrder: counter.order,
    counterTitle: counter.title,
    counterPurpose: counter.purpose,
    officeId: office.id,
    officeName: office.name,
    fields: form.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, followsFormScript: Boolean(f.followsFormScript) })),
  };
}

/** Layouts the given office can use ('*' for all). Layouts whose journey is missing are left out. */
export function listIntakeForms({ officeId = '*', journeyId = null } = {}, forms = HANDWRITTEN_INTAKE_FORMS) {
  return forms
    .map(describeIntakeForm)
    .filter((f) => f && officeAllows(officeId, f.officeId) && (!journeyId || f.journeyId === journeyId));
}

/**
 * The core's record schema for a layout. Free-text fields written in the language of the
 * paper form expect the script staff chose, so the core can flag `unexpected_script`.
 */
export function buildCounterSchema(form, { formScript = null } = {}) {
  const expected = SUPPORTED_SCRIPTS.includes(formScript) ? formScript : undefined;
  return {
    id: form.id,
    version: form.version,
    fields: form.fields.map((f) => ({ key: f.key, label: f.label, type: f.type, ...(f.followsFormScript && expected ? { expectedScript: expected } : {}) })),
  };
}

// ---------------------------------------------------------------------------
// Value checks
// ---------------------------------------------------------------------------

const AADHAAR_LIKE = /(?:^|\D)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?:\D|$)/;
const PAN_LIKE = /(?:^|[^A-Za-z0-9])[A-Za-z]{5}\d{4}[A-Za-z](?:[^A-Za-z0-9]|$)/;

/** True when text looks like an Aadhaar or PAN number (native digits included). */
export function looksLikeIdentityNumber(text) {
  const s = toAsciiDigits(String(text ?? ''));
  return AADHAAR_LIKE.test(s) || PAN_LIKE.test(s);
}

/** Field keys whose value looks like an identity number. Phone fields are skipped (+91 numbers have 12 digits). */
export function findIdentityNumberFields(form, values) {
  return form.fields.filter((f) => f.type !== 'phone' && looksLikeIdentityNumber(values?.[f.key])).map((f) => f.key);
}

function hasControlChars(str) {
  for (const ch of str) {
    const code = ch.codePointAt(0);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x200b || code === 0x200e || code === 0x200f || (code >= 0x2028 && code <= 0x202e) || code === 0xfeff) return true;
  }
  return false;
}

/** JSON with object keys sorted, so the same payload always hashes the same. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export const payloadHash = (record) => sha256Hex(canonicalJson(record));

// ---------------------------------------------------------------------------
// Payload: built on the device, checked again by the API
// ---------------------------------------------------------------------------

/**
 * The payload to queue after `record.complete(staff)`: the core's completed result, the
 * counter context and the record's value-free audit log.
 */
export function buildIntakePayload({ completed, auditLog, form, formScript = null }) {
  const described = describeIntakeForm(form);
  if (!described) throw new Error('unknown form layout');
  return {
    ...completed,
    context: {
      journeyId: described.journeyId,
      counterId: described.counterId,
      officeId: described.officeId,
      formScript: SUPPORTED_SCRIPTS.includes(formScript) ? formScript : 'unknown',
      formsVersion: INTAKE_FORMS_VERSION,
    },
    audit: auditLog,
  };
}

function checkAnalytics(analytics, record, form, errors) {
  if (!isPlainObject(analytics) || !sameKeys(analytics, ['schemaId', 'engineName', 'engineVersion', 'perField', 'totals'])) {
    errors.push('analytics');
    return;
  }
  if (analytics.schemaId !== record.schemaId || !shortString(analytics.engineName) || !shortString(analytics.engineVersion)) errors.push('analytics');
  const keys = new Set(form.fields.map((f) => f.key));
  if (!isPlainObject(analytics.perField) || Object.keys(analytics.perField).length > keys.size) errors.push('analytics.perField');
  else {
    for (const [key, p] of Object.entries(analytics.perField)) {
      const ok = keys.has(key) && sameKeys(p, ['band', 'script', 'corrected', 'distance']) && BANDS.includes(p.band) &&
        (p.script === 'unknown' || SUPPORTED_SCRIPTS.includes(p.script)) && (p.corrected === 0 || p.corrected === 1) && DISTANCES.includes(p.distance);
      if (!ok) errors.push('analytics.perField');
    }
  }
  const t = analytics.totals;
  if (!sameKeys(t, ['shown', 'corrected']) || !Number.isInteger(t.shown) || !Number.isInteger(t.corrected) || t.shown < 0 || t.corrected < 0 || t.corrected > t.shown || t.shown > keys.size) errors.push('analytics.totals');
}

/** Audit log shape: only the core's value-free keys, short values, a valid hash chain from the start. */
function checkAudit(audit, record, form) {
  if (!Array.isArray(audit) || audit.length < 2 || audit.length > MAX_AUDIT_EVENTS) return false;
  const keys = new Set(form.fields.map((f) => f.key));
  for (const e of audit) {
    if (!isPlainObject(e) || !AUDIT_TYPES.has(e.type) || e.schemaId !== record.schemaId || e.schemaVersion !== record.schemaVersion) return false;
    for (const [k, v] of Object.entries(e)) {
      if (!AUDIT_KEYS.has(k)) return false;
      const okValue = v === null || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 64);
      if (!okValue) return false;
    }
    if (e.field !== undefined && !keys.has(e.field)) return false;
    if (e.staffId !== undefined && !(typeof e.staffId === 'string' && STAFF_ID_RE.test(e.staffId))) return false;
  }
  if (audit[0].type !== 'record_started' || audit[0].prevHash !== ZERO_HASH || audit[audit.length - 1].type !== 'completed') return false;
  return verifyAuditLog(audit).ok;
}

/** Fields without a `verified` event after their last edit and before completion. */
export function unverifiedFieldsFromAudit(audit, form) {
  const completedAt = audit.findIndex((e) => e.type === 'completed');
  const end = completedAt === -1 ? audit.length : completedAt;
  return form.fields.map((f) => f.key).filter((key) => {
    let lastEdit = -1;
    let lastVerify = -1;
    for (let i = 0; i < end; i += 1) {
      if (audit[i].field !== key) continue;
      if (audit[i].type === 'edited') lastEdit = i;
      if (audit[i].type === 'verified') lastVerify = i;
    }
    return !(lastVerify > lastEdit);
  });
}

/**
 * Check a queued payload as the API receives it. Returns
 * { ok: true, form, described, fieldCount, verifierCount, auditHead, auditEventCount }
 * or { ok: false, code, errors } where errors hold field keys and shape names, never values.
 */
export function validateIntakeRecord(record, { forms = HANDWRITTEN_INTAKE_FORMS } = {}) {
  const fail = (code, errors = []) => ({ ok: false, code, errors: errors.slice(0, 20) });
  if (!sameKeys(record, RECORD_KEYS)) return fail('invalid_record', ['record']);
  const form = forms.find((f) => f.id === record.schemaId);
  const described = form ? describeIntakeForm(form) : null;
  if (!form || !described) return fail('unknown_form', ['schemaId']);
  const errors = [];
  if (record.schemaVersion !== form.version) errors.push('schemaVersion');
  if (record.disclaimer !== DISCLAIMER) errors.push('disclaimer');
  if (record.serviceVersion !== SERVICE_VERSION) errors.push('serviceVersion');
  const fieldKeys = form.fields.map((f) => f.key);
  if (!sameKeys(record.values, fieldKeys)) errors.push('values');
  else {
    for (const key of fieldKeys) {
      const v = record.values[key];
      if (typeof v !== 'string' || v.length > DEFAULT_CONFIG.maxValueLength || hasControlChars(v)) errors.push(`values.${key}`);
    }
  }
  const vb = record.verifiedBy;
  if (!Array.isArray(vb) || vb.length < 1 || vb.length > 10 || !vb.every((id) => typeof id === 'string' && STAFF_ID_RE.test(id))) errors.push('verifiedBy');
  if (!sameKeys(record.engine, ['name', 'version']) || !shortString(record.engine.name) || !shortString(record.engine.version)) errors.push('engine');
  checkAnalytics(record.analytics, record, form, errors);
  const c = record.context;
  if (!sameKeys(c, CONTEXT_KEYS) || c.journeyId !== described.journeyId || c.counterId !== described.counterId || c.officeId !== described.officeId ||
    !(c.formScript === 'unknown' || SUPPORTED_SCRIPTS.includes(c.formScript)) || !shortString(c.formsVersion)) errors.push('context');
  if (errors.length) return fail('invalid_record', errors);
  if (!checkAudit(record.audit, record, form)) return fail('audit_invalid', ['audit']);
  const unverified = unverifiedFieldsFromAudit(record.audit, form);
  if (unverified.length) return fail('not_verified', unverified);
  const identity = findIdentityNumberFields(form, record.values);
  if (identity.length) return fail('identity_number_rejected', identity);
  return {
    ok: true,
    form,
    described,
    fieldCount: fieldKeys.length,
    verifierCount: vb.length,
    auditHead: record.audit[record.audit.length - 1].hash,
    auditEventCount: record.audit.length,
  };
}

// ---------------------------------------------------------------------------
// Server audit chain (value-free, canonical JSON so stored key order does not matter)
// ---------------------------------------------------------------------------

export function chainIntakeAudit(head, fields) {
  const body = { ...fields, seq: head ? head.seq + 1 : 1, prevHash: head ? head.hash : ZERO_HASH };
  return { ...body, hash: sha256Hex(canonicalJson(body)) };
}

/** Check a window of entries, oldest first: each hash, and each link to the entry before. */
export function verifyIntakeAuditChain(entries) {
  for (let i = 0; i < entries.length; i += 1) {
    const { hash, ...body } = entries[i];
    if (sha256Hex(canonicalJson(body)) !== hash) return { ok: false, brokenAt: i };
    if (i > 0 && body.prevHash !== entries[i - 1].hash) return { ok: false, brokenAt: i };
  }
  return { ok: true, brokenAt: null };
}

// ---------------------------------------------------------------------------
// Workflow over a store
// ---------------------------------------------------------------------------

/** What staff see about a stored record: status and counts, never the values. */
export function intakeStatusView(doc, actor = null) {
  return {
    intakeId: doc.intakeId,
    schemaId: doc.schemaId,
    schemaVersion: doc.schemaVersion,
    journeyId: doc.journeyId,
    counterId: doc.counterId,
    officeId: doc.officeId,
    formScript: doc.formScript,
    status: doc.status,
    fieldCount: doc.fieldCount,
    verifierCount: doc.verifierCount,
    auditEventCount: doc.auditEventCount,
    receivedAtMs: doc.receivedAtMs,
    retainUntilMs: doc.retainUntilMs,
    deletedAtMs: doc.deletedAtMs,
    deletedReason: doc.deletedReason,
    submittedByYou: Boolean(actor && doc.submittedByRef === actor.ref),
  };
}

const clampRetentionDays = (days) => (Number.isInteger(days) && days >= 1 && days <= 3650 ? days : DEFAULT_RETENTION_DAYS);

export function createHandwrittenIntakeWorkflow({ store, nowMs = () => Date.now(), retentionDays = DEFAULT_RETENTION_DAYS, forms = HANDWRITTEN_INTAKE_FORMS } = {}) {
  if (!store || typeof store.runInTransaction !== 'function') throw new Error('store required');
  const days = clampRetentionDays(retentionDays);
  const auditFields = (actor, type, extra = {}) => ({ type, atMs: nowMs(), actorRef: actor?.ref || 'unknown', role: actor?.role || null, ...extra });

  async function deny(actor, action, code, extra = {}) {
    await store.runInTransaction(async (tx) => {
      tx.appendAudit(auditFields(actor, 'denied', { action, code, ...extra }));
    });
    return { ok: false, code };
  }

  return {
    retentionDays: days,

    async whoami(actor) {
      return {
        ok: true,
        actor: { ref: actor.ref, role: actor.role, officeId: actor.officeId || '', permissions: [...(ROLE_PERMISSIONS[actor.role] || [])] },
        storage: store.mode || 'unknown',
        retentionDays: days,
        forms: actor.officeId ? listIntakeForms({ officeId: actor.officeId }, forms).map((f) => f.id) : [],
      };
    },

    /** Idempotent: the same intakeId and payload give the same record; a different payload is refused. */
    async submit(actor, body) {
      if (!canIntake(actor, 'submit')) return deny(actor, 'submit', 'forbidden');
      if (!actor.officeId) return { ok: false, code: 'office_required' };
      if (!isPlainObject(body) || !sameKeys(body, ['intakeId', 'record']) || typeof body.intakeId !== 'string' || !INTAKE_ID_RE.test(body.intakeId)) {
        return { ok: false, code: 'invalid_record', errors: ['intakeId'] };
      }
      const checked = validateIntakeRecord(body.record, { forms });
      if (!checked.ok) return checked;
      if (!officeAllows(actor.officeId, checked.described.officeId)) return deny(actor, 'submit', 'wrong_office', { intakeId: body.intakeId });
      const hash = payloadHash(body.record);
      const intakeId = body.intakeId;
      return store.runInTransaction(async (tx) => {
        const existing = await tx.getRecord(intakeId);
        if (existing) {
          if (existing.payloadHash !== hash) {
            tx.appendAudit(auditFields(actor, 'intake_conflict', { intakeId, officeId: existing.officeId }));
            return { ok: false, code: 'idempotency_conflict' };
          }
          tx.appendAudit(auditFields(actor, 'intake_duplicate', { intakeId, officeId: existing.officeId }));
          return { ok: true, duplicate: true, record: intakeStatusView(existing, actor) };
        }
        const receivedAtMs = nowMs();
        const retainUntilMs = receivedAtMs + days * 24 * 3600 * 1000;
        const { record } = body;
        const doc = {
          intakeId,
          schemaId: record.schemaId,
          schemaVersion: record.schemaVersion,
          formsVersion: record.context.formsVersion,
          journeyId: checked.described.journeyId,
          counterId: checked.described.counterId,
          officeId: checked.described.officeId,
          formScript: record.context.formScript,
          values: { ...record.values },
          engine: { ...record.engine },
          analytics: record.analytics,
          disclaimer: DISCLAIMER,
          serviceVersion: record.serviceVersion,
          fieldCount: checked.fieldCount,
          verifierCount: checked.verifierCount,
          auditHead: checked.auditHead,
          auditEventCount: checked.auditEventCount,
          submittedByRef: actor.ref,
          submittedRole: actor.role,
          payloadHash: hash,
          status: 'received',
          receivedAtMs,
          retainUntilMs,
          expireAt: new Date(retainUntilMs),
          deletedAtMs: null,
          deletedReason: null,
        };
        tx.putRecord(doc);
        tx.appendAudit(auditFields(actor, 'intake_received', { intakeId, officeId: doc.officeId, schemaId: doc.schemaId, fieldCount: doc.fieldCount }));
        return { ok: true, duplicate: false, record: intakeStatusView(doc, actor) };
      });
    },

    async getRecord(actor, intakeId) {
      if (!canIntake(actor, 'view_status')) return { ok: false, code: 'forbidden' };
      if (typeof intakeId !== 'string' || !INTAKE_ID_RE.test(intakeId)) return { ok: false, code: 'not_found' };
      const doc = await store.getRecord(intakeId);
      if (!doc || !officeAllows(actor.officeId, doc.officeId)) return { ok: false, code: 'not_found' };
      return { ok: true, record: intakeStatusView(doc, actor) };
    },

    async listRecords(actor, query = {}) {
      if (!canIntake(actor, 'list')) return deny(actor, 'list', 'forbidden');
      if (!actor.officeId) return { ok: false, code: 'office_required' };
      const n = Number.parseInt(query.limit, 10);
      const limit = Number.isInteger(n) && n >= 1 && n <= 100 ? n : 50;
      const items = await store.listRecords({ officeId: actor.officeId === '*' ? null : actor.officeId, limit });
      return { ok: true, items: items.map((doc) => intakeStatusView(doc, actor)) };
    },

    /** Supervisor deletes the values of one record. A value-free tombstone and an audit entry stay. */
    async deleteRecord(actor, intakeId, body = {}) {
      if (!canIntake(actor, 'delete')) return deny(actor, 'delete', 'forbidden');
      if (!isPlainObject(body) || !DELETE_REASONS.includes(body.reason)) return { ok: false, code: 'invalid_reason' };
      if (typeof intakeId !== 'string' || !INTAKE_ID_RE.test(intakeId)) return { ok: false, code: 'not_found' };
      return store.runInTransaction(async (tx) => {
        const doc = await tx.getRecord(intakeId);
        if (!doc || !officeAllows(actor.officeId, doc.officeId)) return { ok: false, code: 'not_found' };
        if (doc.status === 'deleted') return { ok: true, alreadyDeleted: true, record: intakeStatusView(doc, actor) };
        const next = { ...doc, values: null, engine: null, analytics: null, status: 'deleted', deletedAtMs: nowMs(), deletedReason: body.reason };
        tx.putRecord(next);
        tx.appendAudit(auditFields(actor, 'intake_deleted', { intakeId, officeId: doc.officeId, reason: body.reason }));
        return { ok: true, alreadyDeleted: false, record: intakeStatusView(next, actor) };
      });
    },

    /** Delete the values of records past their retention date (oldest first, at most 200 per run). */
    async runRetention(actor) {
      if (!canIntake(actor, 'run_retention')) return deny(actor, 'run_retention', 'forbidden');
      if (!actor.officeId) return { ok: false, code: 'office_required' };
      const t = nowMs();
      const expired = await store.listExpired({ officeId: actor.officeId === '*' ? null : actor.officeId, nowMs: t, limit: 200 });
      if (!expired.length) return { ok: true, purged: 0 };
      return store.runInTransaction(async (tx) => {
        const docs = [];
        for (const e of expired) docs.push(await tx.getRecord(e.intakeId));
        let purged = 0;
        for (const doc of docs) {
          if (!doc || doc.status !== 'received' || doc.retainUntilMs > t) continue;
          tx.putRecord({ ...doc, values: null, engine: null, analytics: null, status: 'deleted', deletedAtMs: t, deletedReason: 'retention' });
          purged += 1;
        }
        tx.appendAudit(auditFields(actor, 'retention_run', { officeId: actor.officeId, count: purged }));
        return { ok: true, purged };
      });
    },

    async auditLog(actor, query = {}) {
      if (!canIntake(actor, 'view_audit')) return deny(actor, 'view_audit', 'forbidden');
      const n = Number.parseInt(query.limit, 10);
      const limit = Number.isInteger(n) && n >= 1 && n <= 200 ? n : 100;
      const entries = await store.listAudit({ limit });
      const chain = verifyIntakeAuditChain(entries);
      const visible = actor.officeId === '*' ? entries : entries.filter((e) => !e.officeId || e.officeId === actor.officeId);
      return { ok: true, chain, entries: visible };
    },
  };
}
