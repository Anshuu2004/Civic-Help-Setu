/**
 * src/services/signalOutageWorkflowService.js
 *
 * End-to-end workflow for traffic-signal outage and pedestrian-crossing visibility
 * reports (#2743). It builds on the merged rule engine in signalCrossingMonitorService.js
 * (#2723) and does not repeat it: report validation, de-duplication, priority, the
 * review queue, correction, appeal with four eyes, escalation and the hash-chained
 * audit log all run through that module.
 *
 * What this file adds is what the engine left to its caller:
 *   - a citizen form schema (no photo), demo jurisdictions and a synthetic asset list;
 *   - a deterministic routing rule that sends a verified incident to a municipal team;
 *   - plain-language status for the reporter and a staff view without reporter ids;
 *   - workflow permissions on top of the engine's ROLE_PERMISSIONS;
 *   - pure operations that load persisted state into the engine, run one step and
 *     return the records to write. The API stores them in one transaction.
 *
 * No I/O, no randomness, no model and no image processing. Ids and clocks come from the
 * caller, so every function here is deterministic for the same input.
 */

import {
  ASSET_TYPES,
  CONDITIONS,
  DEFAULT_POLICY,
  HEALTHY_CONDITION,
  ROAD_CLASSES,
  ROLE_PERMISSIONS,
  RULE_VERSION,
  SCHEMA_VERSION,
  buildNotification,
  computePriority,
  createMessageCatalog,
  createSignalCrossingMonitor,
  evaluateEscalation,
  findForbiddenContent,
  isOpaqueId,
  isValidLatLon,
  sanitizeNote,
  stableStringify,
  validateReport,
} from './signalCrossingMonitorService.js';

export const WORKFLOW_VERSION = 'signal-outage-workflow/1.0.0';
export const ROUTING_RULE_VERSION = 'signal-outage-routing/1.0.0';
export const NOTE_MAX = 280;
export const APPEAL_REASON_MAX = 500;
export const MAX_CITIZEN_NOTES = 20;

// ---------------------------------------------------------------------------
// Labels shown to people. Plain words, no jargon.
// ---------------------------------------------------------------------------

export const ASSET_TYPE_LABELS = Object.freeze({
  traffic_signal: 'Traffic signal',
  zebra_crossing: 'Zebra (pedestrian) crossing',
  road_sign: 'Road sign',
});

export const CONDITION_LABELS = Object.freeze({
  working: 'Working normally',
  dark: 'Signal is completely off',
  flashing_fault: 'Signal is stuck flashing',
  partial_failure: 'Some lights are not working',
  clear: 'Clearly visible',
  faded: 'Crossing paint is faded',
  missing: 'Crossing markings are missing',
  obscured: 'Sign is hidden (trees, hoardings, parked vehicles)',
  damaged: 'Sign is damaged, bent or fallen',
});

export const ROAD_CLASS_LABELS = Object.freeze({
  school_zone: 'School zone',
  arterial: 'Main road',
  collector: 'Connecting road',
  local: 'Local street',
});

export const TEAM_LABELS = Object.freeze({
  signal_maintenance: 'Traffic signal maintenance',
  road_markings: 'Road markings',
  signage: 'Road signage',
  traffic_police: 'Traffic police (junction control)',
});

export const TIER_LABELS = Object.freeze({ urgent: 'Urgent', priority: 'Priority', routine: 'Routine', none: 'No defect' });

export const STATUS_LABELS = Object.freeze({
  received: 'Received',
  in_review: 'Being checked',
  verified: 'Confirmed',
  not_confirmed: 'Not confirmed',
  resolved: 'Repaired',
  appeal_pending: 'Appeal pending',
  appeal_upheld: 'Appeal accepted',
  appeal_rejected: 'Appeal not accepted',
});

/** English base; other locales can be registered on the catalog (engine hook). */
export const WORKFLOW_MESSAGES = Object.freeze({
  'status.received': 'Received. A municipal reviewer will check it.',
  'status.in_review': 'A municipal reviewer is checking this report.',
  'status.verified': 'Confirmed by a reviewer and sent to the {team} team.',
  'status.not_confirmed': 'A reviewer could not confirm a fault here. You can appeal if you think this is wrong.',
  'status.resolved': 'The municipal team marked this as repaired.',
  'status.appeal_pending': 'Your appeal is waiting for a different reviewer.',
  'status.appeal_upheld': 'The appeal was accepted and the incident record was corrected.',
  'status.appeal_rejected': 'The appeal was reviewed and the earlier decision stands.',
  'notify.routed': 'Incident {incident} is verified ({condition}). Routed to {team}.',
  'notify.junction_control': 'Incident {incident} is a signal fault at a busy or school-zone junction. Please manage the junction until it is repaired.',
  'privacy.notice': 'Do not include names, phone numbers, vehicle numbers or details about people. Photos are not collected.',
  'review.notice': 'A municipal reviewer checks every report. Nothing is acted on automatically.',
});

