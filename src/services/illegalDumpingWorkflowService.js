/**
 * Illegal-dumping reporting and hotspot inspection workflow (#2745).
 *
 * Application glue around the existing hotspot service (src/services/dumpingHotspotService.js, #2725).
 * It does not cluster, validate, review or audit on its own: it loads stored records into that
 * service, runs one operation, and works out what changed so a store can persist it. It also builds
 * the views the API returns (citizen status, staff dashboard, public ward summary) and the in-app
 * notifications. Pure and dependency-free, so the API handler, the page and the tests share it.
 *
 * Wards, names, centres and bounds come from the existing ward heatmap data
 * (src/data/wardIssueHeatmapContract.js). All demo records built here are synthetic.
 */
import {
  CITIZEN_REPORT_SCHEMA_VERSION,
  DEFAULT_POLICY,
  INSPECTION_OUTCOMES,
  INSPECTION_STATUS_FLOW,
  ROLE_PERMISSIONS,
  RULE_VERSION,
  WASTE_TYPES,
  coarsenLatLon,
  createDumpingHotspotService,
  createMessageCatalog,
  isOpaqueId,
  sha256Hex,
  stableStringify,
  verifyAuditChain,
  wardHeatmap,
} from './dumpingHotspotService.js';
import { MUNICIPAL_WARDS } from '../data/wardIssueHeatmapContract.js';

export const WORKFLOW_VERSION = 'illegal-dumping-workflow/1';
export const STAFF_ROLES = Object.freeze(['reviewer', 'supervisor', 'inspector', 'auditor']);
/** A location may sit this far (degrees, about 1.1 km) outside the ward's bounding box. */
export const WARD_MARGIN_DEG = 0.01;
export const MAX_REPORTS_PER_REPORTER_PER_DAY = 5;
export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 500;

export const DUMPING_WARDS = Object.freeze(MUNICIPAL_WARDS.map((w) => Object.freeze({
  id: w.id, name: w.name, zone: w.zone,
  center: Object.freeze({ lat: w.center[0], lon: w.center[1] }),
  bounds: Object.freeze({ ...w.bounds }),
})));
export const WARD_IDS = Object.freeze(DUMPING_WARDS.map((w) => w.id));

export const WASTE_TYPE_LABELS = Object.freeze({
  bulk: 'Bulky items (furniture, mattresses)',
  construction_debris: 'Construction and demolition debris',
  household_bags: 'Household waste in bags',
  green_waste: 'Garden and green waste',
  suspected_hazardous: 'Possibly hazardous (chemicals, medical waste, batteries)',
  unknown: 'Not sure',
});

export const TASK_STATUS_LABELS = Object.freeze({
  open: 'Approved, not yet scheduled',
  scheduled: 'Inspection scheduled',
  in_progress: 'Inspection in progress',
  completed: 'Inspection completed',
  cancelled: 'Inspection cancelled',
});
export const OUTCOME_LABELS = Object.freeze({
  site_cleared: 'Site cleared',
  cleanup_requested: 'Clean-up requested',
  no_dumping_found: 'No dumping found',
});
export const HOTSPOT_STATUS_LABELS = Object.freeze({
  proposed: 'Suggested, waiting for review',
  confirmed: 'Confirmed by a reviewer',
  false_positive: 'Rejected (not a hotspot)',
  appealed: 'Under appeal',
  task_created: 'Inspection approved',
});

