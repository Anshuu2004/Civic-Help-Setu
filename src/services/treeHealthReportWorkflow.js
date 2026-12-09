/**
 * Tree-health citizen reporting and arborist inspection workflow (#2747).
 *
 * Connects the merged core in treeHealthReportingService.js (#2727) to stored cases, the
 * API in api/_lib/handlers/tree-health-reports.js and the page in
 * src/pages/TreeHealthReportingWorkspace.jsx. It does not re-implement the core: report
 * validation, tree matching, urgency, the review queue, assessment, second approval, the
 * permission table and the audit log all come from the core. This module only:
 *
 *   - turns the structured citizen form into the core's report schema (no photo, no model);
 *   - rehydrates the core's case service and review queue from a stored case, runs one
 *     action, and returns the updated case plus the audit entries to store;
 *   - maps the tree inventory demo register (src/data/treeInventoryData.js) to the core's
 *     registry shape and validates manually entered weather alerts;
 *   - derives an inspection status, overdue flags and in-app notices for each case;
 *   - builds public, reporter and staff views that leave out reporter references.
 *
 * Pure functions only: no I/O, no clock reads (callers pass nowMs), no randomness.
 * Nothing here can authorise tree removal. Every result keeps the core's
 * `removalAuthorized: false`, and removal is only ever a recorded human assessment.
 */
import {
  ALERT_WEIGHT, CLASSES, DEFAULT_POLICY, EXPOSURES, ACTIONS, MODEL_CONTRACT_VERSION, ROLE_PERMISSIONS,
  RULE_VERSION, SCHEMA_VERSION,
  activeAlerts, coarsenLatLon, computeUrgency, createAuditLog, createReviewQueue, createTreeCaseService,
  evaluateEscalation, findForbiddenContent, isValidLatLon, matchTree, parseIsoUtc, seasonalAssessability,
  sha256Hex, stableStringify, validateReport,
} from './treeHealthReportingService.js';
import { TREE_DEMO_ASSETS, TREE_JURISDICTIONS, TREE_SPECIES_CATALOG } from '../data/treeInventoryData.js';

export const WORKFLOW_VERSION = 'tree-report-workflow/1';
export const MAX_REPORTS_PER_CASE = 200;
export const MAX_NOTIFICATIONS = 30;
export const MAX_SCHEDULE_DAYS = 60;
export const MAX_ALERT_HOURS = 7 * 24;

/** Everything a citizen can report. `no_issue` is only an arborist outcome. */
export const REPORTABLE_ISSUES = Object.freeze(CLASSES.filter((c) => c !== 'no_issue'));
export const REPORT_EXPOSURES = EXPOSURES;
export const ASSESSMENT_ACTIONS = ACTIONS;
export const REVIEW_DECISIONS = Object.freeze(['confirmed', 'corrected', 'dismissed']);

/** Manually selected condition details. Shown to the arborist; they do not change urgency. */
export const OBSERVED_SIGNS = Object.freeze([
  'blocking_path_or_road',
  'near_power_lines',
  'cracks_or_splits',
  'dead_or_dry_branches',
  'roots_lifting_ground',
  'fungus_or_decay',
  'leaning_more_than_before',
  'leaves_wilting_or_discoloured',
]);

export const WEATHER_TYPES = Object.freeze(['strong_wind', 'heavy_rain', 'thunderstorm', 'cyclone']);
export const WEATHER_SEVERITIES = Object.freeze(Object.keys(ALERT_WEIGHT));

export const STAFF_ROLES = Object.freeze(['reviewer', 'arborist', 'supervisor', 'auditor']);
export const CASE_ACTIONS = Object.freeze(['claim', 'decide', 'schedule', 'assess', 'second_approval', 'close']);

/** Display status derived from the core's case status and review item. */
export const INSPECTION_STATUSES = Object.freeze([
  'reported',
  'under_review',
  'inspection_pending',
  'inspection_scheduled',
  'awaiting_second_approval',
  'assessed',
  'dismissed',
  'closed',
]);

/** Actions this workflow adds on top of the core's ROLE_PERMISSIONS. */
export const WORKFLOW_PERMISSIONS = Object.freeze({
  view_cases: Object.freeze(['reviewer', 'arborist', 'supervisor', 'auditor']),
  schedule_inspection: Object.freeze(['arborist', 'supervisor']),
  record_weather: Object.freeze(['supervisor']),
  view_audit: Object.freeze(['supervisor', 'auditor']),
});