export const workflowCatalog = createMessageCatalog(WORKFLOW_MESSAGES);

// ---------------------------------------------------------------------------
// Demo jurisdictions and assets. SYNTHETIC: invented ids, labels and points. A
// deployment replaces them with its own registry (see docs/signal-outage-workflow.md).
// ---------------------------------------------------------------------------

export const DEMO_JURISDICTIONS = Object.freeze({
  'IN-DL': Object.freeze({
    code: 'IN-DL',
    label: 'Delhi (synthetic demo data)',
    utcOffsetMinutes: 330,
    nightBand: [19, 6],
    peakBands: [[8, 11], [17, 20]],
    bounds: { minLat: 28.4, maxLat: 28.9, minLon: 76.8, maxLon: 77.4 },
  }),
  'IN-KA': Object.freeze({
    code: 'IN-KA',
    label: 'Bengaluru (synthetic demo data)',
    utcOffsetMinutes: 330,
    nightBand: [19, 6],
    peakBands: [[8, 11], [17, 20]],
    bounds: { minLat: 12.8, maxLat: 13.2, minLon: 77.4, maxLon: 77.8 },
  }),
});

export const DEMO_ASSETS = Object.freeze([
  { id: 'dl-sig-001', jurisdiction: 'IN-DL', type: 'traffic_signal', roadClass: 'arterial', lat: 28.6315, lon: 77.2167, label: 'Synthetic junction DL-1 (main road)' },
  { id: 'dl-sig-002', jurisdiction: 'IN-DL', type: 'traffic_signal', roadClass: 'school_zone', lat: 28.625, lon: 77.21, label: 'Synthetic school-zone signal DL-2' },
  { id: 'dl-sig-003', jurisdiction: 'IN-DL', type: 'traffic_signal', roadClass: 'local', lat: 28.62, lon: 77.225, label: 'Synthetic local junction DL-3' },
  { id: 'dl-zeb-001', jurisdiction: 'IN-DL', type: 'zebra_crossing', roadClass: 'school_zone', lat: 28.6252, lon: 77.2104, label: 'Synthetic school crossing DL-4' },
  { id: 'dl-zeb-002', jurisdiction: 'IN-DL', type: 'zebra_crossing', roadClass: 'arterial', lat: 28.6318, lon: 77.2172, label: 'Synthetic main-road crossing DL-5' },
  { id: 'dl-sgn-001', jurisdiction: 'IN-DL', type: 'road_sign', roadClass: 'collector', lat: 28.628, lon: 77.22, label: 'Synthetic speed-limit sign DL-6' },
  { id: 'ka-sig-001', jurisdiction: 'IN-KA', type: 'traffic_signal', roadClass: 'arterial', lat: 12.9716, lon: 77.5946, label: 'Synthetic junction KA-1 (main road)' },
  { id: 'ka-sig-002', jurisdiction: 'IN-KA', type: 'traffic_signal', roadClass: 'school_zone', lat: 12.965, lon: 77.6, label: 'Synthetic school-zone signal KA-2' },
  { id: 'ka-zeb-001', jurisdiction: 'IN-KA', type: 'zebra_crossing', roadClass: 'school_zone', lat: 12.9652, lon: 77.6004, label: 'Synthetic school crossing KA-3' },
  { id: 'ka-sgn-001', jurisdiction: 'IN-KA', type: 'road_sign', roadClass: 'arterial', lat: 12.97, lon: 77.59, label: 'Synthetic stop sign KA-4' },
].map((a) => Object.freeze(a)));

export function assetsFor(jurisdictionCode, assets = DEMO_ASSETS) {
  return assets.filter((a) => a.jurisdiction === jurisdictionCode);
}

/** Problems a citizen can report for an asset type (the healthy state is not a problem). */
export function reportableConditions(assetType) {
  return (CONDITIONS[assetType] || []).filter((c) => c !== HEALTHY_CONDITION[assetType]);
}

