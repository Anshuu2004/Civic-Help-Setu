/**
 * Duplicate grievance workflow (#2753).
 *
 * Application layer over the cross-channel duplicate detection core merged in #2870
 * (src/services/semanticDuplicateGrievanceService.js). It does not copy that module:
 * complaint validation, the hard rules, scoring, candidate search, the explanation
 * catalog hook, the review / undo / appeal state machine (createDuplicateCaseStore),
 * transitive groups, SHA-256 and the audit-chain check all come from there.
 *
 * What this layer adds, as the maintainer asked on #2753:
 *   - structured intake for four channels: web and mobile (filed by the citizen) and
 *     e-mail import and call centre (typed in by staff; no mail or telephony integration);
 *   - candidate retrieval through indexed store queries by ward, asset and time window,
 *     so detection never scans the whole complaint pool;
 *   - persistent complaints, candidate pairs and review decisions: each action loads the
 *     stored pair into the core case store (options.cases), applies the core rule and
 *     writes the result, its notifications and audit entries in one store transaction;
 *   - citizen tracking (by account or tracking code), correction, appeal and in-app
 *     notifications rendered in English, Hindi, Bengali or Tamil;
 *   - retention enforcement (text removal, expiry of unreviewed and rejected pairs and of
 *     notifications), both on read and through a batch run.
 *
 * Suggestions stay advisory. Nothing is merged: complaints are separate records, a link is
 * a reviewed pair, and both complainants keep their own complaint, updates and appeal right.
 * The built-in embedder of the core is lexical and does not match across languages.
 *
 * Every function is deterministic given its inputs and the store (time is injected).
 */
import {
  DEFAULT_CONFIG,
  DuplicateGrievanceError,
  MODEL_VERSION,
  RULE_VERSION,
  createDuplicateCaseStore,
  detectDuplicates,
  explainCandidate,
  redactText,
  scorePair,
  sha256Hex,
  validateComplaint,
  verifyAuditLog,
} from './semanticDuplicateGrievanceService.js';
import { COMPLAINT_LANGUAGES, explanationCatalog, notificationText, pickGrievanceLanguage } from '../data/duplicateGrievanceStrings.js';
import { DEMO_GRIEVANCE_ASSETS, DEMO_GRIEVANCE_WARDS, GRIEVANCE_CATEGORIES } from '../data/duplicateGrievanceWards.js';

export const WORKFLOW_VERSION = 'dup-grievance-workflow/1';
export const COMPLAINT_SCHEMA_VERSION = 1;

export const CITIZEN_CHANNELS = Object.freeze(['web', 'mobile']);
export const STAFF_CHANNELS = Object.freeze(['email_import', 'call_centre']);
export const STAFF_ROLES = Object.freeze(['intake', 'reviewer', 'supervisor', 'auditor']);
export const GRIEVANCE_ROLES = Object.freeze(['citizen', ...STAFF_ROLES]);

export const WORKFLOW_PERMISSIONS = Object.freeze({
  citizen: Object.freeze(['file_citizen', 'own_complaints', 'correct', 'appeal', 'claim', 'notifications']),
  intake: Object.freeze(['file_staff', 'list_complaints']),
  reviewer: Object.freeze(['list_complaints', 'queue', 'decide', 'undo', 'resolve_appeal', 'recheck']),
  supervisor: Object.freeze(['file_staff', 'list_complaints', 'queue', 'decide', 'undo', 'resolve_appeal', 'recheck', 'audit', 'retention']),
  auditor: Object.freeze(['audit']),
});

/** Workflow role -> role in the core ROLE_PERMISSIONS. Review actions run through the core rules. */
export const SERVICE_ROLE = Object.freeze({ citizen: 'citizen', reviewer: 'reviewer', supervisor: 'admin' });
const SYSTEM_ACTOR = Object.freeze({ id: 'system-duplicate-check', role: 'system' });

export const DEFAULT_RETENTION = Object.freeze({
  /** Complaint text is removed this many days after filing. Ids, ward, asset and status stay. */
  complaintTextDays: 365,
  /** Pairs nobody reviewed (from proposal) and rejected pairs (from the decision) are deleted after this. */
  unconfirmedPairDays: 90,
  /** In-app notifications are deleted after this. */
  notificationDays: 90,
  /** A complaint with an open appeal is held and checked again after this many days. */
  appealHoldDays: 30,
  /** Records handled per run and per kind. */
  batchSize: 200,
});

export const DEFAULT_WORKFLOW_OPTIONS = Object.freeze({
  /** Rows per indexed candidate query (ward + time window, optionally + asset). */
  retrievalLimit: 200,
  /** Staff may enter an e-mail or call received up to this many days ago. */
  maxStaffBackdateDays: 30,
  listLimitMax: 100,
  groupCap: 50,
  maxRevisions: 20,
});

export const NOTIFICATION_CODES = Object.freeze(['received', 'linked', 'unlinked', 'correction_saved', 'appeal_received', 'appeal_upheld', 'appeal_reversed']);

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const WARD_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
export const COMPLAINT_ID_RE = /^grv-[a-p]{20}$/;
export const PAIR_ID_RE = /^dup-grv-[a-p]{20}--grv-[a-p]{20}$/;
export const NOTIFICATION_ID_RE = /^ntf-[a-p]{24}$/;
export const TRACKING_CODE_RE = /^DG(-[A-P]{5}){4}$/;
const CLIENT_REQUEST_RE = /^[A-Za-z0-9_-]{8,64}$/;
const TEXT_MIN = 10;
const REASON_MIN = 5;
const REASON_MAX = 500;
export const MIN_SALT_LENGTH = 16;
export const DEV_REF_SALT = 'dup-grievance-development-only-salt';

const INTAKE_KEYS = new Set(['clientRequestId', 'channel', 'text', 'ward', 'assetId', 'category', 'language', 'receivedAt']);
const CORRECTION_KEYS = new Set(['text', 'ward', 'assetId', 'category', 'language', 'expectedVersion']);
const EDITABLE_FIELDS = Object.freeze(['text', 'ward', 'assetId', 'category', 'language']);
const LANGUAGE_CODES = new Set(COMPLAINT_LANGUAGES.map((l) => l.code));

const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const ok = (extra = {}) => ({ ok: true, ...extra });
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

// ---------------------------------------------------------------------------
// Ids, salts and references
// ---------------------------------------------------------------------------

/** Id made of the letters a-p (hex digits mapped to letters), so it never looks like a phone number. */
export function letterId(prefix, seed, length = 20) {
  const hex = sha256Hex(String(seed)).slice(0, length);
  return `${prefix}${hex.replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)))}`;
}

const isDeployedEnv = (env) => env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';

/**
 * Salt for pseudonymous account references and tracking codes (GRIEVANCE_REF_SALT).
 * Fails closed: null when it is set but shorter than 16 characters, and null in production
 * or preview when it is missing. Local development without it uses a fixed development salt.
 */
export function resolveRefSalt(env = {}) {
  const raw = env.GRIEVANCE_REF_SALT;
  if (typeof raw === 'string' && raw.length >= MIN_SALT_LENGTH) return raw;
  if (typeof raw === 'string' && raw.length > 0) return null;
  return isDeployedEnv(env) ? null : DEV_REF_SALT;
}

function requireSalt(salt) {
  if (typeof salt !== 'string' || salt.length < MIN_SALT_LENGTH) throw new Error('a salt of at least 16 characters is required');
}

/** Pseudonymous account reference stored instead of the sign-in account id. */
export function pseudonymousRef(actorId, salt) {
  if (typeof actorId !== 'string' || !actorId) throw new Error('actorId required');
  requireSalt(salt);
  return letterId('usr-', `${salt}:actor:${actorId}`, 24);
}

