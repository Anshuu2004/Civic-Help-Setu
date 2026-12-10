/**
 * Public-asset damage reporting and repair workflow (#2749).
 *
 * Application layer around the merged core in publicAssetDamageService.js (#2729).
 * It does not re-implement that core: validation, registry matching, duplicate
 * detection, routing, the lifecycle table, the review queue, the audit chain, the
 * media plan and the public view all come from the service. This module adds what
 * the API and the pages need on top:
 *
 *   - a strict citizen form contract (asset type chosen by hand, structured defects,
 *     no free text, no media, no personal data),
 *   - a stored record per report (service report + intake result + routing + review +
 *     repair progress + a per-report hash-chained audit trail),
 *   - staff actions: approve, correct, reject, assign a crew of the owning body,
 *     start, progress, resolve with an evidence reference, close, reopen, appeals,
 *   - citizen actions: reopen a resolved report, appeal a rejection,
 *   - in-app notifications for submission and every status change,
 *   - staff and citizen views.
 *
 * Rules kept from the service and enforced again here where the app adds a step:
 *   - Only a human reviewer or supervisor can validate, assign, resolve or close.
 *   - A report cannot be assigned or resolved before a human validated it.
 *   - Urgent reports need a supervisor for the review decision (REVIEW_ROLES).
 *   - Routing and urgency come from `routeReport` (fixed rules). An unknown owner
 *     must be chosen by staff before the report can be validated.
 *   - A crew can only be assigned when it belongs to the owning body of the route.
 *   - Free text (reasons, notes) is never stored, only its length.
 *   - No media is accepted, so there is nothing for staff to open before redaction.
 *
 * Pure and deterministic: no storage, network, clock or randomness. Callers pass
 * `now`, ids, the registry and the salt.
 */

import {
  ASSET_CLASSES,
  DEFAULT_POLICY,
  PublicAssetError,
  REVIEW_ROLES,
  RULES_VERSION,
  createAuditLog,
  createReviewQueue,
  intakeReport,
  mergeReports,
  planMediaHandling,
  routeReport,
  stableHash,
  toPublicView,
  transitionReport,
} from './publicAssetDamageService.js';

export const WORKFLOW_VERSION = 'public-asset-workflow-1.0.0';
export const RECORD_SCHEMA = 1;

/** Defects a citizen can tick for each asset type (all are service DEFECT_CODES). */
export const ASSET_TYPE_DEFECTS = Object.freeze({
  bench: Object.freeze(['broken_slat', 'missing_part', 'loose_anchor', 'sharp_edge', 'corrosion', 'graffiti', 'other']),
  bus_stop: Object.freeze(['broken_glass', 'structural_damage', 'missing_part', 'sharp_edge', 'loose_anchor', 'corrosion', 'graffiti', 'other']),
  shelter: Object.freeze(['broken_glass', 'structural_damage', 'missing_part', 'sharp_edge', 'loose_anchor', 'corrosion', 'graffiti', 'other']),
  public_fixture: Object.freeze(['missing_part', 'structural_damage', 'loose_anchor', 'sharp_edge', 'broken_glass', 'corrosion', 'graffiti', 'other']),
});

export const OWNER_BODIES = Object.freeze(Object.keys(DEFAULT_POLICY.ownerRoutes));

/** Synthetic repair crews. Each belongs to one owning body; real crews come from the owners. */
export const REPAIR_CREWS = Object.freeze([
  Object.freeze({ crewId: 'crew-mw-1', ownerBody: 'municipal_works', label: 'Municipal works crew 1' }),
  Object.freeze({ crewId: 'crew-mw-2', ownerBody: 'municipal_works', label: 'Municipal works crew 2' }),
  Object.freeze({ crewId: 'crew-ta-1', ownerBody: 'transit_authority', label: 'Transit authority stop maintenance' }),
  Object.freeze({ crewId: 'crew-wo-1', ownerBody: 'ward_office', label: 'Ward office maintenance' }),
]);

export const PROGRESS_STAGES = Object.freeze(['inspected_on_site', 'materials_ordered', 'work_started', 'awaiting_parts', 'work_completed']);

export const STAFF_ACTIONS = Object.freeze([
  'approve',
  'correct',
  'reject',
  'retriage',
  'assign',
  'unassign',
  'start',
  'progress',
  'resolve',
  'close',
  'reopen',
  'resolve_appeal',
]);
export const CITIZEN_ACTIONS = Object.freeze(['reopen', 'appeal']);
export const SUPPORTED_LOCALES = Object.freeze(['en', 'hi', 'bn', 'ta']);