/** Public configuration for the form. Asset entries carry no coordinates. */
export function buildPublicConfig({ jurisdictions = DEMO_JURISDICTIONS, assets = DEMO_ASSETS } = {}) {
  return {
    workflowVersion: WORKFLOW_VERSION,
    ruleVersion: RULE_VERSION,
    routingRuleVersion: ROUTING_RULE_VERSION,
    jurisdictions: Object.values(jurisdictions).map((j) => ({ code: j.code, label: j.label, bounds: { ...j.bounds } })),
    assets: assets.map((a) => ({ id: a.id, jurisdiction: a.jurisdiction, type: a.type, roadClass: a.roadClass, label: a.label })),
    assetTypes: ASSET_TYPES.map((t) => ({
      value: t,
      label: ASSET_TYPE_LABELS[t],
      conditions: reportableConditions(t).map((c) => ({ value: c, label: CONDITION_LABELS[c] })),
    })),
    roadClasses: ROAD_CLASSES.map((r) => ({ value: r, label: ROAD_CLASS_LABELS[r] })),
    limits: { noteMax: NOTE_MAX, appealReasonMax: APPEAL_REASON_MAX },
    notices: { privacy: workflowCatalog.t('en', 'privacy.notice'), review: workflowCatalog.t('en', 'review.notice') },
  };
}

// ---------------------------------------------------------------------------
// Citizen intake: the form body becomes a report for the engine's validateReport.
// ---------------------------------------------------------------------------

const BODY_KEYS = new Set(['jurisdiction', 'assetType', 'assetId', 'location', 'roadClass', 'declaredCondition', 'observedAt', 'note', 'clientRequestId']);
const CLIENT_REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

const inBounds = (loc, b) => !b || (loc.lat >= b.minLat && loc.lat <= b.maxLat && loc.lon >= b.minLon && loc.lon <= b.maxLon);

/**
 * Check a citizen form body and turn it into an engine report. The caller supplies
 * the server-made `reportId` and the pseudonymous `reporterBucket`; the body cannot
 * set either. Returns { ok:false, code:'personal_data'|'invalid', errors } or
 * { ok:true, jurisdiction, asset, note, raw, report }.
 */
export function buildCitizenReport(body, { reportId, reporterBucket, nowMs, jurisdictions = DEMO_JURISDICTIONS, assets = DEMO_ASSETS } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, code: 'invalid', errors: ['report must be an object'] };
  const forbidden = findForbiddenContent(body);
  if (forbidden.length) {
    return { ok: false, code: 'personal_data', errors: ['Remove names, phone numbers, e-mail addresses, vehicle numbers and other personal details.'] };
  }
  const errors = [];
  for (const k of Object.keys(body)) if (!BODY_KEYS.has(k)) errors.push(`unknown field: ${k}`);
  const j = Object.prototype.hasOwnProperty.call(jurisdictions, body.jurisdiction) ? jurisdictions[body.jurisdiction] : null;
  if (!j) errors.push('jurisdiction is not supported');
  if (!ASSET_TYPES.includes(body.assetType)) errors.push('assetType invalid');
  else if (!reportableConditions(body.assetType).includes(body.declaredCondition)) errors.push('choose the problem you saw');

  let location = null;
  let roadClass = null;
  let asset = null;
  const hasAsset = body.assetId !== undefined && body.assetId !== null && body.assetId !== '';
  if (hasAsset) {
    if (body.location !== undefined || body.roadClass !== undefined) errors.push('send either assetId, or location and roadClass, not both');
    asset = assets.find((a) => a.id === body.assetId && a.jurisdiction === body.jurisdiction) || null;
    if (!asset) errors.push('assetId is not a listed location in this area');
    else if (asset.type !== body.assetType) errors.push('the listed location is a different kind of asset');
    else {
      location = { lat: asset.lat, lon: asset.lon };
      roadClass = asset.roadClass;
    }
  } else {
    const loc = body.location;
    const extraKeys = loc && typeof loc === 'object' ? Object.keys(loc).filter((k) => k !== 'lat' && k !== 'lon') : [];
    if (!loc || typeof loc !== 'object' || Array.isArray(loc) || extraKeys.length || !isValidLatLon(loc.lat, loc.lon)) errors.push('location invalid');
    else if (j && !inBounds(loc, j.bounds)) errors.push('location is outside the selected area');
    else location = { lat: loc.lat, lon: loc.lon };
    if (!ROAD_CLASSES.includes(body.roadClass)) errors.push('roadClass invalid');
    else roadClass = body.roadClass;
  }

  let note = '';
  if (body.note !== undefined && body.note !== null && body.note !== '') {
    const n = sanitizeNote(body.note, NOTE_MAX);
    if (!n.ok) errors.push(n.error);
    else note = n.value;
  }
  if (body.clientRequestId !== undefined && !(typeof body.clientRequestId === 'string' && CLIENT_REQUEST_ID_RE.test(body.clientRequestId))) {
    errors.push('clientRequestId invalid');
  }
  if (!isOpaqueId(reportId) || !isOpaqueId(reporterBucket)) errors.push('server ids missing');
  if (errors.length) return { ok: false, code: 'invalid', errors };

  const raw = {
    schemaVersion: SCHEMA_VERSION,
    reportId,
    assetType: body.assetType,
    roadClass,
    location,
    capturedAt: body.observedAt,
    declaredCondition: body.declaredCondition,
    reporterBucket,
  };
  const v = validateReport(raw, { nowMs, imageOptional: true });
  if (!v.ok) return { ok: false, code: 'invalid', errors: v.errors.map((e) => e.replace('capturedAt', 'observedAt')) };
  return { ok: true, jurisdiction: j, asset, note, raw, report: v.report };
}

