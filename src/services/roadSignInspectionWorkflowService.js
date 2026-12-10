/**
 * Road-sign inspection workflow (#2750).
 *
 * Application layer over the road-sign inventory core from #2730
 * (`roadSignInventoryService.js`). It does not re-implement the core: readability
 * comes from `scoreReadability`, priority from `prioritiseFinding`, location lookup
 * from `matchDetection`, human review from `createReviewQueue`, inspection tasks from
 * `buildInspectionTask`, and audit events from `createAuditLog` and `stableHash`.
 *
 * What this layer adds:
 *   - manual inspection records (readable, damaged, obstructed, possibly missing),
 *     entered by a person on site. No images, no detector, no model.
 *   - storage through an injected store (memory or Firestore, same interface)
 *   - an inventory provider (seeded synthetic signs by default) plus approved changes
 *   - jurisdiction checks and a four-eyes rule (nobody approves their own work)
 *   - task and inventory-change states, history, and basic in-app notifications
 *
 * Every function that changes data takes an `actor`:
 *   { type: 'human', id: <pseudonymous ref>, role: 'inspector' | 'supervisor', jurisdiction: 'IN-KA' | '*' }
 * The id is an opaque reference (the API derives it from a hash), never a name or e-mail.
 *
 * Errors are `RoadSignError` with a stable `code`; `statusForErrorCode` maps them to HTTP.
 */
import {
  DEFAULT_POLICY,
  REVIEW_ROLES,
  RULES_VERSION,
  RoadSignError,
  SIGN_CLASSES,
  ZONES,
  buildInspectionTask,
  createAuditLog,
  createReviewQueue,
  haversineMeters,
  matchDetection,
  prioritiseFinding,
  scoreReadability,
  stableHash,
} from './roadSignInventoryService.js';

export const WORKFLOW_VERSION = 'road-sign-inspection-1.0.0';
export const WORKFLOW_SCHEMA_VERSION = 1;

export const STAFF_ROLES = Object.freeze(['inspector', 'supervisor']);
export const INSPECTION_CONDITIONS = Object.freeze(['readable', 'damaged', 'obstructed', 'possibly_missing']);
export const FACE_CONDITIONS = Object.freeze(['clear', 'faded', 'very_faded']);
export const DAMAGE_TYPES = Object.freeze(['none', 'bent', 'broken', 'post_damaged', 'graffiti', 'sheeting_worn']);
export const OBSTRUCTION_CAUSES = Object.freeze(['none', 'vegetation', 'structure', 'advertising', 'other']);
export const REPORT_STATUSES = Object.freeze(['pending_review', 'approved', 'rejected']);
export const REVIEW_DECISIONS = Object.freeze(['approve', 'reject', 'correct']);
export const TASK_STATUSES = Object.freeze(['open', 'in_progress', 'completed', 'cancelled']);
export const TASK_OUTCOMES = Object.freeze(['fixed_on_site', 'needs_works_order', 'no_issue_found', 'confirmed_missing']);
export const CHANGE_TYPES = Object.freeze(['set_status', 'update_details', 'add_sign']);
export const CHANGE_STATUSES = Object.freeze(['pending_approval', 'approved', 'rejected']);
export const ASSET_STATUSES = Object.freeze(['active', 'missing', 'damaged', 'removed']);
export const FINDINGS = Object.freeze(['readable', 'degraded', 'poor', 'unreadable', 'likely_missing']);
export const NOTE_MAX = 280;
export const MAX_REVISIONS = 20;

const TASK_TRANSITIONS = Object.freeze({
  open: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
});

/* --------------------------------------------------------------- errors */

const STATUS_BY_CODE = Object.freeze({
  unauthenticated: 401,
  human_required: 401,
  forbidden: 403,
  jurisdiction_forbidden: 403,
  four_eyes: 403,
  not_found: 404,
  already_exists: 409,
  duplicate: 409,
  version_conflict: 409,
  not_pending: 409,
  idempotency_conflict: 409,
  invalid_transition: 409,
  audit_broken: 409,
  approval_required: 409,
  no_change: 409,
  too_many_revisions: 409,
  rate_limited: 429,
  storage_full: 507,
  inventory_unavailable: 503,
  storage_unavailable: 503,
});

/** HTTP status for a workflow error code. Validation codes are 400. */
export function statusForErrorCode(code) {
  return STATUS_BY_CODE[code] || 400;
}

function fail(code, message, details) {
  const error = new RoadSignError(code, message);
  if (details) error.details = details;
  throw error;
}

/* --------------------------------------------------------------- privacy */

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const CLIENT_REQUEST_RE = /^[A-Za-z0-9_-]{8,64}$/;
const PERSONAL_KEY_RE = /(name|e-?mail|phone|mobile|contact|address|aadhaar|aadhar|pan_?number|photo|image|picture|video|selfie|face|plate|vehicle|licen[cs]e|biometric|device_?id)/i;

const TEXT_PATTERNS = Object.freeze([
  ['email', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i],
  ['phone', /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/],
  ['aadhaar', /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/],
  ['pan', /\b[A-Z]{5}\d{4}[A-Z]\b/i],
  ['vehicle_number', /\b[A-Z]{2}[\s-]?\d{1,2}[\s-]?[A-Z]{1,3}[\s-]?\d{4}\b/i],
]);

/** Kinds of personal data found in a free-text note: e-mail, phone, Aadhaar-like, PAN-like, vehicle number. */
export function findPersonalData(text) {
  if (typeof text !== 'string' || !text) return [];
  return TEXT_PATTERNS.filter(([, re]) => re.test(text)).map(([kind]) => kind);
}

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/g;

function cleanText(value) {
  return typeof value === 'string' ? value.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim() : '';
}

/**
 * Only listed keys are accepted. A key that looks personal (photo, name, phone,
 * plate ...) is refused as `personal_data_field`; any other unknown key as `unknown_field`.
 */
function checkKeys(raw, allowed, prefix = '') {
  const errors = [];
  for (const key of Object.keys(raw)) {
    if (allowed.includes(key)) continue;
    errors.push({ field: `${prefix}${key}`, code: PERSONAL_KEY_RE.test(key) ? 'personal_data_field' : 'unknown_field' });
  }
  return errors;
}

function checkNote(value, field, { required = false, min = 5 } = {}) {
  const text = cleanText(value);
  if (!text) return required ? { error: { field, code: 'required' } } : { text: '' };
  if (text.length < min) return { error: { field, code: 'too_short' } };
  if (text.length > NOTE_MAX) return { error: { field, code: 'too_long' } };
  const kinds = findPersonalData(text);
  if (kinds.length) return { error: { field, code: 'personal_data', kinds } };
  return { text };
}

/**
 * Check a free-text reason or note the same way the workflow does (length and personal
 * data). Returns `{ text }` or `{ error: { field, code } }`. The page uses it to show
 * field messages before sending, because the API's shared error contract does not
 * return field details.
 */
export function validateNoteText(value, field = 'note', { required = false, min = 5 } = {}) {
  return checkNote(value, field, { required, min });
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toMs(value) {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ms) ? ms : NaN;
}