const URGENCY_RANK = Object.freeze({ urgent: 0, high: 1, normal: 2, low: 3 });
const DONE_STATUSES = Object.freeze(['resolved', 'closed', 'rejected', 'duplicate_merged']);
const CLIENT_REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const EVIDENCE_REF_RE = /^[A-Za-z0-9][A-Za-z0-9 _./:#-]{2,79}$/;
const MAX_CAPTURE_AGE_MS = 30 * 86400000;
const MAX_PROGRESS_ENTRIES = 20;
const MAX_AUDIT_EVENTS = 400;
const SUBMISSION_KEYS = Object.freeze(['clientRequestId', 'assetClass', 'defects', 'location', 'locationAccuracyM', 'capturedAt', 'assetId', 'jurisdiction', 'locale']);
const REGISTRY_PICK_ACCURACY_M = 5;

/** Errors carry a stable code and an HTTP status for the API handler. */
export class WorkflowError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'WorkflowError';
    this.code = code;
    this.status = status;
  }
}

function fail(code, message, status) {
  throw new WorkflowError(code, message, status);
}

/** Drops undefined values (Firestore rejects them) and detaches the copy. */
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function toMs(value) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) fail('invalid_time', 'a valid time is required');
  return ms;
}

const iso = (ms) => new Date(ms).toISOString();

/* ------------------------------------------------------------------ personal data */

const PERSONAL_KEY_RE = /^(name|full_?name|first_?name|last_?name|phone|phone_?number|mobile|email|e_?mail|address|home_?address|aadhaar|aadhar|pan|contact|dob|date_?of_?birth|reporter_?name|vehicle_?number)$/i;
const MEDIA_KEY_RE = /^(photo|image|picture|video|media|file|attachment|face|plate)s?$/i;
const PERSONAL_VALUE_PATTERNS = Object.freeze([
  ['email', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i],
  ['phone', /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/],
  ['aadhaar', /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/],
  ['pan', /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i],
]);

/**
 * Looks for personal data or media in a request body: personal-looking keys, media
 * keys (no uploads are accepted) and personal-looking values (e-mail, Indian mobile
 * number, 12-digit ID, PAN). Id fields (keys ending in "Id") are not value-scanned.
 */
export function findPersonalData(body) {
  const violations = [];
  const walk = (value, depth, key) => {
    if (depth > 4 || violations.length > 10) return;
    if (Array.isArray(value)) {
      value.forEach((item) => walk(item, depth + 1, key));
      return;
    }
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (PERSONAL_KEY_RE.test(k)) violations.push(`personal_field:${k.slice(0, 40)}`);
        else if (MEDIA_KEY_RE.test(k)) violations.push(`media_not_accepted:${k.slice(0, 40)}`);
        else walk(v, depth + 1, k);
      }
      return;
    }
    if (typeof value === 'string' && !/id$/i.test(key || '')) {
      for (const [label, pattern] of PERSONAL_VALUE_PATTERNS) {
        if (pattern.test(value)) violations.push(`personal_value:${label}`);
      }
    }
  };
  walk(body, 0, '');
  return { ok: violations.length === 0, violations: [...new Set(violations)] };
}

/* ------------------------------------------------------------------ identities */

/** Same salted hash the service uses for `reporterHash`; lets a citizen find their own reports. */
export function reporterHashFor(actorId, salt) {
  return stableHash(`${String(salt || '')}|${String(actorId)}`);
}

/** Staff are recorded as a salted pseudonym, never by account id. */
export function staffPseudonym(actorId, salt) {
  return `staff-${stableHash(`${String(salt || '')}|staff|${String(actorId)}`)}`;
}

const CITIZEN_ACTOR = Object.freeze({ type: 'human', id: 'citizen', role: 'citizen' });

function ensureStaffActor(actor) {
  if (!actor || actor.type !== 'human' || !['reviewer', 'supervisor'].includes(actor.role) || typeof actor.id !== 'string') {
    fail('forbidden', 'a staff reviewer or supervisor is required', 403);
  }
}

/* ------------------------------------------------------------------ helpers */

/** Rebuilds the service audit log from stored events (same inputs give the same hashes). */
function replayAudit(events) {
  const log = createAuditLog();
  for (const e of events || []) log.append(e.type, e.actorId, e.subjectId, e.detail, e.at);
  return log;
}

/** True when the stored chain matches a fresh replay (detects edited or removed events). */
export function auditChainIntact(events) {
  if (!Array.isArray(events)) return false;
  try {
    const replayed = replayAudit(events).all();
    return replayed.length === events.length && replayed.every((e, i) => e.hash === events[i].hash && e.prevHash === events[i].prevHash);
  } catch {
    return false;
  }
}

/** Runs one review decision through the service review queue (human-only, role, written reason). */
function decideWithQueue(record, actor, decision, note, correction, log, nowMs) {
  let replaying = true;
  const audit = { append: (...args) => (replaying ? null : log.append(...args)) };
  const queue = createReviewQueue({ audit, now: nowMs, roles: REVIEW_ROLES });
  queue.enqueue({ subjectId: record.reportId, requiredRole: record.intake.reviewRole });
  replaying = false;
  return queue.decide(record.reportId, actor, decision, note, correction);
}

export function ownerFromRoute(route) {
  const entry = Object.entries(DEFAULT_POLICY.ownerRoutes).find(([, queue]) => queue === route);
  return entry ? entry[0] : null;
}