// ---------------------------------------------------------------------------
// Routing (deterministic, additive to the engine's priority rules).
// ---------------------------------------------------------------------------

const ROUTING_TABLE = Object.freeze({
  traffic_signal: 'signal_maintenance',
  zebra_crossing: 'road_markings',
  road_sign: 'signage',
});

/**
 * Which municipal team fixes this, and who else is told. A dark or stuck-flashing
 * signal that is urgent, or in a school zone, also asks traffic police to manage the
 * junction until it is repaired. Only the confirmed or reported condition is used.
 */
export function routeIncident({ assetType, condition, tier, roadClass }) {
  const team = ROUTING_TABLE[assetType] || null;
  if (!team || !(CONDITIONS[assetType] || []).includes(condition) || condition === HEALTHY_CONDITION[assetType]) {
    return { team: null, alsoNotify: [], reason: 'no_defect', ruleVersion: ROUTING_RULE_VERSION };
  }
  const alsoNotify = [];
  if (assetType === 'traffic_signal' && (condition === 'dark' || condition === 'flashing_fault') && (tier === 'urgent' || roadClass === 'school_zone')) {
    alsoNotify.push('traffic_police');
  }
  return { team, alsoNotify, reason: alsoNotify.length ? 'signal_fault_needs_junction_control' : 'asset_type_team', ruleVersion: ROUTING_RULE_VERSION };
}

// ---------------------------------------------------------------------------
// Roles and permissions.
// ---------------------------------------------------------------------------

export const MUNICIPAL_ROLES = Object.freeze(['reviewer', 'supervisor', 'maintenance', 'auditor']);

/** Engine permissions plus the workflow-only actions. */
export const WORKFLOW_PERMISSIONS = Object.freeze({
  reviewer: Object.freeze([...ROLE_PERMISSIONS.reviewer, 'view_notifications']),
  supervisor: Object.freeze([...ROLE_PERMISSIONS.supervisor, 'view_notifications', 'run_escalation', 'view_audit']),
  maintenance: Object.freeze([...ROLE_PERMISSIONS.maintenance, 'view_notifications']),
  auditor: Object.freeze([...ROLE_PERMISSIONS.auditor, 'view_audit']),
  reporter: Object.freeze([...ROLE_PERMISSIONS.reporter]),
});

export const canDo = (role, action) => (WORKFLOW_PERMISSIONS[role] || []).includes(action);

/**
 * App role (admin or citizen, from Clerk publicMetadata.role) to workflow role. An
 * admin gets the municipal role from publicMetadata.municipalRole, and the least
 * powerful staff role (reviewer) when it is missing or unknown.
 */
export function workflowRoleFor(appRole, municipalRole) {
  if (appRole !== 'admin') return 'reporter';
  return MUNICIPAL_ROLES.includes(municipalRole) ? municipalRole : 'reviewer';
}

// ---------------------------------------------------------------------------
// Views: what staff and reporters see. Reporter buckets never leave the server.
// ---------------------------------------------------------------------------

const APPEALABLE = ['confirmed', 'corrected', 'dismissed'];