/** No leaf-off months by default: canopy-stress season rules are for the jurisdiction to set. */
export const DEFAULT_JURISDICTION_RULES = Object.freeze({ leafOffMonths: Object.freeze([]) });

/**
 * Demo only: the Banyan entry in the inventory species catalogue is marked heritage-sensitive,
 * so it is treated as protected (removal needs a second supervisor). A real deployment reads
 * protection from its own register.
 */
export const DEMO_PROTECTED_SPECIES_IDS = Object.freeze(['sp_fig']);

const JURISDICTION_BY_ID = new Map(TREE_JURISDICTIONS.map((j) => [j.id, j]));
const SPECIES_BY_ID = new Map(TREE_SPECIES_CATALOG.map((s) => [s.id, s]));
const TREE_CODE_RE = /^[A-Za-z0-9-]{1,24}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const CASE_ID_RE = /^tc-[a-p]{24}$/;

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const iso = (ms) => new Date(ms).toISOString();
const copy = (x) => JSON.parse(JSON.stringify(x));
/**
 * Hash ids are written with the letters a to p instead of hex digits. The core's forbidden-content
 * scan treats a run of ten or more digits as a phone number, and a hex id can contain one.
 */
const lettersOf = (hex) => hex.replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
export const hashId = (prefix, textValue, length) => `${prefix}${lettersOf(sha256Hex(textValue).slice(0, length))}`;
const union = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])].sort();

/** Same rule the core's facade passes to its review queue. */
const validateReviewDecision = ({ decision, finalLabel }) =>
  decision === 'corrected' && !CLASSES.includes(finalLabel) ? 'finalLabel must be a known class' : null;

// ---------------------------------------------------------------------------
// Jurisdictions, actors and permissions
// ---------------------------------------------------------------------------

export function listJurisdictions() {
  return TREE_JURISDICTIONS.map((j) => ({ id: j.id, name: j.name, wards: [...j.wards] }));
}

export function isKnownJurisdiction(id) {
  return typeof id === 'string' && JURISDICTION_BY_ID.has(id);
}

/**
 * Salted SHA-256 of the sign-in id. Stored in cases, traces and the audit log instead of the
 * account id, so the log holds no direct identifier. It still links a person's own actions.
 */
export function pseudonymousRef(rawId, salt) {
  return hashId('a_', `${salt}|${rawId}`, 32);
}

const TREE_ROLE_TO_CORE_ROLE = Object.freeze({
  arborist: 'arborist',
  reviewer: 'reviewer',
  supervisor: 'supervisor',
  operator: 'auditor',
});

/**
 * Map a verified sign-in to a core role, mirroring src/services/treeAccessControl.js: only an
 * administrator can hold a tree role, the tree role narrows that administrator, and a narrowed
 * staff member needs a jurisdiction. An administrator without a tree role is a supervisor for
 * every jurisdiction (or for the one in their metadata). Everyone else is a reporter.
 *
 * @param {{ actorId: string, role: string, treeRole?: string|null, jurisdictionId?: string|null }} claims
 * @returns {{ ref: string, role: string, staff: boolean, scope: '*'|string[] }|null}
 */
export function resolveWorkflowActor(claims, { salt }) {
  if (!claims || typeof claims.actorId !== 'string' || !claims.actorId.trim()) return null;
  if (typeof salt !== 'string' || !salt) throw new Error('salt required');
  const ref = pseudonymousRef(claims.actorId.trim(), salt);
  if (claims.role !== 'admin') return { ref, role: 'reporter', staff: false, scope: [] };
  const jurisdiction = isKnownJurisdiction(claims.jurisdictionId) ? claims.jurisdictionId : null;
  const treeRole = typeof claims.treeRole === 'string' ? claims.treeRole.trim().toLowerCase() : '';
  const mapped = Object.prototype.hasOwnProperty.call(TREE_ROLE_TO_CORE_ROLE, treeRole) ? TREE_ROLE_TO_CORE_ROLE[treeRole] : null;
  if (!mapped) return { ref, role: 'supervisor', staff: true, scope: jurisdiction ? [jurisdiction] : '*' };
  return { ref, role: mapped, staff: true, scope: jurisdiction ? [jurisdiction] : [] };
}

export function canAccessJurisdiction(actor, jurisdictionId) {
  if (!actor || !isKnownJurisdiction(jurisdictionId)) return false;
  return actor.scope === '*' || (Array.isArray(actor.scope) && actor.scope.includes(jurisdictionId));
}