function pickRouting(routing) {
  return {
    urgency: routing.urgency,
    route: routing.route,
    ownerBody: ownerFromRoute(routing.route),
    slaHours: routing.slaHours,
    reasons: [...routing.reasons],
    rulesVersion: routing.rulesVersion || RULES_VERSION,
  };
}

function summariseMatch(match) {
  return {
    state: match.state,
    bestAssetId: match.best ? match.best.assetId : null,
    candidates: (match.candidates || []).map((c) => ({ assetId: c.assetId, assetClass: c.assetClass, ownerBody: c.ownerBody, distanceM: c.distanceM, score: c.score })),
    radiusM: match.radiusM,
  };
}

function currentDefects(record) {
  if (record.validated) return [...record.validated.defects];
  const r = record.report;
  return [...(r.suggestion ? r.suggestion.defects : r.citizen.defects)];
}

function currentClass(record) {
  if (record.validated) return record.validated.assetClass;
  const r = record.report;
  return (r.suggestion && r.suggestion.assetClass) || r.citizen.assetClass;
}

function checkReason(reason) {
  if (typeof reason !== 'string' || reason.trim().length < 5 || reason.length > 500) fail('note_required', 'a reason of 5 to 500 characters is required');
  return reason;
}

function checkDefects(assetClass, defects) {
  const allowed = ASSET_TYPE_DEFECTS[assetClass] || [];
  if (!Array.isArray(defects) || defects.length < 1 || defects.length > 6) return false;
  if (new Set(defects).size !== defects.length) return false;
  return defects.every((d) => allowed.includes(d));
}

function requireStatus(record, allowed) {
  if (!allowed.includes(record.report.status)) fail('invalid_transition', `cannot do this while the report is ${record.report.status}`, 409);
}

function hasHumanValidation(report) {
  return report.history.some((h) => h.event === 'validated');
}

export function isOverdue(record, now) {
  const due = record.repair && record.repair.dueAt ? Date.parse(record.repair.dueAt) : null;
  return due !== null && !DONE_STATUSES.includes(record.report.status) && toMs(now) > due;
}

/* ------------------------------------------------------------------ notifications */

function makeNotification(record, audience, type, atMs, fromStatus = null) {
  const recipientKey = audience === 'reporter' ? `reporter:${record.reporterHash || 'none'}` : `staff:${record.jurisdiction.toLowerCase()}`;
  return {
    notificationId: `${record.reportId}:${record.audit.length}:${audience}:${type}`,
    audience,
    recipientKey,
    reportId: record.reportId,
    jurisdiction: record.jurisdiction,
    type,
    status: record.report.status,
    fromStatus,
    urgency: record.routing ? record.routing.urgency : null,
    atMs,
  };
}

function statusChangeNotifications(prev, next, atMs) {
  if (prev.report.status === next.report.status) return [];
  return [makeNotification(next, 'reporter', 'status_changed', atMs, prev.report.status)];
}

/* ------------------------------------------------------------------ citizen form */

/**
 * Checks the citizen form body. The asset type is chosen by hand; defects come from
 * the fixed list for that type; the place is either a registry asset the citizen
 * picked or a GPS position with its accuracy. There is no free-text field.
 */
export function normaliseCitizenSubmission(body, { now, registry } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: ['body'] };
  const personal = findPersonalData(body);
  if (!personal.ok) return { ok: false, errors: personal.violations, personalData: true };
  const nowMs = toMs(now);
  const errors = [];
  for (const key of Object.keys(body)) if (!SUBMISSION_KEYS.includes(key)) errors.push(`unexpected_field:${key.slice(0, 40)}`);
  if (typeof body.clientRequestId !== 'string' || !CLIENT_REQUEST_ID_RE.test(body.clientRequestId)) errors.push('clientRequestId');
  const assetClass = ASSET_CLASSES.includes(body.assetClass) ? body.assetClass : null;
  if (!assetClass) errors.push('assetClass');
  if (assetClass && !checkDefects(assetClass, body.defects)) errors.push('defects');
  const capturedMs = typeof body.capturedAt === 'string' ? Date.parse(body.capturedAt) : NaN;
  if (!Number.isFinite(capturedMs) || capturedMs > nowMs + 60000 || capturedMs < nowMs - MAX_CAPTURE_AGE_MS) errors.push('capturedAt');
  if (body.locale !== undefined && !SUPPORTED_LOCALES.includes(body.locale)) errors.push('locale');

  let location = null;
  let locationAccuracyM = null;
  let jurisdiction = null;
  let assetId = null;
  if (body.assetId !== undefined && body.assetId !== null && body.assetId !== '') {
    const asset = typeof body.assetId === 'string' && registry ? registry.get(body.assetId) : null;
    if (!asset || asset.status !== 'active') errors.push('assetId');
    else if (assetClass && asset.assetClass !== assetClass) errors.push('assetId_class_mismatch');
    else {
      assetId = asset.assetId;
      location = { lat: asset.lat, lng: asset.lng };
      locationAccuracyM = REGISTRY_PICK_ACCURACY_M;
      jurisdiction = asset.jurisdiction;
    }
  } else {
    const loc = body.location;
    if (!loc || typeof loc !== 'object' || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng) || Math.abs(loc.lat) > 90 || Math.abs(loc.lng) > 180) errors.push('location');
    else location = { lat: loc.lat, lng: loc.lng };
    if (!Number.isFinite(body.locationAccuracyM) || body.locationAccuracyM < 0 || body.locationAccuracyM > 1000) errors.push('locationAccuracyM');
    else locationAccuracyM = body.locationAccuracyM;
    const known = registry ? registry.jurisdictions() : [];
    jurisdiction = known.find((j) => typeof body.jurisdiction === 'string' && j.toLowerCase() === body.jurisdiction.trim().toLowerCase()) || null;
    if (!jurisdiction) errors.push('jurisdiction');
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      clientRequestId: body.clientRequestId,
      assetClass,
      defects: [...body.defects],
      location,
      locationAccuracyM,
      capturedAt: iso(capturedMs),
      assetId,
      jurisdiction,
      locale: body.locale || 'en',
    },
  };
}