/** Notification and status texts. English base; other locales can be registered on the catalog. */
export const WORKFLOW_MESSAGES = Object.freeze({
  'status.awaiting_review': 'Received. Waiting for a municipal reviewer.',
  'status.confirmed': 'A reviewer confirmed dumping here. It now counts towards hotspot detection.',
  'status.not_confirmed': 'A reviewer could not confirm dumping from this report.',
  'status.in_suggested_hotspot': 'Part of a suggested hotspot that staff are reviewing.',
  'status.in_confirmed_hotspot': 'Part of a confirmed hotspot. A supervisor can now approve an inspection.',
  'status.hotspot_not_confirmed': 'Staff reviewed the area and did not confirm a hotspot.',
  'status.under_appeal': 'The hotspot decision for this area is under appeal.',
  'status.inspection': 'Inspection: {status}.',
  'status.inspection_done': 'Inspection completed: {outcome}.',
  'notify.report_dumping': 'Your report from {date} in {ward} was confirmed as dumping by a reviewer.',
  'notify.report_not_dumping': 'Your report from {date} in {ward} was reviewed. Dumping could not be confirmed.',
  'notify.hotspot_confirmed': 'Staff confirmed a dumping hotspot in {ward} that includes your report.',
  'notify.hotspot_rejected': 'Staff reviewed a suggested hotspot in {ward} that included your report and did not confirm it.',
  'notify.task_created': 'An inspection of a dumping hotspot in {ward} was approved.',
  'notify.task_status': 'Inspection of a dumping hotspot in {ward}: {status}.',
  'staff.hotspot_proposed': 'New suggested hotspot in {ward} needs review ({reporters} different reporters).',
  'staff.hotspot_confirmed': 'Hotspot in {ward} confirmed. A supervisor can approve an inspection task.',
  'staff.hotspot_rejected': 'Suggested hotspot in {ward} was rejected as a false positive.',
  'staff.task_created': 'Inspection task approved for a hotspot in {ward}.',
  'staff.task_status': 'Inspection task in {ward}: {status}.',
  'privacy.form': 'Describe the waste and the place only. Do not include names, phone numbers, e-mail addresses, vehicle numbers or anything that identifies a person.',
  'privacy.purpose': 'A hotspot is a suggestion about a place, not a finding about any person. Staff review every suggestion before any inspection.',
});
export const workflowMessages = createMessageCatalog(WORKFLOW_MESSAGES);
const t = (key, params) => workflowMessages.t('en', key, params);

export const wardById = (id) => DUMPING_WARDS.find((w) => w.id === id) || null;
const wardName = (id) => (wardById(id) || { name: id }).name;

/** True when the point is inside the ward's bounding box, with a small margin. */
export function locationInWard(wardId, location, margin = WARD_MARGIN_DEG) {
  const w = wardById(wardId);
  if (!w || !location || !Number.isFinite(location.lat) || !Number.isFinite(location.lon)) return false;
  const b = w.bounds;
  return location.lat <= b.north + margin && location.lat >= b.south - margin && location.lon <= b.east + margin && location.lon >= b.west - margin;
}

/**
 * Digest written with letters only (0-9 become g-p). Ids made this way can never look like a phone
 * number to the contact-detail scan that runs on audit data.
 */
export function letterDigest(text, length = 24) {
  return sha256Hex(text).slice(0, length).replace(/[0-9]/g, (d) => String.fromCharCode(103 + Number(d)));
}

/**
 * Opaque pseudonym for an account. Reporters get `rb-...` (used to count distinct reporters and to
 * find "my reports"), staff get `st-...` (the audit actor). The account id itself is never stored.
 */
export function pseudonymFor(kind, userId, salt) {
  if (typeof userId !== 'string' || !userId) throw new Error('userId required');
  const prefix = kind === 'reporter' ? 'rb' : 'st';
  return `${prefix}-${letterDigest(`${String(salt || '')}|${kind}|${userId}`)}`;
}

/** Report id from the reporter pseudonym and the form's submission id, so a retried submit is the same report. */
export function reportIdFor(reporterBucket, submissionId) {
  return `dr-${letterDigest(`${reporterBucket}|${submissionId}`)}`;
}

/** Staff role only for app administrators; an administrator without a specific role is a reviewer. */
export function resolveStaffRole({ appRole, requestedRole } = {}) {
  if (appRole !== 'admin') return null;
  const r = typeof requestedRole === 'string' ? requestedRole.trim().toLowerCase() : '';
  return STAFF_ROLES.includes(r) ? r : 'reviewer';
}

/** `['*']` (all wards) when no list is given, otherwise the known ward ids from the list. */
export function normalizeWardScope(wardIds) {
  if (!Array.isArray(wardIds)) return ['*'];
  if (wardIds.includes('*')) return ['*'];
  return [...new Set(wardIds.filter((id) => typeof id === 'string' && WARD_IDS.includes(id)))];
}
export const inWardScope = (scope, wardId) => Array.isArray(scope) && (scope.includes('*') || scope.includes(wardId));

export const staffCan = (staffRole, action) => !!staffRole && (ROLE_PERMISSIONS[staffRole] || []).includes(action);

/** Load stored records into the existing service. Task ids are derived from the hotspot key. */
export function buildService(state, { now = () => new Date().toISOString(), nowMs = () => Date.now(), policy = DEFAULT_POLICY } = {}) {
  return createDumpingHotspotService({
    wards: [...WARD_IDS], policy, now, nowMs, state: state || null,
    taskIdFor: (key) => `task-${String(key).replace(/^hs-/, '')}`,
  });
}