export function citizenStatusFor(incident, { locale = 'en' } = {}) {
  const review = incident ? incident.review : null;
  const rs = review ? review.status : 'pending';
  let code = 'received';
  if (incident) {
    if (incident.status === 'resolved') code = 'resolved';
    else if (rs === 'appealed') code = 'appeal_pending';
    else if (rs === 'appeal_upheld') code = 'appeal_upheld';
    else if (rs === 'appeal_rejected') code = 'appeal_rejected';
    else if (incident.status === 'verified') code = 'verified';
    else if (incident.status === 'dismissed') code = 'not_confirmed';
    else if (rs === 'in_review') code = 'in_review';
  }
  const teamCode = incident && incident.routing ? incident.routing.team : null;
  const team = teamCode ? TEAM_LABELS[teamCode] : 'municipal';
  return { code, label: STATUS_LABELS[code], detail: workflowCatalog.t(locale, `status.${code}`, { team }) };
}

/** A reporter of this incident may appeal once a decision exists and until it is repaired. */
export function canAppealFor(incident, actorRef) {
  if (!incident || !incident.review || incident.status === 'resolved') return false;
  if (!APPEALABLE.includes(incident.review.status)) return false;
  return (incident.reports || []).some((r) => r.bucket && r.bucket === actorRef);
}

export function availableActionsFor(incident, actor) {
  const role = actor ? actor.role : null;
  const review = incident.review || {};
  const out = [];
  if (canDo(role, 'claim') && review.status === 'pending') out.push('claim');
  if (canDo(role, 'decide') && review.status === 'in_review' && review.reviewer === actor.id) out.push('decide');
  if (canDo(role, 'resolve_incident') && incident.status === 'verified' && review.status !== 'appealed') out.push('resolve');
  if (canDo(role, 'resolve_appeal') && review.status === 'appealed' && !(review.decision && review.decision.by === actor.id)) out.push('resolve_appeal');
  return out;
}

const withoutKeys = (obj, keys) => {
  const out = { ...obj };
  for (const k of keys) delete out[k];
  return out;
};

const labelForAsset = (assetId, assets) => {
  const a = assetId ? assets.find((x) => x.id === assetId) : null;
  return a ? a.label : null;
};

/** Staff view of an incident. No reporter buckets, no reviewer ids (only "by me"). */
export function toStaffIncidentView(doc, { actor, nowMs, policy = DEFAULT_POLICY, assets = DEMO_ASSETS } = {}) {
  const review = doc.review || null;
  const decision = review && review.decision;
  const appeal = review && review.appeal;
  return {
    id: doc.id,
    jurisdiction: doc.jurisdiction,
    assetType: doc.assetType,
    assetId: doc.assetId,
    assetLabel: labelForAsset(doc.assetId, assets),
    roadClass: doc.roadClass,
    location: doc.location ? { lat: doc.location.lat, lon: doc.location.lon } : null,
    condition: doc.condition,
    status: doc.status,
    tier: doc.tier,
    priorityScore: doc.priorityScore,
    distinctReports: doc.distinctReports,
    reportCount: (doc.reports || []).length,
    firstReportedAt: doc.firstReportedAt,
    lastReportAt: doc.lastReportAt,
    verifiedAt: doc.verifiedAt,
    updatedAt: doc.updatedAt || null,
    linkReason: doc.linkReason,
    routing: doc.routing || routeIncident(doc),
    ruleVersion: doc.ruleVersion,
    modelVersion: doc.modelVersion ?? null,
    escalation: evaluateEscalation(doc, nowMs, policy),
    review: review ? {
      status: review.status,
      reason: review.reason,
      claimed: !!review.reviewer,
      claimedByMe: !!actor && review.reviewer === actor.id,
      decision: decision ? { decision: decision.decision, finalLabel: decision.finalLabel, note: decision.note, at: decision.at, byMe: !!actor && decision.by === actor.id } : null,
      appeal: appeal ? {
        reason: appeal.reason,
        at: appeal.at,
        outcome: appeal.outcome ? { outcome: appeal.outcome.outcome, finalLabel: appeal.outcome.finalLabel, note: appeal.outcome.note, at: appeal.outcome.at } : null,
      } : null,
    } : null,
    citizenNotes: (doc.citizenNotes || []).map((n) => ({ at: n.at, condition: n.condition, note: n.note })),
    history: (doc.history || []).map((h) => withoutKeys(h, ['by', 'reportId'])),
    availableActions: actor ? availableActionsFor(doc, actor) : [],
  };
}