/** Tracking code for a complaint, e.g. DG-ABCDE-FGHIJ-KLMNO-PABCD. Derived, never stored. */
export function trackingCodeFor(complaintId, salt) {
  requireSalt(salt);
  const letters = sha256Hex(`${salt}:tracking:${complaintId}`).slice(0, 20).replace(/[0-9a-f]/g, (c) => String.fromCharCode(65 + parseInt(c, 16)));
  return `DG-${letters.slice(0, 5)}-${letters.slice(5, 10)}-${letters.slice(10, 15)}-${letters.slice(15, 20)}`;
}

/** What the store keeps to find a complaint by its code (a hash of the code). */
export const trackingKeyFor = (code) => sha256Hex(`dup-grievance-tracking:${code}`);

export function normalizeTrackingCode(raw) {
  const code = typeof raw === 'string' ? raw.trim().toUpperCase().replace(/\s+/g, '') : '';
  return TRACKING_CODE_RE.test(code) ? code : null;
}

/** Short reference shown to people, e.g. "GRV-KMNPAB". */
export const complaintRef = (complaintId) => `GRV-${String(complaintId).slice(-6).toUpperCase()}`;

export function pairIdFor(idA, idB) {
  const [x, y] = [idA, idB].sort();
  return `dup-${x}--${y}`;
}

// ---------------------------------------------------------------------------
// Roles and jurisdiction (from server-side account metadata only)
// ---------------------------------------------------------------------------

/**
 * Workflow role from Clerk publicMetadata, which only the backend can change.
 * `grievanceRole` (intake, reviewer, supervisor, auditor) wins; an app admin without it
 * is a supervisor; every other signed-in account is a citizen.
 */
export function resolveGrievanceRole(publicMetadata, appRole) {
  const raw = publicMetadata && publicMetadata.grievanceRole;
  if (typeof raw === 'string' && STAFF_ROLES.includes(raw.trim().toLowerCase())) return raw.trim().toLowerCase();
  return appRole === 'admin' ? 'supervisor' : 'citizen';
}

/**
 * Wards a staff account works in: '*' for all, or a list of ward ids from
 * `grievanceWards` (array or comma list) or `jurisdiction`. Citizens and staff without
 * any get an empty list (they see no ward data). App admins without one get '*'.
 */
export function resolveGrievanceJurisdiction(publicMetadata, role, appRole) {
  if (role === 'citizen') return [];
  const meta = publicMetadata || {};
  const raw = meta.grievanceWards !== undefined ? meta.grievanceWards : meta.jurisdiction;
  if (typeof raw === 'string' && raw.trim() === '*') return '*';
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const wards = [...new Set(list.map((w) => String(w).trim()).filter((w) => WARD_ID_RE.test(w)))].slice(0, 20);
  if (wards.length) return wards;
  return appRole === 'admin' ? '*' : [];
}

export function can(actor, permission) {
  return Boolean(actor && typeof actor.ref === 'string' && (WORKFLOW_PERMISSIONS[actor.role] || []).includes(permission));
}

export function inJurisdiction(actor, ward) {
  if (!actor) return false;
  if (actor.jurisdiction === '*') return true;
  return Array.isArray(actor.jurisdiction) && actor.jurisdiction.includes(ward);
}

// ---------------------------------------------------------------------------
// Personal data and input checks
// ---------------------------------------------------------------------------

const PERSONAL_KEY_RE = /(name|phone|mobile|e-?mail|address|aadhaa?r|contact|birth|gender|caste|religion|photo|selfie|attachment)/i;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const DATE_TIME_RE = /\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{1,2}:\d{2}\b/g;
// 10 or more digits, optionally split by single spaces or dashes: phone numbers, 12-digit ids.
const LONG_NUMBER_RE = /\+?\d(?:[\s-]?\d){9,}/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;

function looksPersonal(text) {
  const t = String(text).replace(DATE_TIME_RE, ' ');
  return EMAIL_RE.test(t) || LONG_NUMBER_RE.test(t) || PAN_RE.test(t);
}

/**
 * Paths of personal data in a request body: personal field names anywhere, and values with
 * an e-mail address, a phone-like or 12-digit number, or a PAN-like code. Dates and times
 * are not counted as numbers.
 */
export function findPersonalData(value, path = '$', out = [], depth = 0) {
  if (depth > 6 || out.length >= 10) return out;
  if (typeof value === 'string') {
    if (looksPersonal(value)) out.push(path);
  } else if (Array.isArray(value)) {
    value.slice(0, 50).forEach((v, i) => findPersonalData(v, `${path}[${i}]`, out, depth + 1));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (PERSONAL_KEY_RE.test(k)) out.push(`${path}.${k}`);
      else findPersonalData(v, `${path}.${k}`, out, depth + 1);
    }
  }
  return out;
}

function cleanReason(reason) {
  const r = typeof reason === 'string' ? reason.trim() : '';
  return r.length >= REASON_MIN && r.length <= REASON_MAX ? r : null;
}

/** Field checks shared by intake and correction. Pushes field codes to `errors`. */
function checkFields(v, { wards, assets, maxTextLength }, errors) {
  if (typeof v.text !== 'string' || v.text.trim().length < TEXT_MIN || v.text.length > maxTextLength) errors.push('text');
  const ward = wards.find((w) => w.id === v.ward);
  if (!ward) errors.push('ward');
  if (v.assetId !== null && v.assetId !== undefined && v.assetId !== '') {
    const asset = assets.find((a) => a.id === v.assetId);
    if (!asset || (ward && asset.ward !== ward.id)) errors.push('assetId');
  }
  if (!GRIEVANCE_CATEGORIES.includes(v.category)) errors.push('category');
  if (v.language !== null && v.language !== undefined && v.language !== '' && !LANGUAGE_CODES.has(v.language)) errors.push('language');
}

/**
 * Validate an intake request. Citizens may use web or mobile; staff may use e-mail import or
 * call centre and may give the time the e-mail or call was received (up to 30 days back).
 * Returns { ok, errors, value } where value holds only the whitelisted fields.
 */
export function validateIntake(body, { role, wards, assets, nowMs, options = DEFAULT_WORKFLOW_OPTIONS, config = DEFAULT_CONFIG }) {
  const errors = [];
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  for (const key of Object.keys(b)) if (!INTAKE_KEYS.has(key)) errors.push(`unknown:${key.slice(0, 40)}`);
  if (typeof b.clientRequestId !== 'string' || !CLIENT_REQUEST_RE.test(b.clientRequestId)) errors.push('clientRequestId');
  const staff = role !== 'citizen';
  if (!(staff ? STAFF_CHANNELS : CITIZEN_CHANNELS).includes(b.channel)) errors.push('channel');
  checkFields(b, { wards, assets, maxTextLength: config.maxTextLength }, errors);
  let createdAtMs = nowMs;
  if (b.receivedAt !== undefined && b.receivedAt !== null && b.receivedAt !== '') {
    const t = typeof b.receivedAt === 'string' && b.receivedAt.length <= 40 ? Date.parse(b.receivedAt) : NaN;
    if (!staff || !Number.isFinite(t) || t > nowMs + 5 * 60000 || t < nowMs - options.maxStaffBackdateDays * DAY_MS) errors.push('receivedAt');
    else createdAtMs = Math.min(t, nowMs);
  }
  if (errors.length) return { ok: false, errors, value: null };
  return {
    ok: true,
    errors: [],
    value: {
      clientRequestId: b.clientRequestId,
      channel: b.channel,
      text: b.text.trim(),
      ward: b.ward,
      assetId: b.assetId || null,
      category: b.category,
      language: b.language || null,
      createdAtMs,
      receivedAt: staff && b.receivedAt ? String(b.receivedAt) : null,
    },
  };
}