const changed = (beforeList, afterList, keyOf) => {
  const before = new Map((beforeList || []).map((x) => [keyOf(x), stableStringify(x)]));
  return (afterList || []).filter((x) => before.get(keyOf(x)) !== stableStringify(x));
};

/**
 * What an operation changed, ready for `store.commit`. New reports get `submittedAt`; notifications
 * are derived from the new audit entries.
 */
export function collectChanges(before, exported, { nowIso = new Date().toISOString() } = {}) {
  const known = new Set((before.reports || []).map((r) => r.reportId));
  const reports = changed(before.reports, exported.reports, (r) => r.reportId)
    .map((r) => (known.has(r.reportId) || r.submittedAt ? r : { ...r, submittedAt: nowIso }));
  const hotspots = changed(before.hotspots, exported.hotspots, (h) => h.key);
  const tasks = changed(before.tasks, exported.tasks, (x) => x.id);
  const reviewItems = changed(before.reviewItems, exported.reviewItems, (x) => x.id);
  const auditEntries = exported.auditEntries || [];
  const notifications = notificationsFromAudit(auditEntries, exported);
  const empty = !reports.length && !hotspots.length && !tasks.length && !reviewItems.length && !auditEntries.length;
  return { empty, reports, hotspots, tasks, reviewItems, auditEntries, auditHead: exported.auditHead, notifications };
}

const statusText = (task) => (task.status === 'completed' && task.outcome
  ? `${TASK_STATUS_LABELS.completed.toLowerCase()} (${OUTCOME_LABELS[task.outcome].toLowerCase()})`
  : (TASK_STATUS_LABELS[task.status] || task.status).toLowerCase());

/**
 * In-app notifications from audit events. Reporters are addressed by pseudonym, staff by ward feed
 * (`staff:<wardId>`). Texts carry a ward name and a date only: no report ids, no people.
 */
export function notificationsFromAudit(entries, { reports = [], hotspots = [], tasks = [] } = {}) {
  const reportsById = new Map(reports.map((r) => [r.reportId, r]));
  const hotspotsByKey = new Map(hotspots.map((h) => [h.key, h]));
  const tasksById = new Map(tasks.map((x) => [x.id, x]));
  const out = [];
  const push = (entry, recipient, audience, wardId, kind, text, subjectId) => {
    out.push({
      id: `nt-${sha256Hex(`${entry.hash}|${recipient}|${kind}`).slice(0, 24)}`, seq: entry.seq, recipient, audience,
      wardId, kind, text, subjectId, createdAt: entry.at,
    });
  };
  const members = (h) => [...new Set((h ? h.memberReportIds : []).map((id) => reportsById.get(id)).filter((r) => r && r.reporterBucket).map((r) => r.reporterBucket))];
  for (const e of entries) {
    if (e.type === 'evidence.human_reviewed') {
      const r = reportsById.get(e.subjectId);
      if (!r || !r.reporterBucket) continue;
      const key = e.data && e.data.label === 'dumping' ? 'notify.report_dumping' : 'notify.report_not_dumping';
      push(e, r.reporterBucket, 'reporter', r.wardId, 'report_reviewed', t(key, { date: (r.observedOn || r.capturedAt || '').slice(0, 10), ward: wardName(r.wardId) }), r.reportId);
    } else if (e.type === 'hotspot.proposed') {
      const h = hotspotsByKey.get(e.subjectId); if (!h) continue;
      push(e, `staff:${h.wardId}`, 'staff', h.wardId, 'hotspot_proposed', t('staff.hotspot_proposed', { ward: wardName(h.wardId), reporters: e.data.distinctReporters }), h.key);
    } else if (e.type === 'hotspot.review_applied') {
      const h = hotspotsByKey.get(e.subjectId); if (!h) continue;
      const ok = e.data.outcome === 'confirmed';
      push(e, `staff:${h.wardId}`, 'staff', h.wardId, ok ? 'hotspot_confirmed' : 'hotspot_rejected', t(ok ? 'staff.hotspot_confirmed' : 'staff.hotspot_rejected', { ward: wardName(h.wardId) }), h.key);
      for (const b of members(h)) push(e, b, 'reporter', h.wardId, ok ? 'hotspot_confirmed' : 'hotspot_rejected', t(ok ? 'notify.hotspot_confirmed' : 'notify.hotspot_rejected', { ward: wardName(h.wardId) }), h.key);
    } else if (e.type === 'task.created' || e.type === 'task.status_changed') {
      const task = tasksById.get(e.subjectId); if (!task) continue;
      const h = hotspotsByKey.get(task.hotspotKey);
      const created = e.type === 'task.created';
      const status = created ? TASK_STATUS_LABELS.open.toLowerCase() : statusText({ status: e.data.to, outcome: e.data.outcome });
      push(e, `staff:${task.wardId}`, 'staff', task.wardId, created ? 'task_created' : 'task_status', t(created ? 'staff.task_created' : 'staff.task_status', { ward: wardName(task.wardId), status }), task.id);
      for (const b of members(h)) push(e, b, 'reporter', task.wardId, created ? 'task_created' : 'task_status', t(created ? 'notify.task_created' : 'notify.task_status', { ward: wardName(task.wardId), status }), task.id);
    }
  }
  return out;
}