export function canWorkflow(actor, permission) {
  return !!actor && (WORKFLOW_PERMISSIONS[permission] || []).includes(actor.role);
}

/** First jurisdiction an actor may open, for a default dashboard view. */
export function defaultJurisdictionFor(actor) {
  if (actor && Array.isArray(actor.scope) && actor.scope.length) return actor.scope[0];
  return TREE_JURISDICTIONS[0].id;
}

// ---------------------------------------------------------------------------
// Tree registry (reuses the tree inventory demo register)
// ---------------------------------------------------------------------------

/**
 * Map inventory assets to the core's registry shape { id, lat, lon, species, ward, protected }.
 * The registry id is the inventory public id, which is what is printed on a tree tag. Precise
 * coordinates are used only on the server for matching and are never returned to the public.
 */
export function buildTreeRegistry(assets = TREE_DEMO_ASSETS, { protectedSpeciesIds = DEMO_PROTECTED_SPECIES_IDS } = {}) {
  return assets
    .filter((a) => a && !['removed', 'archived'].includes(a.status) && TREE_CODE_RE.test(a.publicId || '')
      && a.privateCoordinates && isValidLatLon(a.privateCoordinates.lat, a.privateCoordinates.lng)
      && isKnownJurisdiction(a.jurisdictionId))
    .map((a) => ({
      id: a.publicId,
      lat: a.privateCoordinates.lat,
      lon: a.privateCoordinates.lng,
      species: a.speciesId,
      ward: a.ward,
      protected: protectedSpeciesIds.includes(a.speciesId),
      jurisdictionId: a.jurisdictionId,
      locality: typeof a.locality === 'string' ? a.locality : '',
      approx: a.approxCoordinates && isValidLatLon(a.approxCoordinates.lat, a.approxCoordinates.lng)
        ? { lat: a.approxCoordinates.lat, lon: a.approxCoordinates.lng } : null,
    }));
}

/** Registry provider interface: { listTrees(jurisdictionId) => Promise<registry tree[]> }. */
export function createStaticRegistryProvider(trees = buildTreeRegistry()) {
  const list = trees.map((t) => ({ ...t }));
  return { async listTrees(jurisdictionId) { return list.filter((t) => t.jurisdictionId === jurisdictionId).map((t) => ({ ...t })); } };
}

/** What the public form may show about a registered tree: no precise position. */
export function toPublicRegistryEntry(tree) {
  const sp = SPECIES_BY_ID.get(tree.species);
  return {
    treeCode: tree.id,
    species: sp ? sp.commonName : null,
    ward: tree.ward || null,
    locality: tree.locality || '',
    approxLocation: tree.approx || null,
    protected: !!tree.protected,
  };
}

// ---------------------------------------------------------------------------
// Weather alerts (manual entry; a feed can be plugged in behind the same shape)
// ---------------------------------------------------------------------------

const ALERT_INPUT_KEYS = new Set(['type', 'severity', 'startsAt', 'endsAt', 'wards']);

/**
 * Validate a manually entered alert. The stored shape is the core's
 * { id, type, severity, startsAt, endsAt, wards? } plus jurisdiction and provenance.
 */
export function prepareWeatherAlert(body, { jurisdictionId, nowMs, actorRef }) {
  if (!isPlainObject(body)) return { ok: false, code: 'invalid_alert', errors: ['alert must be an object'] };
  const forbidden = findForbiddenContent(body);
  if (forbidden.length) return { ok: false, code: 'personal_data_rejected', errors: [`not accepted: ${forbidden[0]}`] };
  const errors = [];
  for (const k of Object.keys(body)) if (!ALERT_INPUT_KEYS.has(k)) errors.push(`unknown field: ${k}`);
  const jur = JURISDICTION_BY_ID.get(jurisdictionId);
  if (!jur) errors.push('jurisdictionId invalid');
  if (!WEATHER_TYPES.includes(body.type)) errors.push('type invalid');
  if (!WEATHER_SEVERITIES.includes(body.severity)) errors.push('severity invalid');
  const s = parseIsoUtc(body.startsAt);
  const e = parseIsoUtc(body.endsAt);
  if (s === null || e === null) errors.push('startsAt and endsAt must be UTC ISO-8601');
  else {
    if (e <= s) errors.push('endsAt must be after startsAt');
    if (e - s > MAX_ALERT_HOURS * 3600000) errors.push(`an alert can last at most ${MAX_ALERT_HOURS} hours`);
    if (e <= nowMs) errors.push('alert has already ended');
    if (s > nowMs + MAX_ALERT_HOURS * 3600000) errors.push('alert starts too far ahead');
  }
  let wards;
  if (body.wards !== undefined) {
    if (!Array.isArray(body.wards) || body.wards.length === 0 || !jur || body.wards.some((w) => !jur.wards.includes(w))) errors.push('wards invalid');
    else wards = [...new Set(body.wards)].sort();
  }
  if (errors.length) return { ok: false, code: 'invalid_alert', errors };
  const core = { type: body.type, severity: body.severity, startsAt: body.startsAt, endsAt: body.endsAt, ...(wards ? { wards } : {}) };
  return {
    ok: true,
    alert: {
      id: hashId('wx-', stableStringify({ jurisdictionId, ...core }), 20),
      jurisdictionId,
      ...core,
      source: 'manual',
      recordedBy: actorRef,
      recordedAt: iso(nowMs),
    },
  };
}