/** Fingerprint of the normalised submission, for idempotent retries. */
export function submissionFingerprint(value) {
  const { clientRequestId, ...rest } = value;
  return stableHash(JSON.stringify({ clientRequestId, rest }));
}

/* ------------------------------------------------------------------ intake */

/**
 * Runs the service intake (validate, match, duplicates, route, triage) and builds the
 * stored record. No media is accepted, so the media slot holds a hash of the report id
 * with redaction status `not_applicable`.
 */
export function createIntakeRecord(value, { reportId, reporterRef, registry, openRecords = [], now, salt, policy } = {}) {
  const nowMs = toMs(now);
  const raw = {
    reportId,
    reporterRef,
    location: value.location,
    locationAccuracyM: value.locationAccuracyM,
    capturedAt: value.capturedAt,
    assetClass: value.assetClass,
    defects: value.defects,
    media: { hash: stableHash(`no-media|${reportId}`), redactionStatus: 'not_applicable' },
  };
  const out = intakeReport(raw, {
    registry: registry.all(),
    openReports: openRecords.filter((r) => r && r.report && r.reportId !== reportId).map((r) => r.report),
    now: nowMs,
    salt,
    policy,
  });
  if (!out.ok) fail('invalid_report', `report failed validation: ${out.errors.join(', ')}`);

  const matchedAsset = out.match.state === 'matched' ? registry.get(out.match.best.assetId) : null;
  const flags = [...out.flags];
  let jurisdiction = value.jurisdiction;
  if (matchedAsset) {
    if (jurisdiction && matchedAsset.jurisdiction.toLowerCase() !== jurisdiction.toLowerCase()) flags.push('jurisdiction_from_registry');
    jurisdiction = matchedAsset.jurisdiction;
  }
  if (value.assetId && (!matchedAsset || matchedAsset.assetId !== value.assetId)) flags.push('citizen_selected_asset_not_matched');
  const duplicates = out.duplicates;

  const log = createAuditLog();
  log.append('report.submitted', 'citizen', reportId, { assetClass: value.assetClass, defectCount: value.defects.length, matchState: out.match.state }, nowMs);
  createReviewQueue({ audit: log, now: nowMs, roles: REVIEW_ROLES }).enqueue({ subjectId: reportId, requiredRole: out.reviewRole, summary: { urgency: out.routing.urgency } });
  log.append('report.triaged', 'system', reportId, { urgency: out.routing.urgency, route: out.routing.route, duplicates: duplicates.length }, nowMs);

  const record = plain({
    schema: RECORD_SCHEMA,
    workflowVersion: WORKFLOW_VERSION,
    reportId,
    jurisdiction,
    status: out.report.status,
    urgency: out.routing.urgency,
    submittedAtMs: nowMs,
    updatedAtMs: nowMs,
    version: 1,
    reporterHash: out.report.reporterHash,
    report: out.report,
    intake: {
      match: summariseMatch(out.match),
      duplicates,
      flags,
      reviewRole: out.reviewRole,
      proposedRouting: pickRouting(out.routing),
      citizenAssetId: value.assetId || null,
      locale: value.locale || 'en',
    },
    validated: null,
    routing: pickRouting(out.routing),
    review: { status: 'pending', decidedAt: null, decidedBy: null, decidedRole: null, correctedFields: [], appeal: null },
    repair: { crewId: null, ownerBody: null, assignedAt: null, dueAt: null, startedAt: null, progress: [], resolvedAt: null, evidenceCount: 0 },
    audit: log.all(),
  });
  const notifications = [
    makeNotification(record, 'reporter', 'report_received', nowMs),
    makeNotification(record, 'staff', 'new_report', nowMs),
  ];
  return { record, notifications };
}

/* ------------------------------------------------------------------ staff actions */