/** Plain-language status of one report for the person who sent it. */
export function reportStatusFor(report, hotspots = [], tasks = []) {
  if (report.humanLabel === 'not_dumping') return { code: 'not_confirmed', text: t('status.not_confirmed') };
  const h = hotspots.find((x) => Array.isArray(x.memberReportIds) && x.memberReportIds.includes(report.reportId));
  if (h) {
    if (h.status === 'proposed') return { code: 'in_suggested_hotspot', text: t('status.in_suggested_hotspot') };
    if (h.status === 'confirmed') return { code: 'in_confirmed_hotspot', text: t('status.in_confirmed_hotspot') };
    if (h.status === 'false_positive') return { code: 'hotspot_not_confirmed', text: t('status.hotspot_not_confirmed') };
    if (h.status === 'appealed') return { code: 'under_appeal', text: t('status.under_appeal') };
    const task = tasks.find((x) => x.id === h.taskId);
    if (task && task.status === 'completed') return { code: 'inspection_completed', text: t('status.inspection_done', { outcome: OUTCOME_LABELS[task.outcome] || 'recorded' }) };
    if (task) return { code: `inspection_${task.status}`, text: t('status.inspection', { status: TASK_STATUS_LABELS[task.status] || task.status }) };
  }
  if (report.humanLabel === 'dumping') return { code: 'confirmed', text: t('status.confirmed') };
  return { code: 'awaiting_review', text: t('status.awaiting_review') };
}

/** What a reporter sees about their own report. */
export function citizenReportView(report, hotspots = [], tasks = []) {
  const status = reportStatusFor(report, hotspots, tasks);
  return {
    reportId: report.reportId, wardId: report.wardId, wardName: wardName(report.wardId), location: report.location,
    observedOn: report.observedOn || report.capturedAt.slice(0, 10), wasteType: report.wasteType,
    wasteTypeLabel: WASTE_TYPE_LABELS[report.wasteType] || report.wasteType, description: report.description || '',
    submittedAt: report.submittedAt || null, status: status.code, statusText: status.text,
  };
}

/** What staff see about a report: no reporter pseudonym. */
export function staffReportView(report) {
  return {
    reportId: report.reportId, wardId: report.wardId, wardName: wardName(report.wardId), location: report.location,
    observedOn: report.observedOn || report.capturedAt.slice(0, 10), wasteType: report.wasteType,
    wasteTypeLabel: WASTE_TYPE_LABELS[report.wasteType] || report.wasteType, description: report.description || '',
    submittedAt: report.submittedAt || null, humanLabel: report.humanLabel, source: report.source || 'image_report',
  };
}

function taskView(task) {
  return {
    id: task.id, hotspotKey: task.hotspotKey, wardId: task.wardId, wardName: wardName(task.wardId), type: task.type,
    status: task.status, statusLabel: TASK_STATUS_LABELS[task.status] || task.status, nextStatuses: [...(INSPECTION_STATUS_FLOW[task.status] || [])],
    scheduledFor: task.scheduledFor || null, outcome: task.outcome || null, createdAt: task.createdAt, updatedAt: task.updatedAt || task.createdAt,
    ruleVersion: task.ruleVersion, snapshotHash: task.snapshotHash, note: task.note || '',
    history: (task.history || []).map((x) => ({ from: x.from, to: x.to, at: x.at, byRole: x.byRole || null, outcome: x.outcome || null, note: x.note || '' })),
  };
}