/**
 * Alerts that cover a case: same jurisdiction, and either jurisdiction-wide or listing the
 * case's ward. The ward list is dropped so the core's activeAlerts() applies them to the case,
 * including unregistered trees whose ward only the reporter supplied.
 */
export function alertsForCase(alerts, { jurisdictionId, ward }) {
  return (alerts || [])
    .filter((a) => a && a.jurisdictionId === jurisdictionId && (!Array.isArray(a.wards) || (!!ward && a.wards.includes(ward))))
    .map((a) => ({ id: a.id, type: a.type, severity: a.severity, startsAt: a.startsAt, endsAt: a.endsAt }));
}

/** Alerts that have not ended yet, soonest first. */
export function currentAlerts(alerts, nowMs) {
  return (alerts || [])
    .filter((a) => { const e = parseIsoUtc(a.endsAt); return e !== null && e > nowMs; })
    .sort((a, b) => (a.startsAt < b.startsAt ? -1 : a.startsAt > b.startsAt ? 1 : (a.id < b.id ? -1 : 1)));
}

export function toPublicAlert(a) {
  return { id: a.id, type: a.type, severity: a.severity, startsAt: a.startsAt, endsAt: a.endsAt, wards: Array.isArray(a.wards) ? [...a.wards] : null, source: a.source || 'manual' };
}

// ---------------------------------------------------------------------------
// Case record helpers
// ---------------------------------------------------------------------------

export function caseIdFor(jurisdictionId, reportId) {
  return hashId('tc-', `${jurisdictionId}|${reportId}`, 24);
}

const isDismissed = (record) => !!(record.review && record.review.decision && record.review.decision.decision === 'dismissed');

export function deriveInspectionStatus(record) {
  switch (record.status) {
    case 'closed': return 'closed';
    case 'awaiting_second_approval': return 'awaiting_second_approval';
    case 'assessed': return 'assessed';
    case 'reviewed':
      if (isDismissed(record)) return 'dismissed';
      return record.inspection && record.inspection.scheduledFor ? 'inspection_scheduled' : 'inspection_pending';
    default:
      return record.review && record.review.status === 'in_review' ? 'under_review' : 'reported';
  }
}

/** Field inspection due time: first report plus the core's SLA hours for the current tier. */
function inspectionDueAt(record) {
  const keep = record.inspection ? record.inspection.dueAt ?? null : null;
  if (['assessed', 'closed', 'awaiting_second_approval'].includes(record.status)) return keep;
  const u = record.urgency;
  if (!u || u.recommendation !== 'field_inspection' || !Number.isFinite(u.slaHours)) return null;
  const start = parseIsoUtc(record.firstReportedAt);
  return start === null ? null : iso(start + u.slaHours * 3600000);
}

/**
 * Overdue review (the core's evaluateEscalation) and overdue field inspection. These drive the
 * attention list on the arborist dashboard; no message leaves the system.
 */
export function evaluateCaseAttention(record, nowMs, policy = DEFAULT_POLICY) {
  const status = deriveInspectionStatus(record);
  const esc = evaluateEscalation(record, nowMs, policy);
  const due = record.inspection ? parseIsoUtc(record.inspection.dueAt) : null;
  return {
    status,
    reviewOverdue: esc.action === 'notify_arborist_lead',
    inspectionOverdue: ['inspection_pending', 'inspection_scheduled'].includes(status) && due !== null && nowMs > due,
    escalationReason: esc.reason,
  };
}