function normaliseCorrection(action, record, registry) {
  const correction = {};
  if (action.assetClass !== undefined) {
    if (!ASSET_CLASSES.includes(action.assetClass)) fail('invalid_correction', 'assetClass is not a known asset type');
    if (action.assetClass !== currentClass(record)) correction.assetClass = action.assetClass;
  }
  const finalClass = correction.assetClass || currentClass(record);
  if (action.defects !== undefined) {
    if (!checkDefects(finalClass, action.defects)) fail('invalid_correction', 'defects must be 1 to 6 known defects for the asset type');
    const before = currentDefects(record).sort().join(',');
    if ([...action.defects].sort().join(',') !== before) correction.defects = [...action.defects];
  } else if (correction.assetClass && !checkDefects(finalClass, currentDefects(record))) {
    fail('invalid_correction', 'choose defects that fit the corrected asset type');
  }
  if (action.assetId !== undefined) {
    const matchState = record.intake.match.state;
    if (action.assetId === null) {
      if (matchState !== 'unregistered') correction.assetId = null;
    } else {
      const asset = typeof action.assetId === 'string' && registry ? registry.get(action.assetId) : null;
      if (!asset || asset.status !== 'active') fail('unknown_asset', 'assetId is not an active registry asset');
      if (asset.jurisdiction.toLowerCase() !== record.jurisdiction.toLowerCase()) fail('jurisdiction_mismatch', 'the asset is in another jurisdiction', 403);
      if (!(matchState === 'matched' && record.intake.match.bestAssetId === asset.assetId)) correction.assetId = asset.assetId;
    }
  }
  if (action.ownerBody !== undefined) {
    if (!OWNER_BODIES.includes(action.ownerBody)) fail('invalid_correction', 'ownerBody is not a known owning body');
    if (action.ownerBody !== record.routing.ownerBody) correction.ownerBody = action.ownerBody;
  }
  return correction;
}

function validateStep(next, action, type, { actor, nowMs, registry, policy, log }) {
  requireStatus(next, ['triage']);
  const correction = type === 'correct' ? normaliseCorrection(action, next, registry) : {};
  if (type === 'correct' && Object.keys(correction).length === 0) fail('no_corrections', 'nothing was corrected; use approve instead');
  const assetClass = correction.assetClass || currentClass(next);
  const defects = correction.defects || currentDefects(next);
  if (!checkDefects(assetClass, defects)) fail('invalid_correction', 'defects do not fit the asset type');
  let assetId;
  if (correction.assetId !== undefined) assetId = correction.assetId;
  else if (next.intake.match.state === 'matched') assetId = next.intake.match.bestAssetId;
  else if (next.intake.match.state === 'ambiguous') fail('asset_choice_required', 'the registry match is ambiguous; choose the asset (or none) with a correction');
  else assetId = null;
  const asset = assetId && registry ? registry.get(assetId) : null;
  if (assetId && !asset) fail('unknown_asset', 'the matched asset is no longer in the registry');
  const ownerBody = correction.ownerBody || (asset && asset.ownerBody) || null;
  const routing = routeReport(
    {
      assetClass,
      defects,
      asset: asset ? { ...asset, ownerBody } : ownerBody ? { ownerBody } : null,
      matchState: asset ? 'matched' : next.intake.match.state,
    },
    { policy }
  );
  if (routing.route === 'queue.triage_unassigned') fail('owner_required', 'the owning body is unknown; choose it with a correction before validating');

  const decision = type === 'approve' ? 'approve' : 'correct';
  decideWithQueue(next, actor, decision, action.note, type === 'correct' ? correction : undefined, log, nowMs);
  next.report = transitionReport(next.report, 'validated', actor, nowMs, { assetClass });
  next.report.assetId = assetId;
  next.report.urgency = routing.urgency;
  next.report.route = routing.route;
  next.validated = { assetClass, defects: [...defects].sort(), assetId, ownerBody: ownerFromRoute(routing.route) };
  next.routing = pickRouting(routing);
  next.repair.dueAt = iso(nowMs + routing.slaHours * 3600000);
  next.review = {
    ...next.review,
    status: decision === 'approve' ? 'approved' : 'corrected',
    decidedAt: iso(nowMs),
    decidedBy: actor.id,
    decidedRole: actor.role,
    correctedFields: Object.keys(correction).sort(),
  };
  log.append('report.validated', actor.id, next.reportId, { decision, urgency: routing.urgency, route: routing.route, assetClass, correctedCount: Object.keys(correction).length }, nowMs);
}

/**
 * Applies one staff action and returns the new record plus notifications. Throws
 * WorkflowError / PublicAssetError with a code when the action is not allowed.
 */