/** Staff dashboard data, limited to the actor's wards. */
export function staffDashboard(state, { actorId, staffRole, wardScope }) {
  const inScope = (wardId) => inWardScope(wardScope, wardId);
  const items = new Map((state.reviewItems || []).map((it) => [it.id, it]));
  const tasks = (state.tasks || []).filter((x) => inScope(x.wardId));
  const tasksById = new Map(tasks.map((x) => [x.id, x]));
  const reportsToReview = (state.reports || []).filter((r) => inScope(r.wardId) && !r.humanLabel)
    .sort((a, b) => (a.capturedAt < b.capturedAt ? 1 : a.capturedAt > b.capturedAt ? -1 : (a.reportId < b.reportId ? -1 : 1)))
    .slice(0, 200).map(staffReportView);
  const order = { proposed: 0, appealed: 1, confirmed: 2, task_created: 3, false_positive: 4 };
  const hotspots = (state.hotspots || []).filter((h) => inScope(h.wardId))
    .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || (a.createdAt < b.createdAt ? 1 : -1))
    .map((h) => {
      const it = items.get(`rev-${h.key}`);
      const task = h.taskId ? tasksById.get(h.taskId) : null;
      return {
        key: h.key, wardId: h.wardId, wardName: wardName(h.wardId), status: h.status, statusLabel: HOTSPOT_STATUS_LABELS[h.status] || h.status,
        centroid: h.centroid, boundary: h.boundary, areaM2: h.areaM2, boundaryOverridden: !!h.boundaryOverridden,
        memberCount: (h.memberReportIds || []).length, rule: h.rule, createdAt: h.createdAt, ruleVersion: h.ruleVersion,
        review: it ? { status: it.status, claimed: !!it.reviewer, claimedByYou: it.reviewer === actorId, decision: it.decision ? it.decision.decision : null, note: it.decision ? it.decision.note : '' } : null,
        task: task ? { id: task.id, status: task.status, statusLabel: TASK_STATUS_LABELS[task.status] } : null,
      };
    });
  const decided = (state.hotspots || []).filter((h) => inScope(h.wardId) && h.review);
  return {
    staffRole, wardScope,
    can: {
      reviewReports: staffCan(staffRole, 'review_report'), decide: staffCan(staffRole, 'decide'),
      editBoundary: staffCan(staffRole, 'edit_boundary'), createTask: staffCan(staffRole, 'create_task'),
      updateTask: staffCan(staffRole, 'update_task'), viewAudit: ['supervisor', 'auditor'].includes(staffRole),
    },
    reportsToReview, hotspots, tasks: tasks.map(taskView),
    stats: {
      pendingReports: reportsToReview.length,
      proposed: hotspots.filter((h) => h.status === 'proposed').length,
      decided: decided.length,
      falsePositives: decided.filter((h) => h.review.outcome === 'false_positive').length,
      openTasks: tasks.filter((x) => !['completed', 'cancelled'].includes(x.status)).length,
    },
    inspectionOutcomes: INSPECTION_OUTCOMES.map((id) => ({ id, label: OUTCOME_LABELS[id] })),
  };
}

/**
 * Public ward summary from the existing heatmap rules: cells with fewer than 3 distinct reporters are
 * withheld, and only confirmed hotspots are shown, as a coarse point with no report ids.
 */
export function publicSummary(state, nowMs, policy = DEFAULT_POLICY) {
  const heat = wardHeatmap(state.reports || [], nowMs, policy);
  const tasksById = new Map((state.tasks || []).map((x) => [x.id, x]));
  const visible = (state.hotspots || []).filter((h) => h.status === 'confirmed' || h.status === 'task_created');
  const hotspots = visible.map((h) => {
    const task = h.taskId ? tasksById.get(h.taskId) : null;
    return {
      wardId: h.wardId, point: coarsenLatLon(h.centroid.lat, h.centroid.lon, 3),
      status: task ? task.status : 'confirmed', statusLabel: task ? TASK_STATUS_LABELS[task.status] : HOTSPOT_STATUS_LABELS.confirmed,
      outcome: task && task.outcome ? OUTCOME_LABELS[task.outcome] : null,
    };
  }).sort((a, b) => (a.wardId < b.wardId ? -1 : a.wardId > b.wardId ? 1 : a.point.lat - b.point.lat || a.point.lon - b.point.lon));
  const wards = DUMPING_WARDS.map((w) => {
    const hs = hotspots.filter((h) => h.wardId === w.id);
    return {
      wardId: w.id, name: w.name, zone: w.zone, center: w.center, bounds: w.bounds,
      mappedReports: heat.wards[w.id] || 0,
      cells: heat.cells.filter((c) => c.wardId === w.id).map((c) => ({ lat: c.lat, lon: c.lon, count: c.count, intensity: c.intensity })),
      confirmedHotspots: hs.length,
      inspectionsOpen: hs.filter((h) => ['open', 'scheduled', 'in_progress'].includes(h.status)).length,
      inspectionsCompleted: hs.filter((h) => h.status === 'completed').length,
    };
  });
  return {
    wards, hotspots, suppressedCells: heat.suppressedCells, minDistinctReporters: heat.minDistinctReporters,
    windowDays: policy.windowDays, ruleVersion: RULE_VERSION,
  };
}