/** The complaint as the core service expects it (its whitelist). */
export function toServiceComplaint(record) {
  return {
    id: record.complaintId,
    channel: record.channel,
    text: record.text,
    ward: record.ward,
    assetId: record.assetId,
    language: record.language,
    createdAt: record.createdAtMs,
  };
}

const textVisible = (c, nowMs) => Boolean(c && !c.textPurged && typeof c.text === 'string' && nowMs < c.textPurgeAtMs);
const recordLive = (r, nowMs) => Boolean(r) && (r.deleteAtMs === null || r.deleteAtMs === undefined || nowMs < r.deleteAtMs);

// ---------------------------------------------------------------------------
// Audit chain (same body and hash rule as the core's audit log, keys in sorted order so the
// chain still verifies after a store returns fields in another order)
// ---------------------------------------------------------------------------

const sortKeys = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
const AUDIT_TYPE_RE = /^[a-z0-9_]{1,40}$/;

export function chainAuditEntry(head, { type, at, caseId = null, complaintId = null, actorRef = null, actorRole = null, data = {} }) {
  if (!AUDIT_TYPE_RE.test(String(type))) throw new Error('bad audit type');
  const extra = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (['string', 'number', 'boolean'].includes(typeof v) || v === null) extra[k] = typeof v === 'string' ? v.slice(0, 200) : v;
  }
  const body = sortKeys({
    ...extra,
    seq: (head ? head.seq : 0) + 1,
    at,
    type,
    caseId,
    complaintId,
    actorId: actorRef,
    actorRole,
    modelVersion: MODEL_VERSION,
    ruleVersion: RULE_VERSION,
    workflowVersion: WORKFLOW_VERSION,
    prevHash: head ? head.hash : '0'.repeat(64),
  });
  return { ...body, hash: sha256Hex(JSON.stringify(body)) };
}

/** Check a window of the chain (oldest first) with the core's verifyAuditLog. */
export function verifyWorkflowAudit(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const normalized = list.map((e) => {
    const { hash, ...rest } = e || {};
    return { ...sortKeys(rest), hash };
  });
  const result = verifyAuditLog(normalized);
  return { ...result, checked: list.length, firstSeq: list.length ? list[0].seq : null, lastSeq: list.length ? list[list.length - 1].seq : null };
}

/** Re-chain the events a core case store recorded during one action into the store's chain. */
function appendServiceAudit(tx, caseStore, actorRole) {
  for (const e of caseStore.auditLog()) {
    const data = {};
    for (const k of ['score', 'band', 'detectionModel', 'detectionRules', 'permission']) if (e[k] !== undefined) data[k] = e[k];
    tx.appendAudit({ type: e.type, at: e.at, caseId: e.caseId, actorRef: e.actorId, actorRole: e.actorId === SYSTEM_ACTOR.id ? 'system' : actorRole || e.actorRole, data });
  }
}

// ---------------------------------------------------------------------------
// Records and views
// ---------------------------------------------------------------------------

export function buildComplaintRecord({ id, value, actor, nowMs, trackingKey, payloadHash, retention = DEFAULT_RETENTION }) {
  const staff = actor.role !== 'citizen';
  return {
    complaintId: id,
    schemaVersion: COMPLAINT_SCHEMA_VERSION,
    workflowVersion: WORKFLOW_VERSION,
    channel: value.channel,
    text: value.text,
    ward: value.ward,
    assetId: value.assetId,
    assetKey: value.assetId || 'none',
    category: value.category,
    language: value.language,
    createdAtMs: value.createdAtMs,
    recordedAtMs: nowMs,
    enteredBy: staff ? 'staff' : 'citizen',
    enteredByRef: staff ? actor.ref : null,
    ownerRef: staff ? null : actor.ref,
    trackingKey,
    payloadHash,
    triage: 'automatic',
    detection: { status: 'pending', atMs: null, candidates: 0, proposed: 0, retrieved: 0, truncated: false, strategy: null, modelVersion: MODEL_VERSION, ruleVersion: RULE_VERSION },
    revisions: [],
    textPurged: false,
    textPurgedAtMs: null,
    textPurgeAtMs: value.createdAtMs + retention.complaintTextDays * DAY_MS,
    version: 1,
    updatedAtMs: nowMs,
  };
}

function buildNotification({ complaintId, code, caseId = null, atMs, nonce, retention }) {
  return {
    id: letterId('ntf-', `${complaintId}:${code}:${caseId}:${atMs}:${nonce}`, 24),
    complaintId,
    code,
    caseId,
    createdAtMs: atMs,
    deleteAtMs: atMs + retention.notificationDays * DAY_MS,
    readAtMs: null,
  };
}

function round(x, digits = 1) {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}

/** The matching constraints that applied to a pair, for the staff dashboard. */
function pairConstraints(a, b, candidate, cfg, strategy) {
  return {
    ward: a.ward,
    wardRule: 'same_ward_required',
    assetRule: candidate.components.asset === 1 ? 'same_asset' : 'asset_unknown',
    hoursApart: round(Math.abs(a.createdAtMs - b.createdAtMs) / HOUR_MS),
    timeWindowHours: cfg.timeWindowHours,
    suggestMin: cfg.suggestMin,
    reviewMin: cfg.reviewMin,
    weightSemantic: cfg.weights.semantic,
    weightAsset: cfg.weights.asset,
    weightTime: cfg.weights.time,
    retrieval: strategy,
  };
}

function buildPairRecord(view, { incoming, other, candidate, detection, retrieval, at, cfg, retention }) {
  const byId = { [incoming.complaintId]: incoming, [other.complaintId]: other };
  const first = byId[view.complaintId];
  const second = byId[view.matchedId];
  return {
    ...view,
    pairId: view.caseId,
    complaintIds: [view.complaintId, view.matchedId].sort(),
    ward: incoming.ward,
    channels: [first.channel, second.channel],
    languages: [first.language || 'unknown', second.language || 'unknown'],
    sameWard: Boolean(candidate.sameWard),
    degraded: Boolean(candidate.degraded),
    explanationCodes: candidate.explanation.map((e) => e.code),
    constraints: pairConstraints(incoming, other, candidate, cfg, retrieval.strategy),
    detectionStatus: detection.status,
    excluded: { ...detection.excluded },
    retrieved: retrieval.fetched,
    createdAtMs: at,
    updatedAtMs: at,
    deleteAtMs: at + retention.unconfirmedPairDays * DAY_MS,
    appealStatus: null,
    recheck: null,
    version: 1,
  };
}

/** Text explanation in the reader's language, through the core's replaceable catalog. */
export function explainPair(pair, lang) {
  return explainCandidate({ components: pair.components, sameWard: pair.sameWard }, explanationCatalog(lang));
}

function citizenLinkView(pair, complaintId) {
  return {
    pairId: pair.pairId,
    status: pair.status,
    decidedAt: pair.status === 'pending' ? null : iso(pair.updatedAtMs),
    appeal: pair.appeal ? { status: pair.appeal.status, mine: pair.appeal.by === complaintId } : null,
    canAppeal: pair.status === 'confirmed' && !(pair.appeal && pair.appeal.status === 'open'),
  };
}

/** What the owner of a complaint sees. No other complainant's data. */
export function ownerComplaintView(c, pairs, nowMs, salt) {
  const visible = textVisible(c, nowMs);
  return {
    complaintId: c.complaintId,
    ref: complaintRef(c.complaintId),
    trackingCode: salt ? trackingCodeFor(c.complaintId, salt) : null,
    channel: c.channel,
    text: visible ? c.text : null,
    textRemoved: !visible,
    ward: c.ward,
    assetId: c.assetId,
    category: c.category,
    language: c.language,
    receivedAt: iso(c.createdAtMs),
    revisions: (c.revisions || []).map((r) => ({ at: iso(r.atMs), fields: [...r.fields] })),
    links: pairs.filter((p) => recordLive(p, nowMs)).map((p) => citizenLinkView(p, c.complaintId)),
    version: c.version,
  };
}