export function applyStaffAction(record, action, { actor, now, registry, policy } = {}) {
  ensureStaffActor(actor);
  const nowMs = toMs(now);
  if (!action || typeof action !== 'object' || !STAFF_ACTIONS.includes(action.type)) fail('invalid_action', `action must be one of ${STAFF_ACTIONS.join(', ')}`);
  if (record.audit.length >= MAX_AUDIT_EVENTS) fail('record_full', 'this report has reached its history limit; open a new report', 409);
  const next = plain(record);
  const log = replayAudit(record.audit);
  const notifications = [];
  const type = action.type;

  if (type === 'approve' || type === 'correct') {
    validateStep(next, action, type, { actor, nowMs, registry, policy, log });
  } else if (type === 'reject') {
    requireStatus(next, ['triage', 'validated']);
    checkReason(action.reason);
    if (next.report.status === 'triage') decideWithQueue(next, actor, 'reject', action.reason, undefined, log, nowMs);
    next.report = transitionReport(next.report, 'rejected', actor, nowMs, { reason: action.reason });
    next.review = { ...next.review, status: 'rejected', decidedAt: iso(nowMs), decidedBy: actor.id, decidedRole: actor.role, appeal: null };
    log.append('report.rejected', actor.id, next.reportId, { reasonLength: action.reason.length }, nowMs);
  } else if (type === 'retriage') {
    requireStatus(next, ['rejected', 'reopened']);
    checkReason(action.reason);
    next.report = transitionReport(next.report, 'triage', actor, nowMs, { reason: action.reason });
    next.review = { status: 'pending', decidedAt: null, decidedBy: null, decidedRole: null, correctedFields: [], appeal: null };
    next.validated = null;
    next.repair = { crewId: null, ownerBody: null, assignedAt: null, dueAt: null, startedAt: null, progress: [], resolvedAt: null, evidenceCount: next.repair.evidenceCount };
    log.append('report.retriaged', actor.id, next.reportId, { reasonLength: action.reason.length }, nowMs);
  } else if (type === 'assign') {
    requireStatus(next, ['validated', 'reopened']);
    if (!hasHumanValidation(next.report)) fail('not_validated', 'a human must validate before assignment', 409);
    const crew = REPAIR_CREWS.find((c) => c.crewId === action.crewId);
    if (!crew) fail('unknown_crew', 'crewId is not a known repair crew');
    if (crew.ownerBody !== next.routing.ownerBody) fail('crew_owner_mismatch', `the report is routed to ${next.routing.ownerBody}; choose one of its crews`, 409);
    const fromReopened = next.report.status === 'reopened';
    next.report = transitionReport(next.report, 'assigned', actor, nowMs);
    next.repair = {
      ...next.repair,
      crewId: crew.crewId,
      ownerBody: crew.ownerBody,
      assignedAt: iso(nowMs),
      dueAt: fromReopened || !next.repair.dueAt ? iso(nowMs + next.routing.slaHours * 3600000) : next.repair.dueAt,
      startedAt: null,
      progress: fromReopened ? [] : next.repair.progress,
    };
    log.append('repair.assigned', actor.id, next.reportId, { crewId: crew.crewId, owner: crew.ownerBody }, nowMs);
  } else if (type === 'unassign') {
    requireStatus(next, ['assigned']);
    checkReason(action.reason);
    next.report = transitionReport(next.report, 'validated', actor, nowMs, { assetClass: currentClass(next) });
    next.repair = { ...next.repair, crewId: null, ownerBody: null, assignedAt: null };
    log.append('repair.unassigned', actor.id, next.reportId, { reasonLength: action.reason.length }, nowMs);
  } else if (type === 'start') {
    requireStatus(next, ['assigned']);
    next.report = transitionReport(next.report, 'in_repair', actor, nowMs);
    next.repair = { ...next.repair, startedAt: iso(nowMs) };
    log.append('repair.started', actor.id, next.reportId, { crewId: next.repair.crewId }, nowMs);
  } else if (type === 'progress') {
    requireStatus(next, ['in_repair']);
    if (!PROGRESS_STAGES.includes(action.stage)) fail('invalid_progress', `stage must be one of ${PROGRESS_STAGES.join(', ')}`);
    if (!Number.isInteger(action.percent) || action.percent < 0 || action.percent > 100) fail('invalid_progress', 'percent must be a whole number from 0 to 100');
    const last = next.repair.progress[next.repair.progress.length - 1];
    if (last && action.percent < last.percent) fail('invalid_progress', 'progress cannot go backwards', 409);
    if (next.repair.progress.length >= MAX_PROGRESS_ENTRIES) fail('invalid_progress', 'progress entry limit reached', 409);
    next.repair = { ...next.repair, progress: [...next.repair.progress, { at: iso(nowMs), stage: action.stage, percent: action.percent, byRole: actor.role }] };
    log.append('repair.progress', actor.id, next.reportId, { stage: action.stage, percent: action.percent }, nowMs);
    notifications.push(makeNotification({ ...next, audit: log.all() }, 'reporter', 'repair_progress', nowMs));
  } else if (type === 'resolve') {
    requireStatus(next, ['in_repair']);
    if (!hasHumanValidation(next.report)) fail('not_validated', 'a human must validate before resolution', 409);
    if (typeof action.evidenceRef !== 'string' || !EVIDENCE_REF_RE.test(action.evidenceRef)) fail('evidence_required', 'an after-repair evidence reference (3 to 80 letters, digits or / . : # - _) is required');
    const afterMediaHash = stableHash(`evidence|${next.reportId}|${action.evidenceRef}`);
    next.report = transitionReport(next.report, 'resolved', actor, nowMs, { afterMediaHash });
    next.repair = { ...next.repair, resolvedAt: iso(nowMs), evidenceCount: next.repair.evidenceCount + 1 };
    log.append('repair.resolved', actor.id, next.reportId, { evidenceCount: next.repair.evidenceCount }, nowMs);
  } else if (type === 'close') {
    requireStatus(next, ['resolved']);
    next.report = transitionReport(next.report, 'closed', actor, nowMs);
    log.append('report.closed', actor.id, next.reportId, {}, nowMs);
  } else if (type === 'reopen') {
    requireStatus(next, ['closed']);
    checkReason(action.reason);
    next.report = transitionReport(next.report, 'reopened', actor, nowMs, { reason: action.reason });
    log.append('report.reopened', actor.id, next.reportId, { reasonLength: action.reason.length, by: 'staff' }, nowMs);
  } else if (type === 'resolve_appeal') {
    requireStatus(next, ['rejected']);
    if (!next.review.appeal || next.review.appeal.status !== 'open') fail('no_open_appeal', 'there is no open appeal', 409);
    const allowed = REVIEW_ROLES[next.intake.reviewRole] || REVIEW_ROLES.reviewer;
    if (!allowed.includes(actor.role)) fail('forbidden', `role ${actor.role} cannot decide this appeal`, 403);
    if (next.review.decidedBy && next.review.decidedBy === actor.id) fail('four_eyes', 'an appeal must be decided by a different person', 403);
    if (!['uphold', 'overturn'].includes(action.outcome)) fail('invalid_decision', 'outcome must be uphold or overturn');
    next.review = { ...next.review, appeal: { ...next.review.appeal, status: action.outcome === 'uphold' ? 'upheld' : 'overturned', decidedAt: iso(nowMs), decidedRole: actor.role } };
    log.append('review.appeal_resolved', actor.id, next.reportId, { outcome: action.outcome }, nowMs);
    if (action.outcome === 'overturn') {
      next.report = transitionReport(next.report, 'triage', actor, nowMs, {});
      next.review = { status: 'pending', decidedAt: null, decidedBy: null, decidedRole: null, correctedFields: [], appeal: next.review.appeal };
    }
    notifications.push(makeNotification({ ...next, audit: log.all() }, 'reporter', 'appeal_decided', nowMs));
  }

  next.status = next.report.status;
  next.urgency = next.routing.urgency;
  next.updatedAtMs = nowMs;
  next.version = record.version + 1;
  next.audit = log.all();
  const finalRecord = plain(next);
  return { record: finalRecord, notifications: [...statusChangeNotifications(record, finalRecord, nowMs), ...notifications] };
}