/** Reporter view of one of their own reports and the incident it joined. */
export function toCitizenReportView(report, incident, { actorRef, assets = DEMO_ASSETS } = {}) {
  const appeal = incident && incident.review ? incident.review.appeal : null;
  return {
    trackingRef: report.reportId,
    jurisdiction: report.jurisdiction,
    assetType: report.assetType,
    assetLabel: labelForAsset(report.assetId, assets),
    declaredCondition: report.declaredCondition,
    observedAt: report.observedAt,
    submittedAt: report.submittedAt,
    note: report.note || '',
    status: citizenStatusFor(incident),
    incident: incident ? {
      id: incident.id,
      condition: incident.condition,
      status: incident.status,
      tier: incident.tier,
      distinctReports: incident.distinctReports,
      team: incident.routing ? incident.routing.team : null,
      updatedAt: incident.updatedAt || null,
      timeline: (incident.history || []).map((h) => ({ at: h.at, event: h.event })),
    } : null,
    canAppeal: canAppealFor(incident, actorRef),
    appeal: appeal ? { at: appeal.at, outcome: appeal.outcome ? appeal.outcome.outcome : null } : null,
  };
}

// ---------------------------------------------------------------------------
// Operations on persisted state. Each takes the loaded state and a context and
// returns { result, writes }. `writes` is null when nothing must be stored.
//
// state: { incidents: [incident document], auditHead: { seq, hash } | null,
//          existingReport?: report document | null }
// ctx:   { jurisdictionCode, jurisdictionConfig, assets, policy, now(), nowMs(),
//          newIncidentId(), newId() }
// ---------------------------------------------------------------------------

/** Build the context for one jurisdiction. Throws for an unknown code. */
export function buildWorkflowContext({ jurisdictionCode, jurisdictions = DEMO_JURISDICTIONS, assets = DEMO_ASSETS, policy = DEFAULT_POLICY, nowMs, newIncidentId, newId }) {
  const config = Object.prototype.hasOwnProperty.call(jurisdictions, jurisdictionCode) ? jurisdictions[jurisdictionCode] : null;
  if (!config) throw new Error('unknown jurisdiction');
  return {
    jurisdictionCode,
    jurisdictionConfig: config,
    assets: assetsFor(jurisdictionCode, assets),
    policy,
    nowMs,
    now: () => new Date(nowMs()).toISOString(),
    newIncidentId,
    newId,
  };
}

function hydrate(state, ctx) {
  const docs = state.incidents || [];
  const monitor = createSignalCrossingMonitor({
    jurisdiction: ctx.jurisdictionConfig,
    assets: ctx.assets,
    policy: ctx.policy || DEFAULT_POLICY,
    now: ctx.now,
    nowMs: ctx.nowMs,
    auditHead: state.auditHead || null,
    initialIncidents: docs.map((d) => withoutKeys(d, ['review'])),
    initialReviewItems: docs.map((d) => d.review).filter(Boolean),
    newIncidentId: ctx.newIncidentId,
    imageOptional: true,
  });
  return { monitor, before: new Map(docs.map((d) => [d.id, d])) };
}

const comparable = (doc) => stableStringify({ ...doc, updatedAt: undefined, createdAt: undefined });

function routingNotification(doc, to, kind, ctx) {
  const key = kind === 'routed' ? 'notify.routed' : 'notify.junction_control';
  return {
    id: ctx.newId(),
    jurisdiction: ctx.jurisdictionCode,
    incidentId: doc.id,
    kind: 'routing',
    action: kind === 'routed' ? 'route_to_team' : 'request_junction_control',
    to,
    reason: doc.routing.reason,
    text: workflowCatalog.t('en', key, { incident: doc.id, condition: CONDITION_LABELS[doc.condition] || doc.condition, team: TEAM_LABELS[to] || to }),
    createdAt: ctx.now(),
  };
}

/**
 * Turn the engine's state back into documents. Applies per-incident patches, keeps
 * routing current, sends a routing notice when an incident becomes verified and
 * returns only the documents that changed, plus the new audit entries.
 */
function collectWrites(h, ctx, { patches = {}, reports = [], notifications = [] } = {}) {
  const { monitor, before } = h;
  const nowIso = ctx.now();
  const outNotifications = [...notifications];
  const changed = [];
  for (const inc of monitor.incidents.list()) {
    const prev = before.get(inc.id) || null;
    const doc = {
      ...inc,
      jurisdiction: ctx.jurisdictionCode,
      review: monitor.queue.get(`rev-${inc.id}`),
      notifiedActions: inc.notifiedActions || [],
      citizenNotes: inc.citizenNotes || [],
    };
    if (patches[inc.id]) patches[inc.id](doc);
    doc.routing = routeIncident(doc);
    if (doc.status === 'verified' && (!prev || prev.status !== 'verified') && doc.routing.team) {
      outNotifications.push(routingNotification(doc, doc.routing.team, 'routed', ctx));
      for (const extra of doc.routing.alsoNotify) outNotifications.push(routingNotification(doc, extra, 'junction_control', ctx));
      monitor.audit.append('incident.routed', { subjectId: doc.id, data: { team: doc.routing.team, alsoNotify: doc.routing.alsoNotify, ruleVersion: ROUTING_RULE_VERSION } });
    }
    doc.createdAt = prev && prev.createdAt ? prev.createdAt : nowIso;
    doc.updatedAt = prev ? prev.updatedAt || nowIso : nowIso;
    if (!prev || comparable(doc) !== comparable(prev)) {
      doc.updatedAt = nowIso;
      changed.push(doc);
    }
  }
  return { incidents: changed, reports, notifications: outNotifications, audit: monitor.audit.entries() };
}