/** Public view by tracking code: status only, no text and no other complaint's data. */
export function trackingView(c, pairs, notifications, nowMs, lang) {
  return {
    ref: complaintRef(c.complaintId),
    channel: c.channel,
    ward: c.ward,
    category: c.category,
    receivedAt: iso(c.createdAtMs),
    corrections: (c.revisions || []).length,
    inAccount: Boolean(c.ownerRef),
    links: pairs.filter((p) => recordLive(p, nowMs)).map((p) => {
      const v = citizenLinkView(p, c.complaintId);
      return { status: v.status, decidedAt: v.decidedAt, appeal: v.appeal };
    }),
    notifications: notifications.map((n) => renderNotification(n, lang)),
  };
}

/** What staff see of a complaint. Text goes through the core redaction again. No account refs. */
export function staffComplaintView(c, nowMs) {
  const visible = textVisible(c, nowMs);
  return {
    complaintId: c.complaintId,
    ref: complaintRef(c.complaintId),
    channel: c.channel,
    enteredBy: c.enteredBy,
    text: visible ? redactText(c.text).replace(/\s+/g, ' ').trim() : null,
    textRemoved: !visible,
    ward: c.ward,
    assetId: c.assetId,
    category: c.category,
    language: c.language,
    receivedAt: iso(c.createdAtMs),
    triage: c.triage,
    detection: { ...c.detection, at: iso(c.detection && c.detection.atMs) },
    corrections: (c.revisions || []).length,
    lastCorrectedFields: c.revisions && c.revisions.length ? [...c.revisions[c.revisions.length - 1].fields] : [],
    inAccount: Boolean(c.ownerRef),
    version: c.version,
  };
}

export function staffPairView(pair, complaints, actor, nowMs, lang) {
  return {
    pairId: pair.pairId,
    status: pair.status,
    score: pair.score,
    band: pair.band,
    components: { ...pair.components },
    degraded: Boolean(pair.degraded),
    detectionStatus: pair.detectionStatus,
    modelVersion: pair.modelVersion,
    ruleVersion: pair.ruleVersion,
    channels: [...pair.channels],
    languages: [...pair.languages],
    crossLanguage: pair.languages[0] !== pair.languages[1],
    explanation: explainPair(pair, lang),
    constraints: { ...pair.constraints },
    excluded: { ...pair.excluded },
    retrieved: pair.retrieved,
    recheck: pair.recheck ? { ...pair.recheck, at: iso(pair.recheck.atMs) } : null,
    createdAt: iso(pair.createdAtMs),
    updatedAt: iso(pair.updatedAtMs),
    decidedBy: pair.decidedBy,
    decidedByYou: Boolean(actor && pair.decidedBy && pair.decidedBy === actor.ref),
    decisionReason: pair.decisionReason,
    appeal: pair.appeal ? { status: pair.appeal.status, reason: pair.appeal.reason, at: iso(pair.appeal.at), resolvedBy: pair.appeal.resolvedBy, resolution: pair.appeal.resolution || null } : null,
    history: (pair.history || []).map((h) => ({ at: iso(h.at), action: h.action, by: h.by, ...(h.reason ? { reason: h.reason } : {}) })),
    complaints: complaints.map((c) => (c ? staffComplaintView(c, nowMs) : null)),
    version: pair.version,
  };
}

export function renderNotification(n, lang) {
  const ref = complaintRef(n.complaintId);
  return {
    id: n.id,
    complaintRef: ref,
    code: n.code,
    message: notificationText(n.code, lang, { ref }) || n.code,
    createdAt: iso(n.createdAtMs),
    read: n.readAtMs !== null && n.readAtMs !== undefined,
  };
}

/** Matching constraints as shown in the configuration and on the dashboard. */
export function matchingConstraints(config = DEFAULT_CONFIG, options = DEFAULT_WORKFLOW_OPTIONS) {
  return {
    sameWardRequired: true,
    assetRule: 'same asset, or asset not given on at least one complaint',
    timeWindowHours: config.timeWindowHours,
    suggestMin: config.suggestMin,
    reviewMin: config.reviewMin,
    weights: { ...config.weights },
    maxCandidates: config.maxCandidates,
    retrievalLimitPerQuery: options.retrievalLimit,
    modelVersion: MODEL_VERSION,
    ruleVersion: RULE_VERSION,
    embedder: 'lexical (hashed word and character n-grams); does not match across languages',
  };
}

const SERVICE_ERROR_CODES = { forbidden: 'forbidden', bad_state: 'bad_state', bad_reason: 'invalid_reason', bad_outcome: 'invalid_outcome', not_found: 'not_found' };

function parseLimit(value, fallback, max) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback;
}

// ---------------------------------------------------------------------------
// The workflow
// ---------------------------------------------------------------------------

/**
 * createDuplicateGrievanceWorkflow({ store, salt, wards, assets, config, retention, options, nowMs })
 *
 * `store` implements the interface in src/services/duplicateGrievanceMemoryStore.js
 * (memory) and api/_lib/duplicateGrievanceStore.js (Firestore). `actor` arguments are
 * { ref, role, jurisdiction } built by the API from the verified session.
 * Every method returns { ok: true, ... } or { ok: false, code, errors? }.
 */