function iso(value) {
  return new Date(toMs(value)).toISOString();
}

/* --------------------------------------------------------------- validation */

const OBSERVATION_KEYS = Object.freeze(['condition', 'obstructionPercent', 'faceCondition', 'tiltDeg', 'damageType', 'obstructionCause', 'observedAt', 'note']);
const INSPECTION_KEYS = Object.freeze(['assetId', ...OBSERVATION_KEYS, 'clientRequestId']);
const MAX_OBSERVATION_AGE_DAYS = 90;

/**
 * Validate a manual inspection. Returns `{ ok, errors, value }`; `errors` are
 * `{ field, code }` and `value` is the normalised observation.
 */
export function validateInspectionInput(raw, { now = new Date().toISOString() } = {}) {
  if (!isObject(raw)) return { ok: false, errors: [{ field: 'body', code: 'invalid_body' }], value: null };
  const errors = checkKeys(raw, INSPECTION_KEYS);
  const nowMs = toMs(now);
  const condition = raw.condition;
  if (!INSPECTION_CONDITIONS.includes(condition)) errors.push({ field: 'condition', code: condition === undefined ? 'required' : 'invalid_choice' });
  const missing = condition === 'possibly_missing';

  if (typeof raw.assetId !== 'string' || !ID_RE.test(raw.assetId)) errors.push({ field: 'assetId', code: raw.assetId === undefined ? 'required' : 'invalid_format' });

  let obstructionPercent = 0;
  let faceCondition = null;
  let tiltDeg = 0;
  let damageType = 'none';
  let obstructionCause = 'none';
  if (!missing) {
    obstructionPercent = raw.obstructionPercent === undefined || raw.obstructionPercent === '' ? 0 : Number(raw.obstructionPercent);
    if (!Number.isInteger(obstructionPercent) || obstructionPercent < 0 || obstructionPercent > 100) errors.push({ field: 'obstructionPercent', code: 'out_of_range' });
    faceCondition = raw.faceCondition;
    if (!FACE_CONDITIONS.includes(faceCondition)) errors.push({ field: 'faceCondition', code: faceCondition === undefined ? 'required' : 'invalid_choice' });
    tiltDeg = raw.tiltDeg === undefined || raw.tiltDeg === '' ? 0 : Number(raw.tiltDeg);
    if (!Number.isFinite(tiltDeg) || tiltDeg < 0 || tiltDeg > 90) errors.push({ field: 'tiltDeg', code: 'out_of_range' });
    damageType = raw.damageType === undefined ? 'none' : raw.damageType;
    if (!DAMAGE_TYPES.includes(damageType)) errors.push({ field: 'damageType', code: 'invalid_choice' });
    else if (condition === 'damaged' && damageType === 'none') errors.push({ field: 'damageType', code: 'damage_required' });
    obstructionCause = raw.obstructionCause === undefined ? 'none' : raw.obstructionCause;
    if (!OBSTRUCTION_CAUSES.includes(obstructionCause)) errors.push({ field: 'obstructionCause', code: 'invalid_choice' });
    else if (condition === 'obstructed' && obstructionCause === 'none') errors.push({ field: 'obstructionCause', code: 'cause_required' });
    if (condition === 'obstructed' && Number.isInteger(obstructionPercent) && obstructionPercent < 10) errors.push({ field: 'obstructionPercent', code: 'obstruction_too_low' });
  }

  const observedMs = toMs(raw.observedAt);
  if (raw.observedAt === undefined || raw.observedAt === '') errors.push({ field: 'observedAt', code: 'required' });
  else if (!Number.isFinite(observedMs)) errors.push({ field: 'observedAt', code: 'invalid_format' });
  else if (observedMs > nowMs + 5 * 60000) errors.push({ field: 'observedAt', code: 'in_future' });
  else if (observedMs < nowMs - MAX_OBSERVATION_AGE_DAYS * 86400000) errors.push({ field: 'observedAt', code: 'too_old' });

  const note = checkNote(raw.note, 'note', { min: 1 });
  if (note.error) errors.push(note.error);

  if (raw.clientRequestId !== undefined && (typeof raw.clientRequestId !== 'string' || !CLIENT_REQUEST_RE.test(raw.clientRequestId))) {
    errors.push({ field: 'clientRequestId', code: 'invalid_format' });
  }

  if (errors.length) return { ok: false, errors, value: null };
  return {
    ok: true,
    errors: [],
    value: {
      assetId: raw.assetId,
      condition,
      obstructionPercent,
      faceCondition,
      tiltDeg,
      damageType,
      obstructionCause,
      observedAt: iso(observedMs),
      note: note.text,
      ...(raw.clientRequestId ? { clientRequestId: raw.clientRequestId } : {}),
    },
  };
}

/* --------------------------------------------------------------- assessment */

// Sign-face condition as the contrast input of scoreReadability.
const FACE_CONTRAST = Object.freeze({ clear: 0.9, faded: 0.5, very_faded: 0.2 });

/**
 * An on-site human observation has no camera blur and no in-frame sign size, so those
 * two weights are zero; the other weights and the bands are the core's own.
 */
export const MANUAL_READABILITY_POLICY = Object.freeze({ weights: Object.freeze({ blur: 0, size: 0 }) });

const BAND_ORDER = Object.freeze(['readable', 'degraded', 'poor', 'unreadable']);

/**
 * Minimum finding for what the inspector saw. The measured band from the core can
 * only be made worse by these, never better.
 */
export const FINDING_FLOORS = Object.freeze({
  condition: Object.freeze({ damaged: 'degraded', obstructed: 'degraded' }),
  face: Object.freeze({ faded: 'degraded', very_faded: 'poor' }),
  damage: Object.freeze({ broken: 'poor' }),
  obstructionAtLeast90: 'unreadable',
});

function worse(a, b) {
  return BAND_ORDER.indexOf(b) > BAND_ORDER.indexOf(a) ? b : a;
}

/**
 * Score an observation with the core rules. Returns readability (core score and band),
 * the finding, which rules set it, warnings for the reviewer and the core priority.
 */
export function assessInspection(observation, asset, now) {
  const warnings = [];
  let readability = null;
  let finding;
  const findingReasons = [];
  if (observation.condition === 'possibly_missing') {
    finding = 'likely_missing';
    findingReasons.push('condition:possibly_missing');
  } else {
    const detection = {
      visibility: {
        occlusionFraction: observation.obstructionPercent / 100,
        contrast: FACE_CONTRAST[observation.faceCondition],
        blurVariance: DEFAULT_POLICY.blurFullScore,
        tiltDeg: observation.tiltDeg,
      },
      bbox: { x: 0, y: 0, w: 1, h: 1 },
    };
    readability = scoreReadability(detection, { policy: MANUAL_READABILITY_POLICY });
    finding = readability.band;
    findingReasons.push(`measured:${readability.band}`);
    const floors = [
      ['condition', FINDING_FLOORS.condition[observation.condition]],
      ['face', FINDING_FLOORS.face[observation.faceCondition]],
      ['damage', FINDING_FLOORS.damage[observation.damageType]],
      ['obstruction', observation.obstructionPercent >= 90 ? FINDING_FLOORS.obstructionAtLeast90 : null],
    ];
    for (const [source, floor] of floors) {
      if (floor && worse(finding, floor) !== finding) {
        finding = floor;
        findingReasons.push(`${source}:${floor}`);
      }
    }
    if (observation.condition === 'readable' && finding !== 'readable') warnings.push('condition_conflicts_with_measurements');
  }
  if (asset.status === 'missing' && observation.condition !== 'possibly_missing') warnings.push('inventory_marks_sign_missing');
  if (asset.status === 'removed') warnings.push('inventory_marks_sign_removed');
  const priority = prioritiseFinding({ finding }, asset, now);
  return { readability, finding, findingReasons, warnings, priority, rulesVersion: RULES_VERSION, workflowVersion: WORKFLOW_VERSION };
}