/* ------------------------------------------------------------------ citizen actions */

/**
 * A citizen may reopen their own resolved report or appeal a rejection, once, with a
 * reason. The reason is kept as a length only. Ownership is the salted reporter hash.
 */
export function applyCitizenAction(record, action, { reporterHash, now } = {}) {
  const nowMs = toMs(now);
  if (!reporterHash || record.reporterHash !== reporterHash) fail('not_owner', 'only the person who sent the report can do this', 403);
  if (!action || !CITIZEN_ACTIONS.includes(action.type)) fail('invalid_action', 'action must be reopen or appeal');
  if (record.audit.length >= MAX_AUDIT_EVENTS) fail('record_full', 'this report has reached its history limit; open a new report', 409);
  checkReason(action.reason);
  const next = plain(record);
  const log = replayAudit(record.audit);
  const notifications = [];
  if (action.type === 'reopen') {
    requireStatus(next, ['resolved']);
    next.report = transitionReport(next.report, 'reopened', CITIZEN_ACTOR, nowMs, { reason: action.reason });
    log.append('report.reopened', 'citizen', next.reportId, { reasonLength: action.reason.length, by: 'citizen' }, nowMs);
    notifications.push(makeNotification({ ...next, audit: log.all() }, 'staff', 'citizen_reopened', nowMs));
  } else {
    requireStatus(next, ['rejected']);
    if (next.review.appeal) fail('already_appealed', 'this report was already appealed', 409);
    next.review = { ...next.review, appeal: { status: 'open', at: iso(nowMs) } };
    log.append('review.appealed', 'citizen', next.reportId, { reasonLength: action.reason.length }, nowMs);
    notifications.push(makeNotification({ ...next, audit: log.all() }, 'staff', 'appeal_opened', nowMs));
  }
  next.status = next.report.status;
  next.updatedAtMs = nowMs;
  next.version = record.version + 1;
  next.audit = log.all();
  const finalRecord = plain(next);
  return { record: finalRecord, notifications: [...statusChangeNotifications(record, finalRecord, nowMs), ...notifications] };
}

/* ------------------------------------------------------------------ duplicates */

/**
 * Staff merge of a duplicate into a primary report with the service `mergeReports`.
 * Both stay stored; the duplicate gets status `duplicate_merged` and its reporter is told.
 */