const fail = (result, writes = null) => ({ result, writes });

/**
 * Store a citizen report: validation, triage (manual, no model), asset linkage,
 * de-duplication and the review item all come from the engine. A repeated request
 * (same report id) returns the stored report and writes nothing.
 */
export async function submitCitizenReport(state, built, ctx) {
  if (state.existingReport) return { result: { ok: true, replay: true, report: state.existingReport }, writes: null };
  const h = hydrate(state, ctx);
  const res = await h.monitor.submit(built.raw);
  if (!res.ok) return fail(res);
  const report = {
    reportId: built.raw.reportId,
    jurisdiction: ctx.jurisdictionCode,
    incidentId: res.incident.id,
    reporterBucket: built.raw.reporterBucket,
    assetType: built.raw.assetType,
    assetId: built.asset ? built.asset.id : null,
    declaredCondition: built.raw.declaredCondition,
    observedAt: built.raw.capturedAt,
    note: built.note || '',
    submittedAt: ctx.now(),
    workflowVersion: WORKFLOW_VERSION,
  };
  const patches = {};
  if (built.note) {
    patches[res.incident.id] = (doc) => {
      doc.citizenNotes = [...doc.citizenNotes, { at: report.submittedAt, condition: report.declaredCondition, note: built.note }].slice(-MAX_CITIZEN_NOTES);
    };
  }
  const writes = collectWrites(h, ctx, { patches, reports: [report] });
  const incident = writes.incidents.find((d) => d.id === res.incident.id) || null;
  return { result: { ok: true, replay: false, merged: res.merged, report, incident, link: res.link, triage: res.triage }, writes };
}

function reopenAfterAppeal(doc, label, ctx) {
  doc.condition = label;
  doc.status = 'verified';
  doc.verifiedAt = ctx.now();
  const p = computePriority({ assetType: doc.assetType, condition: label, roadClass: doc.roadClass, capturedAt: doc.lastReportAt, distinctReports: doc.distinctReports }, ctx.jurisdictionConfig, ctx.policy || DEFAULT_POLICY);
  doc.priorityScore = p.score;
  doc.tier = p.tier;
  doc.priorityFactors = p.factors;
  doc.history = [...doc.history, { at: ctx.now(), event: 'reopened_on_appeal', condition: label }];
}

export const INCIDENT_ACTIONS = Object.freeze(['claim', 'decide', 'resolve', 'appeal', 'resolve_appeal']);

/**
 * One human step on an incident: claim, decide (confirm, correct, dismiss), resolve
 * (repaired), appeal (a reporter of this incident) or resolve_appeal (four eyes).
 * Role checks are the engine's; a denied action still writes its audit entry.
 */