/** True when the sign has never been inspected or the last inspection is older than the core's overdue limit. */
export function isInspectionOverdue(asset, now) {
  const last = Date.parse(asset?.lastInspectedAt);
  return !Number.isFinite(last) || toMs(now) - last > DEFAULT_POLICY.overdueInspectionDays * 86400000;
}

/* --------------------------------------------------------------- audit */

/**
 * Append events from a transient core audit log (already sanitised by it) to a
 * stored hash chain. The event body has the same fields and hash as `createAuditLog`.
 */
export function chainAuditEvents(existing, events) {
  const out = [...(existing || [])];
  let prevHash = out.length ? out[out.length - 1].hash : 'genesis';
  for (const e of events) {
    const body = { seq: out.length + 1, at: e.at, type: e.type, actorId: e.actorId, subjectId: e.subjectId, detail: e.detail, prevHash };
    const hash = stableHash(JSON.stringify(body));
    out.push({ ...body, hash });
    prevHash = hash;
  }
  return out;
}

/** Recompute a stored chain. Returns `{ ok, brokenAt }`. */
export function verifyAuditTrail(events) {
  let prev = 'genesis';
  for (const e of events || []) {
    const { hash, ...body } = e;
    if (body.prevHash !== prev || stableHash(JSON.stringify(body)) !== hash) return { ok: false, brokenAt: e.seq ?? null };
    prev = hash;
  }
  return { ok: true, brokenAt: null };
}

/**
 * Run one decision through the core review queue so its rules apply unchanged:
 * human actor, allowed role, written reason, correction object. Returns the decided
 * item and the audit events of the decision.
 */
function runReviewGate({ subjectId, requiredRole, actor, decision, note, correction, at }) {
  const audit = createAuditLog();
  const queue = createReviewQueue({ audit, now: at, roles: REVIEW_ROLES });
  queue.enqueue({ subjectId, requiredRole, summary: {} });
  const item = queue.decide(subjectId, actor, decision, note, correction);
  return { item, events: audit.all().filter((e) => e.type !== 'review.enqueued') };
}

/* --------------------------------------------------------------- helpers */

function requireStaff(actor) {
  if (!actor || actor.type !== 'human' || typeof actor.id !== 'string' || !ID_RE.test(actor.id)) fail('unauthenticated', 'a signed-in person is required');
  if (!STAFF_ROLES.includes(actor.role)) fail('forbidden', 'an inspector or supervisor role is required');
  if (typeof actor.jurisdiction !== 'string' || !actor.jurisdiction.trim()) fail('forbidden', 'no jurisdiction is assigned to this account');
}

export function canAccessJurisdiction(actor, jurisdiction) {
  if (!actor || typeof actor.jurisdiction !== 'string') return false;
  if (actor.jurisdiction === '*') return true;
  return typeof jurisdiction === 'string' && actor.jurisdiction.trim().toLowerCase() === jurisdiction.trim().toLowerCase();
}

function requireJurisdiction(actor, jurisdiction) {
  if (!canAccessJurisdiction(actor, jurisdiction)) fail('jurisdiction_forbidden', 'this record is outside your jurisdiction');
}

function jurisdictionWhere(actor, extra = {}) {
  return actor.jurisdiction === '*' ? { ...extra } : { jurisdiction: actor.jurisdiction, ...extra };
}

function checkStatusFilter(status, allowed) {
  if (status === undefined || status === null || status === '' || status === 'all') return undefined;
  if (!allowed.includes(status)) fail('invalid_input', 'unknown status filter', [{ field: 'status', code: 'invalid_choice' }]);
  return status;
}

async function listAll(store, collection, where, max = 500) {
  const items = [];
  let cursor = null;
  do {
    const page = await store.list(collection, { where, limit: 100, cursor });
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor && items.length < max);
  return items.slice(0, max);
}

function stripInternal(doc) {
  if (!doc) return doc;
  const rest = { ...doc };
  delete rest.payloadHash;
  return rest;
}

function publicView(doc, { full = false } = {}) {
  const view = stripInternal(doc);
  view.auditCheck = verifyAuditTrail(doc.audit);
  if (!full) {
    delete view.audit;
    delete view.revisions;
  }
  return view;
}

function historyEntry(at, action, actor, extra = {}) {
  return { at, action, by: actor.id, role: actor.role, ...extra };
}