export function createDuplicateGrievanceWorkflow({
  store,
  salt,
  wards = DEMO_GRIEVANCE_WARDS,
  assets = DEMO_GRIEVANCE_ASSETS,
  config = {},
  retention = {},
  options = {},
  nowMs = () => Date.now(),
} = {}) {
  if (!store) throw new Error('store required');
  requireSalt(salt);
  const cfg = { ...DEFAULT_CONFIG, ...config, weights: { ...DEFAULT_CONFIG.weights, ...(config.weights || {}) } };
  const keep = { ...DEFAULT_RETENTION, ...retention };
  const opt = { ...DEFAULT_WORKFLOW_OPTIONS, ...options };
  const serviceOptions = { config: cfg };
  const windowMs = cfg.timeWindowHours * HOUR_MS;

  const audit = async (fields) => store.runInTransaction(async (tx) => { tx.appendAudit(fields); });
  const denied = (actor, permission, at, ids = {}) => audit({ type: 'denied', at, actorRef: actor && actor.ref ? actor.ref : null, actorRole: actor ? actor.role : null, ...ids, data: { permission } });

  async function livePairsFor(complaintId, at) {
    const rows = await store.listPairsForComplaint(complaintId, { limit: 50 });
    return rows.filter((p) => recordLive(p, at)).sort((x, y) => y.createdAtMs - x.createdAtMs || (x.pairId < y.pairId ? -1 : 1));
  }

  /**
   * Candidate retrieval through indexed queries: same ward and inside the time window, and
   * with an asset, only the same asset or complaints without one. This is exactly the set
   * the core hard rules can accept, so nothing that could match is left out, up to the
   * per-query limit (reported as `truncated`).
   */
  async function retrieveCandidates(complaint, at) {
    const range = { ward: complaint.ward, fromMs: complaint.createdAtMs - windowMs, toMs: complaint.createdAtMs + windowMs, limit: opt.retrievalLimit };
    const queries = complaint.assetId
      ? [{ ...range, assetKey: complaint.assetId }, { ...range, assetKey: 'none' }]
      : [range];
    const results = await Promise.all(queries.map((q) => store.listCandidateComplaints(q)));
    const byId = new Map();
    for (const rows of results) for (const r of rows) if (r.complaintId !== complaint.complaintId && textVisible(r, at)) byId.set(r.complaintId, r);
    return {
      strategy: complaint.assetId ? 'ward+asset+time' : 'ward+time',
      queries: queries.length,
      fetched: byId.size,
      truncated: results.some((rows) => rows.length >= opt.retrievalLimit),
      fromMs: range.fromMs,
      toMs: range.toMs,
      byId,
      pool: [...byId.values()].map(toServiceComplaint),
    };
  }

  /**
   * Run duplicate detection for one stored complaint and save new candidate pairs.
   * Existing pairs are never changed by detection, except that a pending pair gets a fresh
   * `recheck` (after a correction a reviewer can see that it no longer passes the rules).
   */
  async function runDetection(complaintId, { trigger = 'intake', actor = null } = {}) {
    const at = nowMs();
    const complaint = await store.getComplaint(complaintId);
    if (!complaint) return fail('not_found');
    if (!textVisible(complaint, at)) return ok({ status: 'skipped', reason: 'text_removed', candidates: [] });
    const retrieval = await retrieveCandidates(complaint, at);
    const detection = detectDuplicates(toServiceComplaint(complaint), retrieval.pool, serviceOptions);
    const existingForComplaint = await livePairsFor(complaintId, at);
    const candidateIds = new Set(detection.candidates.map((c) => pairIdFor(complaintId, c.complaintId)));
    const toRecheck = existingForComplaint.filter((p) => p.status === 'pending' && !candidateIds.has(p.pairId));

    return store.runInTransaction(async (tx) => {
      const current = await tx.getComplaint(complaintId);
      if (!current) return fail('not_found');
      const existing = await Promise.all(detection.candidates.map((c) => tx.getPair(pairIdFor(complaintId, c.complaintId))));
      const recheckRows = await Promise.all(toRecheck.map(async (p) => {
        const pair = await tx.getPair(p.pairId);
        const otherId = pair ? pair.complaintIds.find((id) => id !== complaintId) : null;
        return { pair, other: otherId ? await tx.getComplaint(otherId) : null };
      }));

      const caseStore = createDuplicateCaseStore({ ...serviceOptions, cases: existing.filter((p) => p && recordLive(p, at)), now: () => at });
      const proposed = [];
      detection.candidates.forEach((cand, i) => {
        const prior = existing[i] && recordLive(existing[i], at) ? existing[i] : null;
        if (prior) {
          if (prior.status === 'pending') {
            tx.putPair({ ...prior, recheck: { atMs: at, trigger, pass: true, score: cand.score, band: cand.band, reasons: [] }, updatedAtMs: at, version: prior.version + 1 });
          }
          return;
        }
        const view = caseStore.propose(SYSTEM_ACTOR, detection, cand);
        const other = retrieval.byId.get(cand.complaintId);
        tx.putPair(buildPairRecord(view, { incoming: current, other, candidate: cand, detection, retrieval, at, cfg, retention: keep }));
        proposed.push(view.caseId);
      });
      for (const { pair, other } of recheckRows) {
        if (!pair || pair.status !== 'pending' || !other) continue;
        const r = textVisible(other, at)
          ? scorePair(toServiceComplaint(current), toServiceComplaint(other), serviceOptions)
          : { pass: false, score: 0, band: 'none', reasons: ['text_removed'] };
        tx.putPair({ ...pair, recheck: { atMs: at, trigger, pass: r.pass && r.band !== 'none', score: r.score, band: r.band, reasons: [...r.reasons] }, updatedAtMs: at, version: pair.version + 1 });
      }
      appendServiceAudit(tx, caseStore, 'system');

      const manual = detection.status === 'unavailable' || detection.status === 'invalid';
      tx.putComplaint({
        ...current,
        triage: manual ? 'manual' : current.triage,
        detection: {
          status: detection.status,
          atMs: at,
          candidates: detection.candidates.length,
          proposed: proposed.length,
          retrieved: retrieval.fetched,
          truncated: retrieval.truncated,
          strategy: retrieval.strategy,
          modelVersion: detection.modelVersion,
          ruleVersion: detection.ruleVersion,
        },
        updatedAtMs: at,
        version: current.version + 1,
      });
      tx.appendAudit({
        type: 'detection_run',
        at,
        complaintId,
        actorRef: actor ? actor.ref : SYSTEM_ACTOR.id,
        actorRole: actor ? actor.role : 'system',
        data: { trigger, status: detection.status, retrieved: retrieval.fetched, truncated: retrieval.truncated, candidates: detection.candidates.length, proposed: proposed.length },
      });
      return ok({
        status: detection.status,
        manualTriage: manual,
        retrieval: { strategy: retrieval.strategy, queries: retrieval.queries, fetched: retrieval.fetched, truncated: retrieval.truncated, from: iso(retrieval.fromMs), to: iso(retrieval.toMs) },
        excluded: { ...detection.excluded },
        candidates: detection.candidates.map((c) => ({ pairId: pairIdFor(complaintId, c.complaintId), score: c.score, band: c.band, channel: c.channel })),
        proposed,
      });
    });
  }

  /** Load a pair, check scope, run one core case-store action and save everything in one transaction. */
  async function pairAction(actor, pairId, permission, act) {
    if (!PAIR_ID_RE.test(String(pairId))) return fail('invalid_id');
    const at = nowMs();
    if (!can(actor, permission)) {
      await denied(actor, permission, at, { caseId: pairId });
      return fail('forbidden');
    }
    return store.runInTransaction(async (tx) => {
      const pair = await tx.getPair(pairId);
      if (!recordLive(pair, at)) return fail('not_found');
      const reads = act.read ? await act.read(tx, pair) : {};
      const scopeOk = actor.role === 'citizen' ? reads.owner === true : inJurisdiction(actor, pair.ward);
      if (!scopeOk) {
        tx.appendAudit({ type: 'denied', at, caseId: pairId, actorRef: actor.ref, actorRole: actor.role, data: { permission: actor.role === 'citizen' ? `${permission}_not_owner` : `${permission}_wrong_ward` } });
        return fail(actor.role === 'citizen' ? 'forbidden' : 'wrong_jurisdiction');
      }
      if (act.expectedVersion !== undefined && act.expectedVersion !== pair.version) return fail('stale_version');
      const caseStore = createDuplicateCaseStore({ ...serviceOptions, cases: [pair], now: () => at });
      let view;
      try {
        view = act.run(caseStore, { id: actor.ref, role: SERVICE_ROLE[actor.role] || actor.role, ...(reads.complaintId ? { complaintId: reads.complaintId } : {}) });
      } catch (err) {
        if (!(err instanceof DuplicateGrievanceError)) throw err;
        appendServiceAudit(tx, caseStore, actor.role);
        return fail(SERVICE_ERROR_CODES[err.code] || 'request_failed');
      }
      const appealOpen = Boolean(view.appeal && view.appeal.status === 'open');
      let deleteAtMs = pair.deleteAtMs;
      if (view.status === 'confirmed' || view.status === 'undone') deleteAtMs = null;
      else if (view.status === 'rejected') deleteAtMs = at + keep.unconfirmedPairDays * DAY_MS;
      const updated = { ...pair, ...view, appealStatus: appealOpen ? 'open' : null, deleteAtMs, updatedAtMs: at, version: pair.version + 1 };
      tx.putPair(updated);
      let nonce = 0;
      for (const n of caseStore.notifications()) {
        tx.addNotification(buildNotification({ complaintId: n.to, code: n.code, caseId: pairId, atMs: at, nonce: `${updated.version}:${nonce += 1}`, retention: keep }));
      }
      for (const extra of act.notify ? act.notify(view, reads) : []) {
        tx.addNotification(buildNotification({ complaintId: extra.complaintId, code: extra.code, caseId: pairId, atMs: at, nonce: `${updated.version}:${nonce += 1}`, retention: keep }));
      }
      appendServiceAudit(tx, caseStore, actor.role);
      return ok({ pair: updated });
    });
  }

  async function loadComplaints(ids) {
    const unique = [...new Set(ids)];
    const rows = await Promise.all(unique.map((id) => store.getComplaint(id)));
    return new Map(unique.map((id, i) => [id, rows[i]]));
  }

  /** Complaint ids linked to `complaintId` through confirmed pairs, computed by the core's group(). */
  async function confirmedGroup(complaintId, at) {
    const seen = new Set([complaintId]);
    const queue = [complaintId];
    const cases = new Map();
    while (queue.length && seen.size < opt.groupCap) {
      const id = queue.shift();
      for (const p of await livePairsFor(id, at)) {
        if (p.status !== 'confirmed') continue;
        cases.set(p.pairId, p);
        for (const other of p.complaintIds) {
          if (!seen.has(other)) {
            seen.add(other);
            queue.push(other);
          }
        }
      }
    }
    return createDuplicateCaseStore({ ...serviceOptions, cases: [...cases.values()] }).group(complaintId);
  }

  function wardsFor(actor, requested) {
    if (requested !== undefined && requested !== null && requested !== '') {
      if (!wards.some((w) => w.id === requested)) return { error: 'unknown_ward' };
      if (!inJurisdiction(actor, requested)) return { error: 'wrong_jurisdiction' };
      return { wards: [requested] };
    }
    if (actor.jurisdiction === '*') return { wards: null };
    const list = Array.isArray(actor.jurisdiction) ? actor.jurisdiction.filter((w) => wards.some((x) => x.id === w)) : [];
    return list.length ? { wards: list } : { error: 'no_jurisdiction' };
  }

  async function listAcross(actor, query, fetch, sort) {
    const scope = wardsFor(actor, query.ward);
    if (scope.error) return scope;
    const limit = parseLimit(query.limit, 50, opt.listLimitMax);
    const rows = scope.wards === null
      ? await fetch({ ward: null, limit })
      : (await Promise.all(scope.wards.map((w) => fetch({ ward: w, limit })))).flat();
    return { rows: rows.sort(sort).slice(0, limit) };
  }

  return {
    config: cfg,
    retention: keep,
    options: opt,
    wards,
    assets,

    whoami(actor) {
      return ok({
        actor: { ref: actor.ref, role: actor.role, jurisdiction: actor.jurisdiction, permissions: [...(WORKFLOW_PERMISSIONS[actor.role] || [])] },
        storage: store.mode,
      });
    },

    /** Intake from any of the four channels. Detection runs after the complaint is saved. */
    async fileComplaint(actor, body) {
      const at = nowMs();
      const staff = actor.role !== 'citizen';
      if (!can(actor, staff ? 'file_staff' : 'file_citizen')) {
        await denied(actor, 'file', at);
        return fail('forbidden');
      }
      if (findPersonalData(body).length) return fail('personal_data_rejected');
      const v = validateIntake(body, { role: actor.role, wards, assets, nowMs: at, options: opt, config: cfg });
      if (!v.ok) return fail('invalid_complaint', { errors: v.errors });
      if (staff && !inJurisdiction(actor, v.value.ward)) {
        await denied(actor, 'file_wrong_ward', at);
        return fail('wrong_jurisdiction');
      }
      const id = letterId('grv-', `${actor.ref}:${v.value.clientRequestId}`, 20);
      const service = validateComplaint(toServiceComplaint({ complaintId: id, ...v.value }), cfg);
      if (!service.ok) return fail('invalid_complaint', { errors: service.errors });
      const { clientRequestId, createdAtMs, ...hashed } = v.value;
      const payloadHash = sha256Hex(JSON.stringify(sortKeys({ ...hashed, clientRequestId, createdAtMs: staff ? createdAtMs : null })));
      const code = trackingCodeFor(id, salt);

      const saved = await store.runInTransaction(async (tx) => {
        const existing = await tx.getComplaint(id);
        if (existing) return existing.payloadHash === payloadHash ? ok({ duplicate: true, complaint: existing }) : fail('conflict');
        const record = buildComplaintRecord({ id, value: v.value, actor, nowMs: at, trackingKey: trackingKeyFor(code), payloadHash, retention: keep });
        tx.putComplaint(record);
        tx.addNotification(buildNotification({ complaintId: id, code: 'received', atMs: at, nonce: 'intake', retention: keep }));
        tx.appendAudit({ type: 'complaint_received', at, complaintId: id, actorRef: actor.ref, actorRole: actor.role, data: { channel: record.channel, ward: record.ward, enteredBy: record.enteredBy } });
        return ok({ duplicate: false, complaint: record });
      });
      if (!saved.ok) return saved;

      // Detection runs after the complaint is saved, so a complaint is never lost when it fails.
      // Two complaints saved at the same time still meet: the later check sees the earlier one.
      const detection = !saved.duplicate || saved.complaint.detection.status === 'pending'
        ? await runDetection(id, { trigger: 'intake' }).catch(() => ({ ok: false, code: 'detection_deferred' }))
        : null;
      const complaint = (await store.getComplaint(id)) || saved.complaint;
      const result = {
        duplicate: saved.duplicate,
        trackingCode: code,
        detectionStatus: detection && detection.ok ? detection.status : complaint.detection.status,
      };
      if (staff) {
        return ok({
          ...result,
          complaint: staffComplaintView(complaint, at),
          detection: detection && detection.ok ? { retrieval: detection.retrieval, excluded: detection.excluded, candidates: detection.candidates } : null,
        });
      }
      return ok({ ...result, complaint: ownerComplaintView(complaint, await livePairsFor(id, at), at, salt) });
    },

    /** A citizen adds a staff-entered complaint to their account with its tracking code. */
    async claimComplaint(actor, body) {
      const at = nowMs();
      if (!can(actor, 'claim')) return fail('forbidden');
      const code = normalizeTrackingCode(body && body.trackingCode);
      if (!code) return fail('invalid_tracking_code');
      const found = await store.findComplaintByTrackingKey(trackingKeyFor(code));
      if (!found) return fail('not_found');
      return store.runInTransaction(async (tx) => {
        const c = await tx.getComplaint(found.complaintId);
        if (!c) return fail('not_found');
        if (c.ownerRef === actor.ref) return ok({ complaintId: c.complaintId, ref: complaintRef(c.complaintId), already: true });
        if (c.ownerRef) {
          tx.appendAudit({ type: 'denied', at, complaintId: c.complaintId, actorRef: actor.ref, actorRole: actor.role, data: { permission: 'claim_already_claimed' } });
          return fail('already_claimed');
        }
        tx.putComplaint({ ...c, ownerRef: actor.ref, updatedAtMs: at, version: c.version + 1 });
        tx.appendAudit({ type: 'complaint_claimed', at, complaintId: c.complaintId, actorRef: actor.ref, actorRole: actor.role, data: { channel: c.channel } });
        return ok({ complaintId: c.complaintId, ref: complaintRef(c.complaintId), already: false });
      });
    },

    async myComplaints(actor) {
      const at = nowMs();
      if (!can(actor, 'own_complaints')) return fail('forbidden');
      const rows = await store.listComplaints({ ownerRef: actor.ref, limit: 30 });
      const items = await Promise.all(rows.map(async (c) => ownerComplaintView(c, await livePairsFor(c.complaintId, at), at, salt)));
      return ok({ items });
    },

    /** Public status by tracking code. No text, no account data, no other complaint. */
    async track(rawCode, { lang = 'en' } = {}) {
      const at = nowMs();
      const code = normalizeTrackingCode(rawCode);
      if (!code) return fail('invalid_tracking_code');
      const c = await store.findComplaintByTrackingKey(trackingKeyFor(code));
      if (!c) return fail('not_found');
      const notes = (await store.listNotifications({ complaintIds: [c.complaintId], limit: 20 })).filter((n) => recordLive(n, at));
      return ok({ complaint: trackingView(c, await livePairsFor(c.complaintId, at), notes, at, pickGrievanceLanguage(lang)) });
    },

    /** Owner correction. The complaint keeps its id and filing time; the change is recorded and detection runs again. */
    async correctComplaint(actor, complaintId, body) {
      const at = nowMs();
      if (!COMPLAINT_ID_RE.test(String(complaintId))) return fail('invalid_id');
      if (!can(actor, 'correct')) {
        await denied(actor, 'correct', at, { complaintId });
        return fail('forbidden');
      }
      if (findPersonalData(body).length) return fail('personal_data_rejected');
      const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
      const unknown = Object.keys(b).filter((k) => !CORRECTION_KEYS.has(k));
      if (unknown.length) return fail('invalid_complaint', { errors: unknown.map((k) => `unknown:${k.slice(0, 40)}`) });
      if (b.expectedVersion !== undefined && !Number.isInteger(b.expectedVersion)) return fail('invalid_complaint', { errors: ['expectedVersion'] });

      const saved = await store.runInTransaction(async (tx) => {
        const c = await tx.getComplaint(complaintId);
        if (!c) return fail('not_found');
        if (c.ownerRef !== actor.ref) {
          tx.appendAudit({ type: 'denied', at, complaintId, actorRef: actor.ref, actorRole: actor.role, data: { permission: 'correct_not_owner' } });
          return fail('forbidden');
        }
        if (!textVisible(c, at)) return fail('bad_state');
        if (b.expectedVersion !== undefined && b.expectedVersion !== c.version) return fail('stale_version');
        const next = { ...c };
        for (const f of EDITABLE_FIELDS) {
          if (b[f] === undefined) continue;
          next[f] = f === 'text' && typeof b.text === 'string' ? b.text.trim() : f === 'assetId' || f === 'language' ? b[f] || null : b[f];
        }
        const errors = [];
        checkFields(next, { wards, assets, maxTextLength: cfg.maxTextLength }, errors);
        if (errors.length) return fail('invalid_complaint', { errors });
        const changed = EDITABLE_FIELDS.filter((f) => (next[f] || null) !== (c[f] || null));
        if (!changed.length) return fail('no_change');
        if ((c.revisions || []).length >= opt.maxRevisions) return fail('too_many_corrections');
        const updated = {
          ...next,
          assetKey: next.assetId || 'none',
          revisions: [...(c.revisions || []), { atMs: at, fields: changed }],
          detection: { ...c.detection, status: 'pending' },
          updatedAtMs: at,
          version: c.version + 1,
        };
        tx.putComplaint(updated);
        tx.addNotification(buildNotification({ complaintId, code: 'correction_saved', atMs: at, nonce: updated.version, retention: keep }));
        tx.appendAudit({ type: 'complaint_corrected', at, complaintId, actorRef: actor.ref, actorRole: actor.role, data: { fields: changed.join(',') } });
        return ok({ complaint: updated, changed });
      });
      if (!saved.ok) return saved;
      const detection = await runDetection(complaintId, { trigger: 'correction' }).catch(() => ({ ok: false }));
      const complaint = (await store.getComplaint(complaintId)) || saved.complaint;
      return ok({ changed: saved.changed, detectionStatus: detection && detection.ok ? detection.status : 'pending', complaint: ownerComplaintView(complaint, await livePairsFor(complaintId, at), at, salt) });
    },

    /** A reviewer runs detection again (for example after a manual-triage flag or a storage failure). */
    async recheck(actor, complaintId) {
      const at = nowMs();
      if (!COMPLAINT_ID_RE.test(String(complaintId))) return fail('invalid_id');
      if (!can(actor, 'recheck')) {
        await denied(actor, 'recheck', at, { complaintId });
        return fail('forbidden');
      }
      const c = await store.getComplaint(complaintId);
      if (!c) return fail('not_found');
      if (!inJurisdiction(actor, c.ward)) {
        await denied(actor, 'recheck_wrong_ward', at, { complaintId });
        return fail('wrong_jurisdiction');
      }
      return runDetection(complaintId, { trigger: 'staff_recheck', actor });
    },

    async listComplaints(actor, query = {}) {
      const at = nowMs();
      if (!can(actor, 'list_complaints')) return fail('forbidden');
      const r = await listAcross(actor, query, ({ ward, limit }) => store.listComplaints({ ward, limit }), (x, y) => y.createdAtMs - x.createdAtMs);
      if (r.error) return fail(r.error);
      return ok({ items: r.rows.map((c) => staffComplaintView(c, at)) });
    },

    /** Pending candidate pairs, highest score first, with both complaints, explanation and constraints. */
    async reviewQueue(actor, query = {}) {
      const at = nowMs();
      if (!can(actor, 'queue')) return fail('forbidden');
      const status = query.status === undefined || query.status === '' ? 'pending' : query.status;
      if (!['pending', 'confirmed', 'rejected', 'undone'].includes(status)) return fail('invalid_query');
      if (query.band !== undefined && query.band !== '' && !['suggest', 'review'].includes(query.band)) return fail('invalid_query');
      const sort = status === 'pending'
        ? (x, y) => y.score - x.score || (x.pairId < y.pairId ? -1 : 1)
        : (x, y) => y.updatedAtMs - x.updatedAtMs || (x.pairId < y.pairId ? -1 : 1);
      const r = await listAcross(actor, query, ({ ward, limit }) => store.listPairs({ ward, status, limit }), sort);
      if (r.error) return fail(r.error);
      const rows = r.rows.filter((p) => recordLive(p, at) && (!query.band || p.band === query.band));
      const complaints = await loadComplaints(rows.flatMap((p) => p.complaintIds));
      const lang = pickGrievanceLanguage(query.lang);
      return ok({
        status,
        constraints: matchingConstraints(cfg, opt),
        items: rows.map((p) => staffPairView(p, [complaints.get(p.complaintId), complaints.get(p.matchedId)], actor, at, lang)),
      });
    },

    async listAppeals(actor, query = {}) {
      const at = nowMs();
      if (!can(actor, 'resolve_appeal')) return fail('forbidden');
      const r = await listAcross(actor, query, ({ ward, limit }) => store.listPairs({ ward, appealStatus: 'open', limit }), (x, y) => y.updatedAtMs - x.updatedAtMs);
      if (r.error) return fail(r.error);
      const rows = r.rows.filter((p) => recordLive(p, at));
      const complaints = await loadComplaints(rows.flatMap((p) => p.complaintIds));
      const lang = pickGrievanceLanguage(query.lang);
      return ok({ items: rows.map((p) => staffPairView(p, [complaints.get(p.complaintId), complaints.get(p.matchedId)], actor, at, lang)) });
    },

    async getPair(actor, pairId, query = {}) {
      const at = nowMs();
      if (!PAIR_ID_RE.test(String(pairId))) return fail('invalid_id');
      if (!can(actor, 'queue')) return fail('forbidden');
      const p = await store.getPair(pairId);
      if (!recordLive(p, at)) return fail('not_found');
      if (!inJurisdiction(actor, p.ward)) return fail('wrong_jurisdiction');
      const complaints = await loadComplaints(p.complaintIds);
      const groups = {};
      for (const id of p.complaintIds) groups[id] = await confirmedGroup(id, at);
      return ok({ pair: staffPairView(p, [complaints.get(p.complaintId), complaints.get(p.matchedId)], actor, at, pickGrievanceLanguage(query.lang)), groups });
    },

    async decide(actor, pairId, body = {}) {
      const decision = body && body.decision;
      if (!['confirm', 'reject'].includes(decision)) return fail('invalid_decision');
      if (findPersonalData(body).length) return fail('personal_data_rejected');
      if (!cleanReason(body.reason)) return fail('invalid_reason');
      const r = await pairAction(actor, pairId, 'decide', {
        expectedVersion: Number.isInteger(body.expectedVersion) ? body.expectedVersion : undefined,
        run: (cs, a) => (decision === 'confirm' ? cs.confirm(a, pairId, body.reason) : cs.reject(a, pairId, body.reason)),
      });
      return r.ok ? ok({ pair: staffPairView(r.pair, [], actor, nowMs(), 'en') }) : r;
    },

    async undo(actor, pairId, body = {}) {
      if (findPersonalData(body).length) return fail('personal_data_rejected');
      if (!cleanReason(body && body.reason)) return fail('invalid_reason');
      const r = await pairAction(actor, pairId, 'undo', { run: (cs, a) => cs.undo(a, pairId, body.reason) });
      return r.ok ? ok({ pair: staffPairView(r.pair, [], actor, nowMs(), 'en') }) : r;
    },

    /** A complainant on either side of a confirmed link appeals it. Ownership is checked against the stored complaint. */
    async appeal(actor, pairId, body = {}) {
      if (findPersonalData(body).length) return fail('personal_data_rejected');
      const complaintId = body && body.complaintId;
      if (!COMPLAINT_ID_RE.test(String(complaintId))) return fail('invalid_complaint', { errors: ['complaintId'] });
      if (!cleanReason(body.reason)) return fail('invalid_reason');
      const r = await pairAction(actor, pairId, 'appeal', {
        read: async (tx) => {
          const c = await tx.getComplaint(complaintId);
          return { owner: Boolean(c && c.ownerRef === actor.ref), complaintId };
        },
        run: (cs, a) => cs.appeal(a, pairId, body.reason),
        notify: () => [{ complaintId, code: 'appeal_received' }],
      });
      if (!r.ok) return r;
      return ok({ link: citizenLinkView(r.pair, complaintId) });
    },

    /** Needs a reviewer other than the one who confirmed (core rule). */
    async resolveAppeal(actor, pairId, body = {}) {
      const outcome = body && body.outcome;
      if (!['upheld', 'reversed'].includes(outcome)) return fail('invalid_outcome');
      if (findPersonalData(body).length) return fail('personal_data_rejected');
      if (!cleanReason(body.reason)) return fail('invalid_reason');
      let appellant = null;
      const r = await pairAction(actor, pairId, 'resolve_appeal', {
        read: async (tx, pair) => {
          appellant = pair.appeal ? pair.appeal.by : null;
          return {};
        },
        run: (cs, a) => cs.resolveAppeal(a, pairId, outcome, body.reason),
        notify: () => (appellant ? [{ complaintId: appellant, code: outcome === 'upheld' ? 'appeal_upheld' : 'appeal_reversed' }] : []),
      });
      return r.ok ? ok({ pair: staffPairView(r.pair, [], actor, nowMs(), 'en') }) : r;
    },

    async notifications(actor, query = {}) {
      const at = nowMs();
      if (!can(actor, 'notifications')) return fail('forbidden');
      const owned = await store.listComplaints({ ownerRef: actor.ref, limit: 30 });
      const ids = owned.map((c) => c.complaintId);
      const rows = ids.length ? await store.listNotifications({ complaintIds: ids, limit: parseLimit(query.limit, 50, opt.listLimitMax) }) : [];
      const lang = pickGrievanceLanguage(query.lang);
      const items = rows.filter((n) => recordLive(n, at)).map((n) => renderNotification(n, lang));
      return ok({ items, unread: items.filter((n) => !n.read).length, lang });
    },

    async markNotificationRead(actor, notificationId) {
      const at = nowMs();
      if (!NOTIFICATION_ID_RE.test(String(notificationId))) return fail('invalid_id');
      if (!can(actor, 'notifications')) return fail('forbidden');
      return store.runInTransaction(async (tx) => {
        const n = await tx.getNotification(notificationId);
        if (!recordLive(n, at)) return fail('not_found');
        const c = await tx.getComplaint(n.complaintId);
        if (!c || c.ownerRef !== actor.ref) return fail('not_found');
        if (n.readAtMs === null || n.readAtMs === undefined) tx.putNotification({ ...n, readAtMs: at });
        return ok({ id: n.id, read: true });
      });
    },

    async auditLog(actor, query = {}) {
      const at = nowMs();
      if (!can(actor, 'audit')) {
        await denied(actor, 'audit', at);
        return fail('forbidden');
      }
      const entries = await store.listAudit({ limit: parseLimit(query.limit, 100, 500) });
      return ok({ entries, verification: verifyWorkflowAudit(entries) });
    },

    retentionPolicy() {
      return { ...keep };
    },

    /**
     * Retention enforcement. Removes complaint text that is past its date (held while an
     * appeal on one of its links is open), deletes unreviewed and rejected pairs and old
     * notifications. Each record is checked again inside its transaction. Reads already hide
     * records that are past their date, so a late run never exposes them.
     */
    async runRetention(actor) {
      const at = nowMs();
      if (!can(actor, 'retention')) {
        await denied(actor, 'retention', at);
        return fail('forbidden');
      }
      const counts = { textRemoved: 0, heldForAppeal: 0, pairsDeleted: 0, notificationsDeleted: 0 };
      const due = await store.listComplaintsDueForTextRemoval({ nowMs: at, limit: keep.batchSize });
      for (const c of due) {
        const appealOpen = (await store.listPairsForComplaint(c.complaintId, { limit: 50 })).some((p) => p.appealStatus === 'open');
        const r = await store.runInTransaction(async (tx) => {
          const cur = await tx.getComplaint(c.complaintId);
          if (!cur || cur.textPurged || cur.textPurgeAtMs > at) return 'skip';
          if (appealOpen) {
            tx.putComplaint({ ...cur, textPurgeAtMs: at + keep.appealHoldDays * DAY_MS, updatedAtMs: at, version: cur.version + 1 });
            return 'held';
          }
          tx.putComplaint({ ...cur, text: null, textPurged: true, textPurgedAtMs: at, updatedAtMs: at, version: cur.version + 1 });
          return 'removed';
        });
        if (r === 'removed') counts.textRemoved += 1;
        if (r === 'held') counts.heldForAppeal += 1;
      }
      const pairs = await store.listPairsDueForDeletion({ nowMs: at, limit: keep.batchSize });
      const notes = await store.listNotificationsDueForDeletion({ nowMs: at, limit: keep.batchSize });
      await store.runInTransaction(async (tx) => {
        const livePairs = await Promise.all(pairs.map((p) => tx.getPair(p.pairId)));
        const liveNotes = await Promise.all(notes.map((n) => tx.getNotification(n.id)));
        for (const p of livePairs) {
          if (p && p.deleteAtMs !== null && p.deleteAtMs <= at && p.status !== 'confirmed') {
            tx.deletePair(p.pairId);
            counts.pairsDeleted += 1;
          }
        }
        for (const n of liveNotes) {
          if (n && n.deleteAtMs !== null && n.deleteAtMs <= at) {
            tx.deleteNotification(n.id);
            counts.notificationsDeleted += 1;
          }
        }
        tx.appendAudit({ type: 'retention_run', at, actorRef: actor.ref, actorRole: actor.role, data: { ...counts } });
      });
      return ok({ counts, ranAt: iso(at), policy: { ...keep }, more: due.length >= keep.batchSize || pairs.length >= keep.batchSize || notes.length >= keep.batchSize });
    },

    runDetection,
  };
}