function addNotice(record, type, nowMs, params) {
  const list = Array.isArray(record.notifications) ? record.notifications : [];
  const entry = { type, at: iso(nowMs), ...(params && Object.keys(params).length ? { params } : {}) };
  return { ...record, notifications: [...list, entry].slice(-MAX_NOTIFICATIONS) };
}

function finalizeRecord(record, nowMs) {
  const next = { ...record };
  next.inspection = { scheduledFor: null, scheduledBy: null, ...(next.inspection || {}) };
  next.inspection.dueAt = inspectionDueAt(next);
  next.open = next.status !== 'closed';
  next.urgencyScore = next.urgency && Number.isFinite(next.urgency.score) ? next.urgency.score : 0;
  next.updatedAt = iso(nowMs);
  next.version = (Number.isInteger(record.version) ? record.version : 0) + 1;
  return copy(next);
}

/** Open cases a new report may merge into: not closed, not dismissed, not full. */
function mergeCandidates(openCases, jurisdictionId) {
  return (openCases || []).filter((c) => c && c.jurisdictionId === jurisdictionId && c.status !== 'closed'
    && !isDismissed(c) && Array.isArray(c.reports) && c.reports.length < MAX_REPORTS_PER_CASE);
}

// ---------------------------------------------------------------------------
// Citizen report
// ---------------------------------------------------------------------------

const REPORT_INPUT_KEYS = new Set(['reportId', 'jurisdictionId', 'location', 'treeCode', 'declaredIssue', 'exposure', 'ward', 'observedSigns', 'safetyAcknowledged']);

/**
 * Turn the structured form into the core's report schema and validate it with the core's
 * validateReport (photo not required). `location` may be left out when a registered tree code
 * is given: the tree's registry position is used instead.
 */
export function prepareCitizenReport(body, { actor, nowMs, trees = [] }) {
  if (!isPlainObject(body)) return { ok: false, code: 'invalid_report', errors: ['report must be an object'] };
  const forbidden = findForbiddenContent(body);
  if (forbidden.length) return { ok: false, code: 'personal_data_rejected', errors: [`personal or embedded data is not accepted (${forbidden[0]})`] };
  const errors = [];
  for (const k of Object.keys(body)) if (!REPORT_INPUT_KEYS.has(k)) errors.push(`unknown field: ${k}`);
  const jur = JURISDICTION_BY_ID.get(body.jurisdictionId);
  if (!jur) errors.push('jurisdictionId invalid');
  if (!REPORTABLE_ISSUES.includes(body.declaredIssue)) errors.push('declaredIssue invalid');
  if (body.safetyAcknowledged !== true) errors.push('safety guidance must be acknowledged');
  let ward = null;
  if (body.ward !== undefined && body.ward !== null && body.ward !== '') {
    if (!jur || !jur.wards.includes(body.ward)) errors.push('ward invalid');
    else ward = body.ward;
  }
  let signs = [];
  if (body.observedSigns !== undefined) {
    if (!Array.isArray(body.observedSigns) || body.observedSigns.length > OBSERVED_SIGNS.length || body.observedSigns.some((s) => !OBSERVED_SIGNS.includes(s))) errors.push('observedSigns invalid');
    else signs = [...new Set(body.observedSigns)].sort();
  }
  const treeCode = body.treeCode === undefined || body.treeCode === null || body.treeCode === '' ? null : body.treeCode;
  if (treeCode !== null && (typeof treeCode !== 'string' || !TREE_CODE_RE.test(treeCode))) errors.push('treeCode invalid');
  const tree = treeCode ? trees.find((t) => t.id === treeCode) : null;
  let location = body.location;
  if (location === undefined || location === null) {
    if (tree) location = { lat: tree.lat, lon: tree.lon };
    else errors.push('location is required unless a registered tree code is given');
  } else if (!isPlainObject(location) || Object.keys(location).some((k) => k !== 'lat' && k !== 'lon')) {
    errors.push('location invalid');
  }
  if (errors.length) return { ok: false, code: 'invalid_report', errors };
  const v = validateReport({
    schemaVersion: SCHEMA_VERSION,
    reportId: body.reportId,
    location: { lat: location.lat, lon: location.lon },
    capturedAt: iso(nowMs),
    declaredIssue: body.declaredIssue,
    exposure: body.exposure,
    ...(treeCode ? { treeCode } : {}),
    reporterBucket: actor.ref,
  }, { nowMs, requireImage: false });
  if (!v.ok) return { ok: false, code: 'invalid_report', errors: v.errors };
  return { ok: true, report: v.report, details: { jurisdictionId: jur.id, ward, observedSigns: signs } };
}