function notificationDoc({ type, subjectType, subjectId, jurisdiction, audienceRole = null, audienceRef = null, priorityBand = null, status = null, createdBy, at, salt = '' }) {
  const audience = audienceRef || audienceRole;
  return {
    id: `rsn-${stableHash(`${type}|${subjectId}|${audience}|${at}|${salt}`)}`,
    type,
    subjectType,
    subjectId,
    jurisdiction,
    audienceRole,
    audienceRef,
    priorityBand,
    status,
    createdBy,
    readBy: [],
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
}

function mergeInventory(baseAssets, overrides) {
  const byId = new Map(overrides.map((o) => [o.id, o]));
  const merged = baseAssets.map((a) => {
    const o = byId.get(a.assetId);
    byId.delete(a.assetId);
    return o
      ? { ...a, ...o.asset, assetId: a.assetId, history: o.history || [], overrideVersion: o.version, overrideCreatedAt: o.createdAt }
      : { ...a, history: [], overrideVersion: 0 };
  });
  for (const o of byId.values()) merged.push({ ...o.asset, assetId: o.id, history: o.history || [], overrideVersion: o.version, overrideCreatedAt: o.createdAt });
  return merged;
}

/* --------------------------------------------------------------- workflow */

/**
 * Build the workflow over a store and an inventory provider.
 * `clock` returns the current time (ISO string or ms); it is injectable for tests.
 */
export function createRoadSignInspectionWorkflow({ store, inventory, clock = () => new Date().toISOString(), random = Math.random } = {}) {
  if (!store || typeof store.commit !== 'function') throw new TypeError('a store is required');
  if (!inventory || typeof inventory.listAssets !== 'function' || typeof inventory.listSegments !== 'function') throw new TypeError('an inventory provider is required');

  const nowIso = () => iso(clock());
  const nonce = () => Math.floor(random() * 1e12).toString(36);
  const notice = (params) => notificationDoc({ ...params, salt: nonce() });

  async function loadInventory() {
    let segments;
    let baseAssets;
    try {
      [segments, baseAssets] = await Promise.all([inventory.listSegments(), inventory.listAssets()]);
    } catch {
      fail('inventory_unavailable', 'the road-sign inventory could not be loaded');
    }
    if (!Array.isArray(segments) || !Array.isArray(baseAssets)) fail('inventory_unavailable', 'the road-sign inventory returned no data');
    const overrides = await listAll(store, 'assets', {}, 2000);
    return { segments, assets: mergeInventory(baseAssets, overrides) };
  }

  async function findAsset(assetId) {
    const { assets, segments } = await loadInventory();
    const asset = assets.find((a) => a.assetId === assetId);
    return { asset, segments };
  }

  function assetOverrideOp(asset, patch, entry, at) {
    const next = {
      id: asset.assetId,
      jurisdiction: asset.jurisdiction,
      asset: {
        signClass: asset.signClass,
        lat: asset.lat,
        lng: asset.lng,
        facingDeg: asset.facingDeg,
        zone: asset.zone,
        lastInspectedAt: asset.lastInspectedAt ?? null,
        status: asset.status || 'active',
        segmentId: asset.segmentId,
        jurisdiction: asset.jurisdiction,
        chainageM: asset.chainageM ?? null,
        synthetic: Boolean(asset.synthetic),
        lastCondition: asset.lastCondition ?? null,
        lastReportId: asset.lastReportId ?? null,
        source: asset.source ?? null,
        ...patch,
      },
      history: [...(asset.history || []), entry].slice(-50),
      version: (asset.overrideVersion || 0) + 1,
      createdAt: asset.overrideVersion ? asset.overrideCreatedAt || at : at,
      updatedAt: at,
    };
    return asset.overrideVersion
      ? { op: 'replace', collection: 'assets', doc: next, expectedVersion: asset.overrideVersion }
      : { op: 'create', collection: 'assets', doc: next };
  }

  /* ---------------------------------------------------- inventory and location */

  async function listSegments(actor) {
    requireStaff(actor);
    const { segments } = await loadInventory();
    return { items: segments.filter((s) => canAccessJurisdiction(actor, s.jurisdiction)), inventory: { id: inventory.id || 'custom', synthetic: Boolean(inventory.synthetic) } };
  }

  async function listAssets(actor, { segmentId } = {}) {
    requireStaff(actor);
    const { assets } = await loadInventory();
    const now = nowIso();
    const items = assets
      .filter((a) => canAccessJurisdiction(actor, a.jurisdiction))
      .filter((a) => !segmentId || a.segmentId === segmentId)
      .map((a) => ({ ...a, overdue: isInspectionOverdue(a, now) }));
    return { items, inventory: { id: inventory.id || 'custom', synthetic: Boolean(inventory.synthetic) } };
  }

  /**
   * Find inventory signs near a position with the core matcher. Without a heading the
   * facing check is switched off (tolerance 180 degrees) and the result says so.
   */
  async function locateSign(actor, query = {}) {
    requireStaff(actor);
    const errors = [];
    const blank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
    const lat = blank(query.lat) ? NaN : Number(query.lat);
    const lng = blank(query.lng) ? NaN : Number(query.lng);
    if (!Number.isFinite(lat) || Math.abs(lat) > 90) errors.push({ field: 'lat', code: 'out_of_range' });
    if (!Number.isFinite(lng) || Math.abs(lng) > 180) errors.push({ field: 'lng', code: 'out_of_range' });
    if (!SIGN_CLASSES.includes(query.signClass)) errors.push({ field: 'signClass', code: 'invalid_choice' });
    const hasHeading = query.headingDeg !== undefined && query.headingDeg !== null && query.headingDeg !== '';
    const headingDeg = hasHeading ? Number(query.headingDeg) : 0;
    if (hasHeading && (!Number.isFinite(headingDeg) || headingDeg < 0 || headingDeg >= 360)) errors.push({ field: 'headingDeg', code: 'out_of_range' });
    const accuracyM = query.accuracyM === undefined || query.accuracyM === '' ? 10 : Number(query.accuracyM);
    if (!Number.isFinite(accuracyM) || accuracyM < 0 || accuracyM > 200) errors.push({ field: 'accuracyM', code: 'out_of_range' });
    if (errors.length) fail('invalid_input', 'some fields are not valid', errors);
    const { assets } = await loadInventory();
    const visible = assets.filter((a) => canAccessJurisdiction(actor, a.jurisdiction));
    const detection = { signClass: query.signClass, location: { lat, lng }, locationAccuracyM: accuracyM, cameraHeadingDeg: headingDeg };
    const match = matchDetection(detection, visible, hasHeading ? {} : { policy: { headingToleranceDeg: 180 } });
    return { ...match, facingChecked: hasHeading };
  }

  /* ---------------------------------------------------- reports */

  async function submitReport(actor, raw) {
    requireStaff(actor);
    const at = nowIso();
    const v = validateInspectionInput(raw, { now: at });
    if (!v.ok) fail('invalid_input', 'some fields are not valid', v.errors);
    const { clientRequestId, ...observation } = v.value;
    const { asset } = await findAsset(observation.assetId);
    if (!asset) fail('not_found', 'this sign is not in the inventory');
    requireJurisdiction(actor, asset.jurisdiction);

    const payloadHash = stableHash(JSON.stringify(observation));
    const reportId = `rsi-${stableHash(clientRequestId ? `${actor.id}|${clientRequestId}` : `${actor.id}|${observation.assetId}|${at}|${nonce()}`)}`;
    if (clientRequestId) {
      const existing = await store.get('reports', reportId);
      if (existing) {
        if (existing.payloadHash !== payloadHash) fail('idempotency_conflict', 'this request id was already used with different details');
        return { report: publicView(existing), duplicate: true };
      }
    }

    const assessment = assessInspection(observation, asset, at);
    const audit = createAuditLog();
    audit.append('inspection.submitted', actor.id, reportId, { assetId: asset.assetId, condition: observation.condition, role: actor.role, revision: 1 }, at);
    const queue = createReviewQueue({ audit, now: at, roles: REVIEW_ROLES });
    queue.enqueue({ subjectId: reportId, requiredRole: 'supervisor', summary: { finding: assessment.finding, band: assessment.priority.band } });

    const report = {
      id: reportId,
      schemaVersion: WORKFLOW_SCHEMA_VERSION,
      version: 1,
      revision: 1,
      assetId: asset.assetId,
      segmentId: asset.segmentId,
      jurisdiction: asset.jurisdiction,
      zone: asset.zone,
      signClass: asset.signClass,
      observation,
      payloadHash,
      assessment,
      priorityBand: assessment.priority.band,
      priorityScore: assessment.priority.score,
      status: 'pending_review',
      requiredRole: 'supervisor',
      submittedBy: actor.id,
      submittedRole: actor.role,
      lastCorrectedBy: null,
      decision: null,
      taskId: null,
      reviewNotes: [],
      revisions: [],
      history: [historyEntry(at, 'submitted', actor, { revision: 1, toStatus: 'pending_review' })],
      audit: chainAuditEvents([], audit.all()),
      versions: { rules: RULES_VERSION, workflow: WORKFLOW_VERSION, schema: WORKFLOW_SCHEMA_VERSION },
      createdAt: at,
      updatedAt: at,
    };
    const submittedNotice = notice({ type: 'report_submitted', subjectType: 'report', subjectId: reportId, jurisdiction: asset.jurisdiction, audienceRole: 'supervisor', priorityBand: report.priorityBand, createdBy: actor.id, at });
    await store.commit([
      { op: 'create', collection: 'reports', doc: report },
      { op: 'create', collection: 'notifications', doc: submittedNotice },
    ]);
    return { report: publicView(report), duplicate: false };
  }

  async function listReports(actor, { status, assetId, limit, cursor } = {}) {
    requireStaff(actor);
    const statusFilter = checkStatusFilter(status, REPORT_STATUSES);
    let where;
    if (assetId) {
      if (typeof assetId !== 'string' || !ID_RE.test(assetId)) fail('invalid_input', 'invalid sign id', [{ field: 'assetId', code: 'invalid_format' }]);
      const { asset } = await findAsset(assetId);
      if (!asset) fail('not_found', 'this sign is not in the inventory');
      requireJurisdiction(actor, asset.jurisdiction);
      where = { assetId, ...(statusFilter ? { status: statusFilter } : {}) };
    } else {
      where = jurisdictionWhere(actor, statusFilter ? { status: statusFilter } : {});
    }
    const page = await store.list('reports', { where, limit, cursor });
    return { items: page.items.map((r) => publicView(r)), nextCursor: page.nextCursor };
  }

  async function getReport(actor, reportId) {
    requireStaff(actor);
    const report = typeof reportId === 'string' && ID_RE.test(reportId) ? await store.get('reports', reportId) : null;
    if (!report) fail('not_found', 'report not found');
    requireJurisdiction(actor, report.jurisdiction);
    return { report: publicView(report, { full: true }) };
  }

  const REVIEW_KEYS = Object.freeze(['decision', 'note', 'expectedRevision', 'correction']);
  const CORRECTION_KEYS = Object.freeze(OBSERVATION_KEYS.filter((k) => k !== 'note'));

  async function reviewReport(actor, reportId, raw) {
    requireStaff(actor);
    if (!isObject(raw)) fail('invalid_input', 'a JSON object is required', [{ field: 'body', code: 'invalid_body' }]);
    const errors = checkKeys(raw, REVIEW_KEYS);
    if (!REVIEW_DECISIONS.includes(raw.decision)) errors.push({ field: 'decision', code: 'invalid_choice' });
    const note = checkNote(raw.note, 'note', { required: true });
    if (note.error) errors.push(note.error);
    if (!Number.isInteger(raw.expectedRevision)) errors.push({ field: 'expectedRevision', code: 'required' });
    if (raw.decision === 'correct') {
      if (!isObject(raw.correction) || Object.keys(raw.correction).length === 0) errors.push({ field: 'correction', code: 'required' });
      else errors.push(...checkKeys(raw.correction, CORRECTION_KEYS, 'correction.'));
    } else if (raw.correction !== undefined) {
      errors.push({ field: 'correction', code: 'unknown_field' });
    }
    if (errors.length) fail('invalid_input', 'some fields are not valid', errors);

    const report = typeof reportId === 'string' && ID_RE.test(reportId) ? await store.get('reports', reportId) : null;
    if (!report) fail('not_found', 'report not found');
    requireJurisdiction(actor, report.jurisdiction);
    if (report.status !== 'pending_review') fail('not_pending', `report is ${report.status}`);
    if (report.revision !== raw.expectedRevision) fail('version_conflict', 'the report changed since you loaded it');
    if (!verifyAuditTrail(report.audit).ok) fail('audit_broken', 'the report history failed its integrity check');

    const at = nowIso();
    const decision = raw.decision;
    if (decision !== 'correct' && (actor.id === report.submittedBy || actor.id === report.lastCorrectedBy)) {
      fail('four_eyes', 'a different person must approve or reject a report they did not send or correct');
    }
    const gate = runReviewGate({
      subjectId: report.id,
      requiredRole: decision === 'correct' ? 'inspector' : 'supervisor',
      actor,
      decision,
      note: note.text,
      correction: decision === 'correct' ? raw.correction : undefined,
      at,
    });
    const reviewNote = { at, by: actor.id, role: actor.role, decision, note: note.text, revision: report.revision };
    const base = { ...report, version: report.version + 1, updatedAt: at, reviewNotes: [...(report.reviewNotes || []), reviewNote].slice(-50) };

    if (decision === 'correct') {
      if ((report.revisions || []).length >= MAX_REVISIONS) fail('too_many_revisions', 'this report has been corrected too many times; reject it and record a new one');
      const merged = { ...report.observation, ...raw.correction, assetId: report.assetId };
      // Time checks are relative to when the report was first sent, so an old report can still be corrected.
      const v = validateInspectionInput(merged, { now: report.createdAt });
      if (!v.ok) fail('invalid_input', 'the correction is not valid', v.errors.map((e) => ({ ...e, field: `correction.${e.field}` })));
      const { asset } = await findAsset(report.assetId);
      if (!asset) fail('not_found', 'this sign is no longer in the inventory');
      const assessment = assessInspection(v.value, asset, at);
      const audit = createAuditLog();
      audit.append('inspection.reassessed', actor.id, report.id, { finding: assessment.finding, band: assessment.priority.band, revision: report.revision + 1 }, at);
      const next = {
        ...base,
        revision: report.revision + 1,
        observation: v.value,
        payloadHash: stableHash(JSON.stringify(v.value)),
        assessment,
        priorityBand: assessment.priority.band,
        priorityScore: assessment.priority.score,
        lastCorrectedBy: actor.id,
        revisions: [...(report.revisions || []), { revision: report.revision, observation: report.observation, assessment: report.assessment, replacedAt: at, replacedBy: actor.id }],
        history: [...report.history, historyEntry(at, 'corrected', actor, { revision: report.revision + 1, fromStatus: 'pending_review', toStatus: 'pending_review' })],
        audit: chainAuditEvents(report.audit, [...gate.events, ...audit.all()]),
      };
      const ops = [{ op: 'replace', collection: 'reports', doc: next, expectedVersion: report.version }];
      if (actor.id !== report.submittedBy) {
        ops.push({ op: 'create', collection: 'notifications', doc: notice({ type: 'report_corrected', subjectType: 'report', subjectId: report.id, jurisdiction: report.jurisdiction, audienceRef: report.submittedBy, priorityBand: next.priorityBand, createdBy: actor.id, at }) });
      }
      await store.commit(ops);
      return { report: publicView(next), task: null };
    }

    const status = decision === 'approve' ? 'approved' : 'rejected';
    const decisionRecord = { ...gate.item.decision, noteLength: note.text.length };
    const ops = [];
    let task = null;
    const extraEvents = createAuditLog();
    if (decision === 'approve') {
      const { asset } = await findAsset(report.assetId);
      if (report.assessment.finding !== 'readable') {
        // The core refuses to build a task without a human-approved review item.
        const built = buildInspectionTask({ assetId: report.assetId, finding: report.assessment.finding }, report.assessment.priority, gate.item);
        const taskAudit = createAuditLog();
        taskAudit.append('task.created', actor.id, built.taskId, { reportId: report.id, band: built.priorityBand, finding: built.finding }, at);
        task = {
          ...built,
          id: built.taskId,
          reportId: report.id,
          jurisdiction: report.jurisdiction,
          segmentId: report.segmentId,
          zone: report.zone,
          signClass: report.signClass,
          priorityScore: report.priorityScore,
          status: 'open',
          outcome: null,
          notes: [],
          history: [historyEntry(at, 'created', actor, { toStatus: 'open' })],
          audit: chainAuditEvents([], taskAudit.all()),
          version: 1,
          createdAt: at,
          updatedAt: at,
        };
        ops.push({ op: 'create', collection: 'tasks', doc: task });
        ops.push({ op: 'create', collection: 'notifications', doc: notice({ type: 'task_created', subjectType: 'task', subjectId: task.id, jurisdiction: report.jurisdiction, audienceRole: 'inspector', priorityBand: task.priorityBand, createdBy: actor.id, at }) });
        extraEvents.append('task.linked', actor.id, report.id, { taskId: task.id }, at);
      }
      if (asset) {
        // Recording the approved inspection on the sign happens only after this human approval.
        const patch = { lastInspectedAt: report.observation.observedAt, lastCondition: report.observation.condition, lastReportId: report.id };
        ops.push(assetOverrideOp(asset, patch, { at, action: 'inspection_recorded', reportId: report.id, by: actor.id }, at));
      }
    }
    const next = {
      ...base,
      status,
      decision: decisionRecord,
      taskId: task ? task.id : null,
      history: [...report.history, historyEntry(at, status, actor, { revision: report.revision, fromStatus: 'pending_review', toStatus: status })],
      audit: chainAuditEvents(report.audit, [...gate.events, ...extraEvents.all()]),
    };
    ops.unshift({ op: 'replace', collection: 'reports', doc: next, expectedVersion: report.version });
    ops.push({ op: 'create', collection: 'notifications', doc: notice({ type: decision === 'approve' ? 'report_approved' : 'report_rejected', subjectType: 'report', subjectId: report.id, jurisdiction: report.jurisdiction, audienceRef: report.submittedBy, priorityBand: report.priorityBand, createdBy: actor.id, at }) });
    await store.commit(ops);
    return { report: publicView(next), task: task ? publicView(task) : null };
  }

  /* ---------------------------------------------------- tasks */

  async function listTasks(actor, { status, limit, cursor } = {}) {
    requireStaff(actor);
    const statusFilter = checkStatusFilter(status, TASK_STATUSES);
    const page = await store.list('tasks', { where: jurisdictionWhere(actor, statusFilter ? { status: statusFilter } : {}), limit, cursor });
    return { items: page.items.map((t) => publicView(t)), nextCursor: page.nextCursor };
  }

  const TASK_KEYS = Object.freeze(['status', 'outcome', 'note', 'expectedVersion']);

  async function updateTask(actor, taskId, raw) {
    requireStaff(actor);
    if (!isObject(raw)) fail('invalid_input', 'a JSON object is required', [{ field: 'body', code: 'invalid_body' }]);
    const errors = checkKeys(raw, TASK_KEYS);
    if (!TASK_STATUSES.includes(raw.status)) errors.push({ field: 'status', code: 'invalid_choice' });
    const closing = raw.status === 'completed' || raw.status === 'cancelled';
    const note = checkNote(raw.note, 'note', { required: closing });
    if (note.error) errors.push(note.error);
    if (raw.status === 'completed' && !TASK_OUTCOMES.includes(raw.outcome)) errors.push({ field: 'outcome', code: raw.outcome === undefined ? 'required' : 'invalid_choice' });
    if (raw.status !== 'completed' && raw.outcome !== undefined && raw.outcome !== null) errors.push({ field: 'outcome', code: 'unknown_field' });
    if (!Number.isInteger(raw.expectedVersion)) errors.push({ field: 'expectedVersion', code: 'required' });
    if (errors.length) fail('invalid_input', 'some fields are not valid', errors);

    const task = typeof taskId === 'string' && ID_RE.test(taskId) ? await store.get('tasks', taskId) : null;
    if (!task) fail('not_found', 'task not found');
    requireJurisdiction(actor, task.jurisdiction);
    if (!TASK_TRANSITIONS[task.status].includes(raw.status)) fail('invalid_transition', `a task cannot move from ${task.status} to ${raw.status}`);
    if (raw.status === 'cancelled' && actor.role !== 'supervisor') fail('forbidden', 'only a supervisor can cancel a task');
    if (task.version !== raw.expectedVersion) fail('version_conflict', 'the task changed since you loaded it');
    if (!verifyAuditTrail(task.audit).ok) fail('audit_broken', 'the task history failed its integrity check');

    const at = nowIso();
    const audit = createAuditLog();
    audit.append('task.status_changed', actor.id, task.id, { from: task.status, to: raw.status, outcome: raw.outcome || null, role: actor.role, noteLength: note.text.length }, at);
    const next = {
      ...task,
      status: raw.status,
      outcome: raw.status === 'completed' ? raw.outcome : task.outcome,
      notes: note.text ? [...(task.notes || []), { at, by: actor.id, role: actor.role, note: note.text }].slice(-50) : task.notes || [],
      history: [...task.history, historyEntry(at, 'status_changed', actor, { fromStatus: task.status, toStatus: raw.status, outcome: raw.outcome || null })],
      audit: chainAuditEvents(task.audit, audit.all()),
      version: task.version + 1,
      updatedAt: at,
    };
    const ops = [{ op: 'replace', collection: 'tasks', doc: next, expectedVersion: task.version }];
    if (closing) {
      ops.push({ op: 'create', collection: 'notifications', doc: notice({ type: 'task_status_changed', subjectType: 'task', subjectId: task.id, jurisdiction: task.jurisdiction, audienceRole: 'supervisor', priorityBand: task.priorityBand, status: raw.status, createdBy: actor.id, at }) });
    }
    await store.commit(ops);
    // A suggestion only: the inventory changes after a separate, approved change request.
    const suggestedChange = raw.outcome === 'confirmed_missing' ? { type: 'set_status', assetId: task.assetId, changes: { status: 'missing' }, taskId: task.id } : null;
    return { task: publicView(next), suggestedChange };
  }

  /* ---------------------------------------------------- inventory changes */

  async function listChanges(actor, { status, limit, cursor } = {}) {
    requireStaff(actor);
    const statusFilter = checkStatusFilter(status, CHANGE_STATUSES);
    const page = await store.list('changes', { where: jurisdictionWhere(actor, statusFilter ? { status: statusFilter } : {}), limit, cursor });
    return { items: page.items.map((c) => publicView(c)), nextCursor: page.nextCursor };
  }

  const CHANGE_KEYS = Object.freeze(['type', 'assetId', 'changes', 'reason', 'reportId', 'taskId']);
  const CHANGE_FIELDS = Object.freeze({
    set_status: ['status'],
    update_details: ['facingDeg', 'zone'],
    add_sign: ['segmentId', 'signClass', 'lat', 'lng', 'facingDeg', 'zone'],
  });

  function validateChangeFields(type, changes, errors) {
    if (!isObject(changes)) {
      errors.push({ field: 'changes', code: 'required' });
      return null;
    }
    errors.push(...checkKeys(changes, CHANGE_FIELDS[type] || [], 'changes.'));
    const out = {};
    if ('status' in changes || type === 'set_status') {
      if (!ASSET_STATUSES.includes(changes.status)) errors.push({ field: 'changes.status', code: 'invalid_choice' });
      else out.status = changes.status;
    }
    if ('facingDeg' in changes || type === 'add_sign') {
      const f = changes.facingDeg;
      if (typeof f !== 'number' || !Number.isInteger(f) || f < 0 || f >= 360) errors.push({ field: 'changes.facingDeg', code: 'out_of_range' });
      else out.facingDeg = f;
    }
    if ('zone' in changes || type === 'add_sign') {
      if (!ZONES.includes(changes.zone)) errors.push({ field: 'changes.zone', code: 'invalid_choice' });
      else out.zone = changes.zone;
    }
    if (type === 'add_sign') {
      if (!SIGN_CLASSES.includes(changes.signClass)) errors.push({ field: 'changes.signClass', code: 'invalid_choice' });
      else out.signClass = changes.signClass;
      const { lat, lng } = changes;
      if (typeof lat !== 'number' || !Number.isFinite(lat) || Math.abs(lat) > 90) errors.push({ field: 'changes.lat', code: 'out_of_range' });
      else out.lat = Math.round(lat * 1e6) / 1e6;
      if (typeof lng !== 'number' || !Number.isFinite(lng) || Math.abs(lng) > 180) errors.push({ field: 'changes.lng', code: 'out_of_range' });
      else out.lng = Math.round(lng * 1e6) / 1e6;
      if (typeof changes.segmentId !== 'string' || !ID_RE.test(changes.segmentId)) errors.push({ field: 'changes.segmentId', code: 'required' });
      else out.segmentId = changes.segmentId;
    }
    if (type === 'update_details' && !('facingDeg' in changes) && !('zone' in changes)) errors.push({ field: 'changes', code: 'required' });
    return out;
  }

  async function proposeChange(actor, raw) {
    requireStaff(actor);
    if (!isObject(raw)) fail('invalid_input', 'a JSON object is required', [{ field: 'body', code: 'invalid_body' }]);
    const errors = checkKeys(raw, CHANGE_KEYS);
    if (!CHANGE_TYPES.includes(raw.type)) errors.push({ field: 'type', code: 'invalid_choice' });
    const reason = checkNote(raw.reason, 'reason', { required: true });
    if (reason.error) errors.push(reason.error);
    for (const key of ['reportId', 'taskId']) {
      if (raw[key] !== undefined && raw[key] !== null && (typeof raw[key] !== 'string' || !ID_RE.test(raw[key]))) errors.push({ field: key, code: 'invalid_format' });
    }
    if (raw.type !== 'add_sign' && (typeof raw.assetId !== 'string' || !ID_RE.test(raw.assetId))) errors.push({ field: 'assetId', code: 'required' });
    if (raw.type === 'add_sign' && raw.assetId !== undefined) errors.push({ field: 'assetId', code: 'unknown_field' });
    const changes = CHANGE_TYPES.includes(raw.type) ? validateChangeFields(raw.type, raw.changes, errors) : null;
    if (errors.length) fail('invalid_input', 'some fields are not valid', errors);

    const at = nowIso();
    const { assets, segments } = await loadInventory();
    let jurisdiction;
    let assetId;
    let before = null;
    let segmentId;
    if (raw.type === 'add_sign') {
      const segment = segments.find((s) => s.segmentId === changes.segmentId);
      if (!segment) fail('invalid_input', 'unknown road segment', [{ field: 'changes.segmentId', code: 'not_found' }]);
      jurisdiction = segment.jurisdiction;
      segmentId = segment.segmentId;
      requireJurisdiction(actor, jurisdiction);
      if (segment.start && segment.end) {
        const point = { lat: changes.lat, lng: changes.lng };
        const near = Math.min(haversineMeters(point, segment.start), haversineMeters(point, segment.end));
        const span = haversineMeters(segment.start, segment.end);
        if (near > span + 500) fail('invalid_input', 'the location is far from this road segment', [{ field: 'changes.lat', code: 'far_from_segment' }]);
      }
      assetId = `RS-NEW-${stableHash(`${segmentId}|${changes.signClass}|${changes.lat}|${changes.lng}`)}`;
      if (assets.some((a) => a.assetId === assetId)) fail('duplicate', 'this sign is already in the inventory');
    } else {
      const asset = assets.find((a) => a.assetId === raw.assetId);
      if (!asset) fail('not_found', 'this sign is not in the inventory');
      requireJurisdiction(actor, asset.jurisdiction);
      jurisdiction = asset.jurisdiction;
      assetId = asset.assetId;
      segmentId = asset.segmentId;
      before = Object.fromEntries(Object.keys(changes).map((k) => [k, asset[k] ?? null]));
      if (Object.keys(changes).every((k) => asset[k] === changes[k])) fail('no_change', 'the inventory already has these values');
    }

    const changeId = `rsc-${stableHash(`${actor.id}|${raw.type}|${assetId}|${at}|${nonce()}`)}`;
    const audit = createAuditLog();
    audit.append('inventory.change_proposed', actor.id, changeId, { type: raw.type, assetId, role: actor.role }, at);
    const change = {
      id: changeId,
      schemaVersion: WORKFLOW_SCHEMA_VERSION,
      type: raw.type,
      assetId,
      segmentId,
      jurisdiction,
      changes,
      before,
      reason: reason.text,
      reportId: raw.reportId || null,
      taskId: raw.taskId || null,
      status: 'pending_approval',
      proposedBy: actor.id,
      proposedRole: actor.role,
      decision: null,
      history: [historyEntry(at, 'proposed', actor, { toStatus: 'pending_approval' })],
      audit: chainAuditEvents([], audit.all()),
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    await store.commit([
      { op: 'create', collection: 'changes', doc: change },
      { op: 'create', collection: 'notifications', doc: notice({ type: 'change_proposed', subjectType: 'change', subjectId: changeId, jurisdiction, audienceRole: 'supervisor', createdBy: actor.id, at }) },
    ]);
    return { change: publicView(change) };
  }

  const CHANGE_REVIEW_KEYS = Object.freeze(['decision', 'note', 'expectedVersion']);

  async function reviewChange(actor, changeId, raw) {
    requireStaff(actor);
    if (!isObject(raw)) fail('invalid_input', 'a JSON object is required', [{ field: 'body', code: 'invalid_body' }]);
    const errors = checkKeys(raw, CHANGE_REVIEW_KEYS);
    if (!['approve', 'reject'].includes(raw.decision)) errors.push({ field: 'decision', code: 'invalid_choice' });
    const note = checkNote(raw.note, 'note', { required: true });
    if (note.error) errors.push(note.error);
    if (!Number.isInteger(raw.expectedVersion)) errors.push({ field: 'expectedVersion', code: 'required' });
    if (errors.length) fail('invalid_input', 'some fields are not valid', errors);

    const change = typeof changeId === 'string' && ID_RE.test(changeId) ? await store.get('changes', changeId) : null;
    if (!change) fail('not_found', 'change request not found');
    requireJurisdiction(actor, change.jurisdiction);
    if (change.status !== 'pending_approval') fail('not_pending', `change request is ${change.status}`);
    if (change.version !== raw.expectedVersion) fail('version_conflict', 'the change request changed since you loaded it');
    if (!verifyAuditTrail(change.audit).ok) fail('audit_broken', 'the change request history failed its integrity check');
    if (actor.id === change.proposedBy) fail('four_eyes', 'a different person must approve or reject this change');

    const at = nowIso();
    const gate = runReviewGate({ subjectId: change.id, requiredRole: 'supervisor', actor, decision: raw.decision, note: note.text, at });
    const status = raw.decision === 'approve' ? 'approved' : 'rejected';
    const ops = [];
    if (status === 'approved') {
      const { assets } = await loadInventory();
      const entry = { at, action: `change_${change.type}`, changeId: change.id, by: actor.id };
      if (change.type === 'add_sign') {
        if (assets.some((a) => a.assetId === change.assetId)) fail('duplicate', 'this sign is already in the inventory');
        const asset = { assetId: change.assetId, ...change.changes, jurisdiction: change.jurisdiction, status: 'active', lastInspectedAt: null, chainageM: null, synthetic: false, source: 'field_inspection', history: [], overrideVersion: 0 };
        ops.push(assetOverrideOp(asset, { source: 'field_inspection' }, entry, at));
      } else {
        const asset = assets.find((a) => a.assetId === change.assetId);
        if (!asset) fail('not_found', 'this sign is no longer in the inventory');
        ops.push(assetOverrideOp(asset, change.changes, entry, at));
      }
    }
    const next = {
      ...change,
      status,
      decision: { ...gate.item.decision, noteLength: note.text.length, note: note.text },
      history: [...change.history, historyEntry(at, status, actor, { fromStatus: 'pending_approval', toStatus: status })],
      audit: chainAuditEvents(change.audit, gate.events),
      version: change.version + 1,
      updatedAt: at,
    };
    ops.unshift({ op: 'replace', collection: 'changes', doc: next, expectedVersion: change.version });
    ops.push({ op: 'create', collection: 'notifications', doc: notice({ type: status === 'approved' ? 'change_approved' : 'change_rejected', subjectType: 'change', subjectId: change.id, jurisdiction: change.jurisdiction, audienceRef: change.proposedBy, createdBy: actor.id, at }) });
    await store.commit(ops);
    return { change: publicView(next) };
  }

  /* ---------------------------------------------------- notifications */

  function visibleTo(actor, n) {
    if (n.audienceRef) return n.audienceRef === actor.id;
    return n.audienceRole === actor.role && canAccessJurisdiction(actor, n.jurisdiction);
  }

  async function listNotifications(actor, { limit = 50 } = {}) {
    requireStaff(actor);
    const lim = Math.min(100, Math.max(1, Number(limit) || 50));
    const [mine, forRole] = await Promise.all([
      store.list('notifications', { where: { audienceRef: actor.id }, limit: lim }),
      store.list('notifications', { where: jurisdictionWhere(actor, { audienceRole: actor.role }), limit: lim }),
    ]);
    const byId = new Map();
    for (const n of [...mine.items, ...forRole.items]) if (n.createdBy !== actor.id && visibleTo(actor, n)) byId.set(n.id, n);
    const items = [...byId.values()]
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
      .slice(0, lim)
      .map(({ readBy, ...rest }) => ({ ...rest, read: (readBy || []).includes(actor.id) }));
    return { items, unread: items.filter((n) => !n.read).length };
  }

  async function markNotificationRead(actor, notificationId) {
    requireStaff(actor);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const n = typeof notificationId === 'string' && ID_RE.test(notificationId) ? await store.get('notifications', notificationId) : null;
      if (!n || !visibleTo(actor, n)) fail('not_found', 'notification not found');
      if ((n.readBy || []).includes(actor.id)) return { notification: { id: n.id, read: true } };
      const next = { ...n, readBy: [...(n.readBy || []), actor.id].slice(-200), version: n.version + 1 };
      try {
        await store.replace('notifications', next, n.version);
        return { notification: { id: n.id, read: true } };
      } catch (err) {
        if (err?.code !== 'version_conflict' || attempt === 1) throw err;
      }
    }
    return { notification: { id: notificationId, read: true } };
  }

  /* ---------------------------------------------------- dashboard summary */

  async function summary(actor) {
    requireStaff(actor);
    const [reports, tasks, changes, notes] = await Promise.all([
      listAll(store, 'reports', jurisdictionWhere(actor, { status: 'pending_review' })),
      listAll(store, 'tasks', jurisdictionWhere(actor)),
      listAll(store, 'changes', jurisdictionWhere(actor, { status: 'pending_approval' })),
      listNotifications(actor),
    ]);
    const pendingByBand = { P1: 0, P2: 0, P3: 0, P4: 0 };
    for (const r of reports) if (r.priorityBand in pendingByBand) pendingByBand[r.priorityBand] += 1;
    return {
      actor: { ref: actor.id, role: actor.role, jurisdiction: actor.jurisdiction },
      reports: {
        pending: reports.length,
        pendingByBand,
        pendingSchoolZone: reports.filter((r) => r.zone === 'school_zone').length,
        pendingIntersection: reports.filter((r) => r.zone === 'intersection').length,
      },
      tasks: {
        open: tasks.filter((t) => t.status === 'open').length,
        inProgress: tasks.filter((t) => t.status === 'in_progress').length,
        completed: tasks.filter((t) => t.status === 'completed').length,
      },
      changes: { pending: changes.length },
      notifications: { unread: notes.unread },
      storage: { kind: store.kind || 'custom', persistent: Boolean(store.persistent) },
      inventory: { id: inventory.id || 'custom', synthetic: Boolean(inventory.synthetic) },
      versions: { rules: RULES_VERSION, workflow: WORKFLOW_VERSION },
      limits: { summaryScansAtMost: 500 },
    };
  }

  return {
    listSegments,
    listAssets,
    locateSign,
    submitReport,
    listReports,
    getReport,
    reviewReport,
    listTasks,
    updateTask,
    listChanges,
    proposeChange,
    reviewChange,
    listNotifications,
    markNotificationRead,
    summary,
  };
}