export function mergeDuplicateRecords(primary, duplicate, { actor, now } = {}) {
  ensureStaffActor(actor);
  const nowMs = toMs(now);
  if (primary.jurisdiction.toLowerCase() !== duplicate.jurisdiction.toLowerCase()) fail('jurisdiction_mismatch', 'both reports must be in the same jurisdiction', 403);
  let out;
  try {
    out = mergeReports(primary.report, duplicate.report, actor, nowMs);
  } catch (err) {
    if (err instanceof PublicAssetError && (err.code === 'not_open' || err.code === 'self_merge')) fail(err.code, err.message, 409);
    throw err;
  }
  const p = plain(primary);
  const d = plain(duplicate);
  const pLog = replayAudit(primary.audit);
  const dLog = replayAudit(duplicate.audit);
  p.report = out.primary;
  d.report = out.duplicate;
  pLog.append('report.merged_duplicate', actor.id, p.reportId, { ref: d.reportId }, nowMs);
  dLog.append('report.merged_into', actor.id, d.reportId, { ref: p.reportId }, nowMs);
  for (const [rec, log, base] of [[p, pLog, primary], [d, dLog, duplicate]]) {
    rec.status = rec.report.status;
    rec.updatedAtMs = nowMs;
    rec.version = base.version + 1;
    rec.audit = log.all();
  }
  const finalPrimary = plain(p);
  const finalDuplicate = plain(d);
  return {
    primary: finalPrimary,
    duplicate: finalDuplicate,
    notifications: statusChangeNotifications(duplicate, finalDuplicate, nowMs),
  };
}

/* ------------------------------------------------------------------ views */

export function allowedStaffActions(record) {
  const s = record.report.status;
  const map = {
    triage: ['approve', 'correct', 'reject'],
    validated: ['assign', 'reject'],
    assigned: ['start', 'unassign'],
    in_repair: ['progress', 'resolve'],
    resolved: ['close'],
    closed: ['reopen'],
    rejected: record.review && record.review.appeal && record.review.appeal.status === 'open' ? ['resolve_appeal', 'retriage'] : ['retriage'],
    reopened: ['assign', 'retriage'],
  };
  return map[s] || [];
}

/** What staff see. No reporter reference and no media; exact location is kept for the crew. */
export function toStaffView(record, { now } = {}) {
  const r = record.report;
  const media = planMediaHandling(r, toMs(now));
  return {
    reportId: record.reportId,
    version: record.version,
    jurisdiction: record.jurisdiction,
    status: r.status,
    urgency: record.routing.urgency,
    submittedAt: r.submittedAt,
    capturedAt: r.capturedAt,
    updatedAt: iso(record.updatedAtMs),
    citizen: { assetClass: r.citizen.assetClass, defects: [...r.citizen.defects] },
    validated: record.validated,
    assetClass: currentClass(record),
    defects: currentDefects(record),
    location: { ...r.location },
    locationAccuracyM: r.locationAccuracyM,
    assetId: r.assetId || null,
    match: record.intake.match,
    duplicates: record.intake.duplicates,
    flags: record.intake.flags,
    reviewRole: record.intake.reviewRole,
    routing: record.routing,
    review: record.review,
    repair: { ...record.repair, overdue: isOverdue(record, now) },
    media: { accepted: false, redactionStatus: r.media.redactionStatus, staffMayView: media.staffMayView, blockedReason: media.blockedReason },
    history: r.history.map((h) => ({ at: h.at, event: h.event, by: h.by })),
    mergedFrom: [...r.mergedFrom],
    mergedInto: r.mergedInto || null,
    auditEvents: record.audit.length,
    auditChainIntact: auditChainIntact(record.audit),
    allowedActions: allowedStaffActions(record),
  };
}

/** What the citizen who sent the report sees: the service public view plus repair progress. */
export function toCitizenView(record, { now } = {}) {
  const pub = toPublicView(record.report);
  const progress = record.repair.progress[record.repair.progress.length - 1] || null;
  return {
    ...pub,
    assetClass: currentClass(record),
    defects: currentDefects(record),
    jurisdiction: record.jurisdiction,
    submittedAt: record.report.submittedAt,
    dueAt: record.repair.dueAt,
    overdue: isOverdue(record, now),
    progress,
    appealStatus: record.review.appeal ? record.review.appeal.status : null,
    canReopen: record.report.status === 'resolved',
    canAppeal: record.report.status === 'rejected' && !record.review.appeal,
  };
}

/** Staff queue order: most urgent first, then oldest first. */
export function sortForQueue(views) {
  return [...views].sort(
    (a, b) => (URGENCY_RANK[a.urgency] ?? 9) - (URGENCY_RANK[b.urgency] ?? 9) || Date.parse(a.submittedAt) - Date.parse(b.submittedAt) || (a.reportId < b.reportId ? -1 : 1)
  );
}

/** Store-level audit entry: role, pseudonym, report and status only. */
export function globalAuditEntry(record, { action, actorRole, actorRef, atMs }) {
  return {
    atMs,
    at: iso(atMs),
    action: String(action).slice(0, 48),
    actorRole: String(actorRole || 'unknown').slice(0, 24),
    actorRef: String(actorRef || 'system').slice(0, 64),
    jurisdiction: record.jurisdiction,
    reportId: record.reportId,
    status: record.report.status,
    urgency: record.routing ? record.routing.urgency : null,
  };
}