/**
 * Run a citizen report through the core: tree match, seasonal check, case creation or merge
 * with distinct-reporter counting, urgency and a review item. No model is used, so the triage
 * is the same as the core facade's fallback when no inference function is configured.
 *
 * @returns {{ ok: true, created: boolean, record: object, expectedVersion: number|null, auditEntries: object[] }
 *   | { ok: false, code: string, errors?: string[], caseId?: string, auditEntries?: object[] }}
 */
export function submitCitizenReport({ body, actor, nowMs, trees = [], openCases = [], alerts = [], policy = DEFAULT_POLICY, jurisdictionRules = DEFAULT_JURISDICTION_RULES }) {
  if (!actor || !actor.ref) return { ok: false, code: 'unauthenticated' };
  const now = () => iso(nowMs);
  const audit = createAuditLog({ now });
  const prepared = prepareCitizenReport(body, { actor, nowMs, trees });
  if (!prepared.ok) {
    audit.append('report.rejected', { actorId: actor.ref, actorRole: actor.role, data: { code: prepared.code, errorCount: prepared.errors.length } });
    return { ...prepared, auditEntries: audit.entries() };
  }
  const { report, details } = prepared;
  const match = matchTree(report, trees, policy);
  const tree = match.treeId ? trees.find((t) => t.id === match.treeId) : null;
  const ward = tree ? tree.ward : details.ward;
  const seasonal = seasonalAssessability(report.capturedAt, null, jurisdictionRules);
  const triage = {
    advisory: true, humanConfirmationRequired: true, ruleVersion: RULE_VERSION, modelContractVersion: MODEL_CONTRACT_VERSION,
    modelVersion: null, suggestedIssue: null, provisionalIssue: null, uncertainty: null,
    reasons: ['inference_not_configured'], mode: 'manual_fallback', seasonal,
  };
  audit.append('report.received', { actorId: actor.ref, actorRole: actor.role, subjectId: report.reportId, data: { jurisdictionId: details.jurisdictionId, issue: report.declaredIssue, exposure: report.exposure, treeMatch: match.reason } });
  const candidates = mergeCandidates(openCases, details.jurisdictionId);
  const cases = createTreeCaseService({
    audit, trees, policy, now,
    alerts: alertsForCase(alerts, { jurisdictionId: details.jurisdictionId, ward }),
    initialCases: candidates,
    newCaseId: (r) => caseIdFor(details.jurisdictionId, r.reportId),
  });
  const res = cases.ingest(report, triage, match, nowMs);
  if (!res.ok) {
    const dup = candidates.find((c) => c.reports.some((r) => r.reportId === report.reportId));
    return { ok: false, code: res.code === 'duplicate_report_id' ? 'duplicate_report' : res.code, caseId: dup ? dup.id : null, auditEntries: audit.entries() };
  }
  let record = cases.get(res.case.id);
  let expectedVersion = null;
  if (res.merged) {
    expectedVersion = record.version;
    record.observedSigns = union(record.observedSigns, details.observedSigns);
    record.reporterBuckets = union(record.reporterBuckets, [actor.ref]);
    if (!record.reportedWard && details.ward) record.reportedWard = details.ward;
    record = addNotice(record, 'report_merged', nowMs);
  } else {
    const queue = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, now, validateDecision: validateReviewDecision });
    const review = queue.enqueue({
      id: `rev-${record.id}`, subjectId: record.id, priority: Math.round(record.urgency.score),
      suggestion: { issue: null, declared: report.declaredIssue }, reason: 'manual_fallback',
    });
    if (!review.ok) return { ok: false, code: review.code, auditEntries: audit.entries() };
    record = {
      ...record,
      workflowVersion: WORKFLOW_VERSION,
      jurisdictionId: details.jurisdictionId,
      reportedWard: details.ward,
      observedSigns: details.observedSigns,
      review: review.item,
      inspection: { dueAt: null, scheduledFor: null, scheduledBy: null },
      notifications: [],
      reporterBuckets: [actor.ref],
      createdAt: now(),
      version: 0,
    };
    record = addNotice(record, 'report_received', nowMs);
  }
  return { ok: true, created: !res.merged, record: finalizeRecord(record, nowMs), expectedVersion, auditEntries: audit.entries() };
}