/** Reports a reporter sent in the 24 hours before `nowMs`. */
export function recentReportCount(reports, reporterBucket, nowMs) {
  return (reports || []).filter((r) => r.reporterBucket === reporterBucket && r.submittedAt && nowMs - Date.parse(r.submittedAt) < 86400000).length;
}

/** Check that a returned window of audit entries is internally consistent (each links to the one before). */
export function verifyAuditWindow(entriesAscending) {
  if (!entriesAscending.length) return { ok: true, length: 0 };
  const first = entriesAscending[0];
  return verifyAuditChain(entriesAscending, { seq: first.seq - 1, hash: first.prevHash });
}

export const publicConfig = () => ({
  wards: DUMPING_WARDS.map((w) => ({ id: w.id, name: w.name, zone: w.zone, center: w.center, bounds: w.bounds })),
  wasteTypes: WASTE_TYPES.map((id) => ({ id, label: WASTE_TYPE_LABELS[id] })),
  windowDays: DEFAULT_POLICY.windowDays,
  descriptionMin: DESCRIPTION_MIN, descriptionMax: DESCRIPTION_MAX,
  schemaVersion: CITIZEN_REPORT_SCHEMA_VERSION, ruleVersion: RULE_VERSION, workflowVersion: WORKFLOW_VERSION,
  thresholds: { ...DEFAULT_POLICY.hotspot }, privacy: [t('privacy.form'), t('privacy.purpose')],
});

/**
 * SYNTHETIC demo records for the in-memory development store: invented reports in one ward from
 * four invented reporter pseudonyms, three of them confirmed by an invented reviewer, so the map and
 * the staff dashboard have something to show. Built through the real service, never written to
 * Firestore.
 */
export function buildSyntheticDemoState(nowMs = Date.now()) {
  const day = (n) => new Date(nowMs - n * 86400000).toISOString().slice(0, 10);
  const iso = () => new Date(nowMs).toISOString();
  const svc = buildService(null, { now: iso, nowMs: () => nowMs });
  const reviewer = { id: 'st-synthetic-reviewer', role: 'reviewer' };
  const site = { lat: 12.9784, lon: 77.6408 };
  const rows = [
    ['synthetic-1', 'rb-synthetic-a', 'ward-101', site, day(3), 'construction_debris', 'Synthetic demo: broken bricks and cement bags beside the drain.'],
    ['synthetic-2', 'rb-synthetic-b', 'ward-101', site, day(2), 'construction_debris', 'Synthetic demo: debris pile has grown along the footpath.'],
    ['synthetic-3', 'rb-synthetic-c', 'ward-101', site, day(2), 'household_bags', 'Synthetic demo: several bags of mixed waste near the same corner.'],
    ['synthetic-4', 'rb-synthetic-d', 'ward-101', { lat: 12.9785, lon: 77.6409 }, day(1), 'bulk', 'Synthetic demo: an old mattress left at the corner.'],
    ['synthetic-5', 'rb-synthetic-a', 'ward-102', { lat: 12.9352, lon: 77.6245 }, day(1), 'green_waste', 'Synthetic demo: cut branches left on the roadside.'],
  ];
  for (const [sid, bucket, wardId, location, observedOn, wasteType, description] of rows) {
    svc.submitCitizenReport({ reportId: reportIdFor(bucket, sid), wardId, location, observedOn, wasteType, description }, { reporterBucket: bucket });
  }
  for (const sid of ['synthetic-1', 'synthetic-2', 'synthetic-3']) {
    const bucket = rows.find((r) => r[0] === sid)[1];
    svc.reviewReport(reviewer, reportIdFor(bucket, sid), 'dumping', 'Synthetic demo review');
  }
  svc.analyze();
  const exported = svc.exportState();
  const changes = collectChanges({ reports: [], hotspots: [], tasks: [], reviewItems: [] }, exported, { nowIso: iso() });
  return { ...changes, synthetic: true };
}

export { INSPECTION_OUTCOMES, INSPECTION_STATUS_FLOW, WASTE_TYPES, isOpaqueId };