export function applyIncidentAction(state, { action, incidentId, actor, input = {} }, ctx) {
  if (!INCIDENT_ACTIONS.includes(action)) return fail({ ok: false, code: 'unknown_action' });
  const h = hydrate(state, ctx);
  const { monitor } = h;
  const inc = monitor.incidents.get(incidentId);
  if (!inc) return fail({ ok: false, code: 'not_found' });
  const revId = `rev-${incidentId}`;
  const patches = {};
  let r;
  if (action === 'claim') {
    r = monitor.queue.claim(actor, revId);
  } else if (action === 'decide') {
    r = monitor.queue.decide(actor, revId, { decision: input.decision, finalLabel: input.finalLabel ?? null, note: input.note ?? '' });
    if (r.ok) {
      const applied = monitor.incidents.applyReview(incidentId, r.item);
      if (!applied.ok) return fail(applied);
    }
  } else if (action === 'resolve') {
    const item = monitor.queue.get(revId);
    if (item && item.status === 'appealed') return fail({ ok: false, code: 'appeal_pending' });
    r = monitor.incidents.resolve(actor, incidentId, { note: input.note ?? '' });
  } else if (action === 'appeal') {
    if (!(inc.reports || []).some((x) => x.bucket && x.bucket === actor.id)) return fail({ ok: false, code: 'not_your_report' });
    if (inc.status === 'resolved') return fail({ ok: false, code: 'bad_state' });
    const reason = typeof input.reason === 'string' && input.reason.length > APPEAL_REASON_MAX ? null : input.reason;
    if (reason === null) return fail({ ok: false, code: 'invalid_reason' });
    r = monitor.queue.appeal(actor, revId, { reason });
  } else {
    r = monitor.queue.resolveAppeal(actor, revId, { outcome: input.outcome, finalLabel: input.finalLabel ?? null, note: input.note ?? '' });
    if (r.ok && r.item.status === 'appeal_upheld') {
      const label = r.item.appeal.outcome.finalLabel;
      if (!(CONDITIONS[inc.assetType] || []).includes(label)) return fail({ ok: false, code: 'invalid_final_label' });
      if (inc.status === 'open_unverified' || inc.status === 'verified') {
        const applied = monitor.incidents.applyReview(incidentId, r.item);
        if (!applied.ok) return fail(applied);
      } else if (inc.status === 'dismissed' && label !== HEALTHY_CONDITION[inc.assetType]) {
        // The engine keeps a dismissed incident closed; the workflow reopens it as verified.
        patches[incidentId] = (doc) => reopenAfterAppeal(doc, label, ctx);
        monitor.audit.append('incident.reopened_on_appeal', { subjectId: incidentId, data: { condition: label } });
      }
    }
  }
  if (!r.ok) {
    const writes = r.code === 'forbidden' ? { incidents: [], reports: [], notifications: [], audit: monitor.audit.entries() } : null;
    return fail(r, writes);
  }
  const writes = collectWrites(h, ctx, { patches });
  const incident = writes.incidents.find((d) => d.id === incidentId) || h.before.get(incidentId);
  return { result: { ok: true, incident }, writes };
}

/**
 * Check every open incident against the engine's SLA rules and create one
 * notification per new escalation step. Repeating the sweep does not repeat a
 * notification: the steps already sent are kept on the incident.
 */
export function runEscalationSweep(state, { actor }, ctx) {
  if (!actor || !isOpaqueId(actor.id) || !canDo(actor.role, 'run_escalation')) return fail({ ok: false, code: 'forbidden' });
  const h = hydrate(state, ctx);
  const nowMs = ctx.nowMs();
  const policy = ctx.policy || DEFAULT_POLICY;
  const created = [];
  const patches = {};
  let checked = 0;
  for (const inc of h.monitor.incidents.list()) {
    if (inc.status !== 'open_unverified' && inc.status !== 'verified') continue;
    checked += 1;
    const step = evaluateEscalation(inc, nowMs, policy);
    if (step.action === 'none' || (inc.notifiedActions || []).includes(step.action)) continue;
    const n = buildNotification(step, inc.id);
    created.push({
      id: ctx.newId(), jurisdiction: ctx.jurisdictionCode, incidentId: inc.id, kind: 'escalation',
      action: step.action, to: n.to, reason: n.reason, text: n.text, createdAt: ctx.now(),
    });
    patches[inc.id] = (doc) => {
      doc.notifiedActions = [...doc.notifiedActions, step.action];
      doc.history = [...doc.history, { at: ctx.now(), event: 'escalated', action: step.action }];
    };
    h.monitor.audit.append('escalation.notified', { subjectId: inc.id, data: { action: step.action, reason: step.reason } });
  }
  h.monitor.audit.append('escalation.sweep_run', { actorId: actor.id, actorRole: actor.role, data: { checked, notified: created.length } });
  const writes = collectWrites(h, ctx, { patches, notifications: created });
  return { result: { ok: true, checked, notified: created.length, notifications: created }, writes };
}

const TIER_RANK = { none: 0, routine: 1, priority: 2, urgent: 3 };

/** Open incidents first by tier, then score; closed ones by last update. */
export function sortIncidentsForQueue(docs) {
  const open = (d) => d.status === 'open_unverified' || d.status === 'verified';
  return [...docs].sort((a, b) => {
    if (open(a) !== open(b)) return open(a) ? -1 : 1;
    if (open(a)) {
      return (TIER_RANK[b.tier] || 0) - (TIER_RANK[a.tier] || 0) || b.priorityScore - a.priorityScore || (a.id < b.id ? -1 : 1);
    }
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || (a.id < b.id ? -1 : 1);
  });
}