// ---------------------------------------------------------------------------
// Arborist actions on a stored case
// ---------------------------------------------------------------------------

const NOTICE_FOR_DECISION = Object.freeze({ confirmed: 'review_confirmed', corrected: 'review_corrected', dismissed: 'review_dismissed' });
const text = (v) => (typeof v === 'string' ? v : '');

/**
 * Run one staff action through the core's review queue and case service. Permissions, states,
 * the four-eyes rule and note checks are the core's. `schedule` is the only action added here
 * (a planned visit date, arborist or supervisor). Denied attempts are returned as audit entries
 * so the caller can store them.
 */
export function applyCaseAction({ record, action, input = {}, actor, nowMs, trees = [], alerts = [], policy = DEFAULT_POLICY }) {
  const now = () => iso(nowMs);
  const audit = createAuditLog({ now });
  const fail = (code, extra = {}) => ({ ok: false, code, ...extra, auditEntries: audit.entries() });
  if (!actor || !actor.ref) return fail('unauthenticated');
  if (!CASE_ACTIONS.includes(action)) return fail('invalid_action');
  if (!isPlainObject(input)) return fail('invalid_input');
  const forbidden = findForbiddenContent(input);
  if (forbidden.length) return fail('personal_data_rejected');
  const coreActor = { id: actor.ref, role: actor.role };
  const cases = createTreeCaseService({
    audit, trees, policy, now,
    alerts: alertsForCase(alerts, { jurisdictionId: record.jurisdictionId, ward: record.ward || record.reportedWard }),
    initialCases: [record],
  });
  const queue = createReviewQueue({ audit, permissions: ROLE_PERMISSIONS, now, validateDecision: validateReviewDecision, initialItems: record.review ? [record.review] : [] });
  let next;
  let notice;
  let params = null;
  switch (action) {
    case 'claim': {
      if (!record.review) return fail('no_review_item');
      const r = queue.claim(coreActor, record.review.id);
      if (!r.ok) return fail(r.code);
      next = { ...cases.get(record.id), review: r.item };
      notice = 'review_started';
      break;
    }
    case 'decide': {
      if (!record.review) return fail('no_review_item');
      const r = queue.decide(coreActor, record.review.id, { decision: input.decision, finalLabel: input.finalLabel ?? null, note: text(input.note) });
      if (!r.ok) return fail(r.code, r.detail ? { detail: r.detail } : {});
      const applied = cases.applyReview(record.id, r.item, nowMs);
      if (!applied.ok) return fail(applied.code);
      next = { ...applied.case, review: r.item };
      notice = NOTICE_FOR_DECISION[input.decision];
      break;
    }
    case 'schedule': {
      if (!canWorkflow(actor, 'schedule_inspection')) {
        audit.append('access.denied', { actorId: actor.ref, actorRole: actor.role, subjectId: record.id, data: { action: 'schedule_inspection' } });
        return fail('forbidden');
      }
      if (record.status !== 'reviewed' || isDismissed(record)) return fail('bad_state');
      const date = input.scheduledFor;
      const day = typeof date === 'string' && DATE_RE.test(date) ? parseIsoUtc(`${date}T00:00:00Z`) : null;
      const today = parseIsoUtc(`${iso(nowMs).slice(0, 10)}T00:00:00Z`);
      if (day === null || day < today || day > today + MAX_SCHEDULE_DAYS * 86400000) return fail('invalid_date');
      next = cases.get(record.id);
      next.inspection = { ...(next.inspection || {}), scheduledFor: date, scheduledBy: actor.ref };
      next.trace.push({ at: now(), step: 'inspection_scheduled', scheduledFor: date, by: actor.ref });
      audit.append('inspection.scheduled', { actorId: actor.ref, actorRole: actor.role, subjectId: record.id, data: { scheduledFor: date } });
      notice = 'inspection_scheduled';
      params = { date };
      break;
    }
    case 'assess': {
      const r = cases.assess(coreActor, record.id, { action: input.assessment, reason: text(input.reason) });
      if (!r.ok) return fail(r.code);
      next = r.case;
      notice = r.case.status === 'awaiting_second_approval' ? 'assessment_pending_approval' : 'assessment_recorded';
      params = { action: input.assessment };
      break;
    }
    case 'second_approval': {
      if (typeof input.approve !== 'boolean') return fail('invalid_input');
      const r = cases.secondApproval(coreActor, record.id, { approve: input.approve, note: text(input.note) });
      if (!r.ok) return fail(r.code);
      next = r.case;
      notice = input.approve ? 'second_approval_given' : 'second_approval_declined';
      break;
    }
    case 'close': {
      const r = cases.close(coreActor, record.id);
      if (!r.ok) return fail(r.code);
      next = r.case;
      notice = 'case_closed';
      break;
    }
    default:
      return fail('invalid_action');
  }
  next = finalizeRecord(addNotice(next, notice, nowMs, params), nowMs);
  return { ok: true, record: next, expectedVersion: record.version, auditEntries: audit.entries() };
}

/**
 * Recompute urgency after a weather alert is recorded, with the core's activeAlerts and
 * computeUrgency, for cases still waiting for review or a field inspection. Returns null when
 * nothing changes.
 */
export function reprioritiseForWeather(record, alerts, nowMs, policy = DEFAULT_POLICY) {
  if (!record || !['open_unreviewed', 'reviewed'].includes(record.status) || isDismissed(record)) return null;
  const caseAlerts = activeAlerts(alertsForCase(alerts, { jurisdictionId: record.jurisdictionId, ward: record.ward || record.reportedWard }), null, nowMs);
  const u = computeUrgency({ issue: record.effectiveIssue, exposure: record.exposure, alerts: caseAlerts, distinctReports: record.distinctReports }, policy);
  if (record.urgency && u.score === record.urgency.score && u.tier === record.tier) return null;
  const trace = [...(record.trace || []), { at: iso(nowMs), step: 'weather_reprioritised', tier: u.tier, score: u.score, alertIds: u.factors.alertIds || [] }];
  return finalizeRecord({ ...record, urgency: u, tier: u.tier, trace }, nowMs);
}

// ---------------------------------------------------------------------------
// Audit chain for storage
// ---------------------------------------------------------------------------

/**
 * Re-sequence per-request audit entries onto the stored chain head with the core's hashing,
 * so verifyAuditChain() from the core checks the stored log.
 */
export function rechainAuditEntries(entries, head = { seq: 0, hash: 'GENESIS' }) {
  let seq = head.seq;
  let hash = head.hash;
  const out = [];
  for (const e of entries || []) {
    const entry = { seq: seq + 1, at: e.at, type: e.type, actorId: e.actorId, actorRole: e.actorRole, subjectId: e.subjectId ?? null, data: e.data ?? {}, prevHash: hash };
    entry.hash = sha256Hex(stableStringify({ ...entry, hash: undefined }));
    out.push(entry);
    seq = entry.seq;
    hash = entry.hash;
  }
  return { entries: out, head: { seq, hash } };
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

/** Public dashboard row: coarse location (3 decimals, about 110 m), no reporter data. */
export function toPublicCase(record) {
  return {
    id: record.id,
    jurisdictionId: record.jurisdictionId,
    ward: record.ward || record.reportedWard || null,
    treeCode: record.treeId || null,
    issue: record.effectiveIssue,
    tier: record.tier,
    status: deriveInspectionStatus(record),
    checkedByArborist: record.status !== 'open_unreviewed',
    location: coarsenLatLon(record.location.lat, record.location.lon, 3),
    distinctReports: record.distinctReports,
    firstReportedAt: record.firstReportedAt,
    updatedAt: record.updatedAt,
    removalAuthorized: false,
  };
}

/** A reporter's own case: the public row plus status notices and the inspection plan. */
export function toReporterCase(record) {
  return {
    ...toPublicCase(record),
    location: { ...record.location },
    declaredIssue: record.declaredIssue,
    observedSigns: [...(record.observedSigns || [])],
    inspection: { dueAt: record.inspection ? record.inspection.dueAt : null, scheduledFor: record.inspection ? record.inspection.scheduledFor : null },
    assessment: record.assessment ? { action: record.assessment.action, status: record.assessment.status } : null,
    notifications: copy(record.notifications || []),
  };
}

/** Staff view: the full case without reporter references. */
export function toStaffCase(record, nowMs, policy = DEFAULT_POLICY) {
  const { reporterBuckets, reports, ...rest } = record;
  return {
    ...copy(rest),
    reports: (reports || []).map((r) => ({ reportId: r.reportId, at: r.at })),
    reporterCount: Array.isArray(reporterBuckets) ? reporterBuckets.length : 0,
    inspectionStatus: deriveInspectionStatus(record),
    attention: evaluateCaseAttention(record, nowMs, policy),
    removalAuthorized: false,
  };
}
