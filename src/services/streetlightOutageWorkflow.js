/**
 * Streetlight outage reporting workflow (#2744).
 *
 * Builds on the core in streetlightOutageService.js (#2724, merged in #2882) and
 * does not replace it. This module turns the core's rules into pure functions on
 * plain outage records, so a server can keep the records in a database between
 * requests (the core's createOutageStore and createReviewQueue keep state in
 * memory only). Reused from the core: privacy scan, note cleaning, coordinate
 * coarsening, triage with manual fallback, night band, intentionally dark zones,
 * pole matching, outage-age tiers, escalation, notifications, grouping, the
 * message catalog and the audit hash format.
 *
 * Simple, deterministic and rule based: no photos, no image processing, no model.
 * A citizen report always goes to a municipal reviewer, who verifies, updates and
 * resolves it. Nothing is confirmed, escalated to a work order or closed
 * automatically; escalation only produces a notification for staff.
 */
import {
  findForbiddenContent,
  sanitizeNote,
  isOpaqueId,
  isValidLatLon,
  parseIsoUtc,
  coarsenLatLon,
  haversineM,
  sha256Hex,
  stableStringify,
  verifyAuditChain,
  createMessageCatalog,
  buildTriage,
  explainTriage,
  isNightCapture,
  matchDarkZone,
  matchPole,
  computeOutageTier,
  evaluateEscalation,
  buildNotification,
  groupOutages,
  MESSAGES,
  SCENE_LABELS,
  CRITICAL_CLASSES,
  DEFAULT_POLICY,
  ROLE_PERMISSIONS,
  RULE_VERSION,
} from './streetlightOutageService.js';

export const WORKFLOW_VERSION = 'streetlight-workflow/1.0.0';

/** What a citizen can say about the light. "on" is not an outage, so it is not offered. */
export const CITIZEN_DECLARED_STATES = Object.freeze(['off', 'flickering', 'dim']);
export const VERIFY_DECISIONS = Object.freeze(['confirmed', 'corrected', 'dismissed']);
export const WORK_STAGES = Object.freeze(['awaiting_crew', 'crew_assigned', 'repair_in_progress']);
export const OPEN_STATUSES = Object.freeze(['open_unconfirmed', 'confirmed']);
export const CLOSED_STATUSES = Object.freeze(['dismissed', 'resolved']);
/** Municipal roles; they map onto ROLE_PERMISSIONS from the core service. */
export const STAFF_ROLES = Object.freeze(['reviewer', 'operator', 'supervisor', 'auditor']);
export const AUDIT_READER_ROLES = Object.freeze(['supervisor', 'auditor']);
export const MAX_REPORTS_PER_OUTAGE = 200;

/** Tracking code shown to the citizen, e.g. SL-ABCD-EFGH-JKMN-PQRS. Letters only, about 72 bits. */
export const TRACKING_CODE_RE = /^SL-[A-Z]{4}-[A-Z]{4}-[A-Z]{4}-[A-Z]{4}$/;
export const OUTAGE_ID_RE = /^slo-[a-z0-9]{6,12}-[a-f0-9]{8}$/;

const DEFECT_LABELS = ['failed'];
const NO_POLE_MERGE_M = 20; // same radius the core's createOutageStore uses for reports without a pole
const POLE_CODE_RE = /^[A-Za-z0-9-]{1,24}$/; // same rule as the core's validateReport
const REPORT_FIELDS = new Set(['reportId', 'jurisdiction', 'location', 'observedAt', 'poleCode', 'declaredState']);
const JURISDICTION_ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const clone = (value) => JSON.parse(JSON.stringify(value));

// ---------------------------------------------------------------------------
// Messages: the core catalog plus workflow status messages, same locale hook.
// ---------------------------------------------------------------------------

export const WORKFLOW_MESSAGES = Object.freeze({
  'status.open_unconfirmed': 'Report received. A municipal reviewer will check it.',
  'status.confirmed': 'A reviewer verified the outage. It is waiting for a repair crew.',
  'status.dismissed': 'A reviewer closed this report without a repair.',
  'status.resolved': 'The streetlight was repaired and the outage is closed.',
  'stage.awaiting_crew': 'Waiting for a repair crew.',
  'stage.crew_assigned': 'A repair crew has been assigned.',
  'stage.repair_in_progress': 'Repair work is in progress.',
  'report.merged': 'Your report was added to an outage that was already reported at the same streetlight.',
});
export const workflowCatalog = createMessageCatalog({ ...MESSAGES, ...WORKFLOW_MESSAGES });

// ---------------------------------------------------------------------------
// Configuration and roles
// ---------------------------------------------------------------------------

/** Checks a jurisdiction list (see src/data/streetlightOutageJurisdictions.js). Throws on bad config. */
export function validateJurisdictions(list) {
  if (!Array.isArray(list) || list.length === 0) throw new Error('at least one jurisdiction is required');
  const ids = new Set();
  for (const j of list) {
    if (!j || !JURISDICTION_ID_RE.test(j.id || '') || ids.has(j.id)) throw new Error(`invalid or duplicate jurisdiction id: ${j && j.id}`);
    ids.add(j.id);
    if (typeof j.name !== 'string' || !j.name.trim()) throw new Error(`${j.id}: name required`);
    if (!Number.isFinite(j.utcOffsetMinutes)) throw new Error(`${j.id}: utcOffsetMinutes required`);
    if (!Array.isArray(j.nightBand) || j.nightBand.length !== 2 || !j.nightBand.every((h) => Number.isInteger(h) && h >= 0 && h <= 23)) throw new Error(`${j.id}: nightBand must be [fromHour, toHour]`);
    if (!j.center || !isValidLatLon(j.center.lat, j.center.lon) || !(j.radiusKm > 0)) throw new Error(`${j.id}: center and radiusKm required`);
    if (!Array.isArray(j.poles) || !Array.isArray(j.wards)) throw new Error(`${j.id}: poles and wards must be arrays`);
    const poleIds = new Set();
    for (const p of j.poles) {
      if (!POLE_CODE_RE.test(p.id || '') || poleIds.has(p.id)) throw new Error(`${j.id}: invalid or duplicate pole id ${p.id}`);
      poleIds.add(p.id);
      if (!isValidLatLon(p.lat, p.lon)) throw new Error(`${j.id}: pole ${p.id} has an invalid location`);
      if (!CRITICAL_CLASSES.includes(p.criticalClass || 'none')) throw new Error(`${j.id}: pole ${p.id} has an unknown criticalClass`);
      if (!j.wards.includes(p.ward)) throw new Error(`${j.id}: pole ${p.id} is in an unknown ward`);
    }
    if (j.zones !== undefined && !Array.isArray(j.zones)) throw new Error(`${j.id}: zones must be an array`);
  }
  return list;
}

/** The part of a jurisdiction that is safe to send to any browser (feeders are internal). */
export function publicJurisdiction(j) {
  return {
    id: j.id, name: j.name, wards: [...j.wards], nightBand: [...j.nightBand], utcOffsetMinutes: j.utcOffsetMinutes,
    center: { ...j.center },
    poles: j.poles.map((p) => ({ id: p.id, lat: p.lat, lon: p.lon, ward: p.ward, criticalClass: p.criticalClass || 'none', label: p.label || '' })),
  };
}

/**
 * Municipal role for this workflow. Only platform admins can hold a staff role;
 * `requested` comes from server-side account metadata (streetlightRole) and
 * defaults to operator. Everyone else is a reporter.
 */
export function resolveStreetlightRole(platformRole, requested) {
  if (platformRole !== 'admin') return 'reporter';
  const r = typeof requested === 'string' ? requested.trim().toLowerCase() : '';
  return STAFF_ROLES.includes(r) ? r : 'operator';
}

/** Permission check against the core service's ROLE_PERMISSIONS. */
export function can(role, action) {
  return (ROLE_PERMISSIONS[role] || []).includes(action);
}

/** A staff scope of '*' covers everything; otherwise it must name the jurisdiction or the outage's ward. */
export function isJurisdictionAuthorized(scope, outage) {
  const s = typeof scope === 'string' ? scope.trim().toLowerCase() : '';
  if (s === '*') return true;
  if (!s || !outage) return false;
  if (s === String(outage.jurisdiction || '').toLowerCase()) return true;
  return Boolean(outage.ward) && s === String(outage.ward).toLowerCase();
}

/** True when the scope can see any part of the jurisdiction (the whole of it or one of its wards). */
export function scopeTouchesJurisdiction(scope, jurisdiction) {
  const s = typeof scope === 'string' ? scope.trim().toLowerCase() : '';
  if (s === '*') return true;
  return s === jurisdiction.id.toLowerCase() || jurisdiction.wards.some((w) => w.toLowerCase() === s);
}

/**
 * Salted hash of an account id. Used as the reporter bucket (one count per person
 * for repeat reports) and as the actor in the audit log, so neither holds the raw
 * account id, a name or contact details.
 */
export function pseudonymousRef(actorId, salt) {
  return `p-${sha256Hex(`streetlight-actor:${salt}:${actorId}`).slice(0, 24)}`;
}

// ---------------------------------------------------------------------------
// Citizen intake
// ---------------------------------------------------------------------------

/**
 * Validates a citizen report. No photo and no free text: a tracking code, the
 * jurisdiction, a location, when the light was seen, an optional pole code and
 * the light state. Personal data anywhere in the payload is rejected, using the
 * core's forbidden-content scan. The output has the core report shape so the
 * core triage, zone and pole functions can run on it.
 */
export function validateCitizenReport(input, { jurisdictions, nowMs = Date.now(), maxFutureMs = 5 * 60000, maxAgeDays = 14 } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, code: 'invalid_report', errors: ['The report must be a JSON object.'] };
  const forbidden = findForbiddenContent(input);
  if (forbidden.length) {
    return { ok: false, code: 'personal_data', errors: [`Personal data is not accepted. Remove it and send again (${forbidden.slice(0, 3).join(', ')}).`] };
  }
  const errors = [];
  for (const k of Object.keys(input)) if (!REPORT_FIELDS.has(k)) errors.push(`Unknown field: ${k}.`);
  if (typeof input.reportId !== 'string' || !TRACKING_CODE_RE.test(input.reportId)) errors.push('The tracking code is missing or malformed.');
  const jurisdiction = (jurisdictions || []).find((j) => j.id === input.jurisdiction);
  if (!jurisdiction) errors.push('Choose a supported area.');
  const loc = input.location;
  const locOk = loc && typeof loc === 'object' && !Array.isArray(loc) && Object.keys(loc).every((k) => k === 'lat' || k === 'lon') && isValidLatLon(loc.lat, loc.lon);
  if (!locOk) errors.push('Location must have a valid latitude and longitude.');
  else if (jurisdiction && haversineM(loc, jurisdiction.center) > jurisdiction.radiusKm * 1000) errors.push('The location is outside the chosen area.');
  const t = parseIsoUtc(input.observedAt);
  if (t === null) errors.push('The time you saw the light must be a UTC date and time.');
  else if (t > nowMs + maxFutureMs) errors.push('The time you saw the light is in the future.');
  else if (nowMs - t > maxAgeDays * 86400000) errors.push(`Reports must be about the last ${maxAgeDays} days.`);
  const poleCode = input.poleCode === undefined || input.poleCode === null || input.poleCode === '' ? null : input.poleCode;
  if (poleCode !== null && !(typeof poleCode === 'string' && POLE_CODE_RE.test(poleCode))) errors.push('The pole number may only contain letters, digits and dashes.');
  if (!CITIZEN_DECLARED_STATES.includes(input.declaredState)) errors.push('Say whether the light is off, flickering or dim.');
  if (errors.length) return { ok: false, code: 'invalid_report', errors };
  return {
    ok: true,
    jurisdiction,
    report: {
      reportId: input.reportId,
      location: coarsenLatLon(loc.lat, loc.lon, 4),
      capturedAt: input.observedAt,
      poleCode,
      declaredState: input.declaredState,
      imageSha256: null,
      reporterBucket: null,
      maskVersion: null,
    },
  };
}

/**
 * Runs the core's deterministic checks on a validated report: triage in manual
 * fallback (there is no model), night band, intentionally dark zones and pole
 * matching. Same order as the core's createStreetlightOutageService().submit.
 */
export function assessCitizenReport(report, jurisdiction, policy = DEFAULT_POLICY) {
  const triage = buildTriage({ report, frame: null, inference: { ok: false, fallbackReason: 'rule_based_intake' }, calibrationSteps: null, policy });
  const night = isNightCapture(report.capturedAt, jurisdiction);
  if (!night) triage.reasons.push('capture_outside_night_band');
  const zone = matchDarkZone(report.location, report.capturedAt, jurisdiction.zones || [], jurisdiction);
  if (zone) {
    triage.reasons.push('inside_intentionally_dark_zone');
    if (triage.effectiveLabel === 'failed') triage.effectiveLabel = 'intentionally_dark';
  }
  const match = matchPole(report, jurisdiction.poles, policy);
  return { triage, night, zone, match, explanation: explainTriage(triage, { darkZone: zone, catalog: workflowCatalog }) };
}

function reportEntry(report) {
  return { reportId: report.reportId, at: report.receivedAt, observedAt: report.capturedAt, bucket: report.reporterBucket, imageSha256: null, declaredState: report.declaredState };
}

/**
 * New outage record. Same fields as the core's createOutageStore records (so the
 * core's tier, escalation, grouping and analytics functions accept it), plus
 * jurisdiction, workStage, timeline (public status messages) and version.
 * Timers use the server receipt time, not the time typed by the citizen.
 */
export function createOutageRecord({ id, jurisdiction, report, assessment, nowIso }) {
  const { triage, zone, match, night } = assessment;
  const pole = match.poleId ? jurisdiction.poles.find((p) => p.id === match.poleId) : null;
  return {
    id,
    jurisdiction: jurisdiction.id,
    poleId: pole ? pole.id : null,
    ward: pole ? pole.ward : null,
    feeder: pole ? pole.feeder || null : null,
    criticalClass: pole ? pole.criticalClass || 'none' : 'none',
    location: report.location,
    label: triage.effectiveLabel || 'unknown',
    status: 'open_unconfirmed',
    workStage: null,
    firstReportedAt: nowIso,
    lastReportAt: nowIso,
    confirmedAt: null,
    resolvedAt: null,
    closedAt: null,
    reports: [reportEntry({ ...report, receivedAt: nowIso })],
    distinctReports: 1,
    modelVersion: null,
    ruleVersion: RULE_VERSION,
    workflowVersion: WORKFLOW_VERSION,
    poleMatch: match.reason,
    poleCandidates: (match.candidates || []).map((c) => ({ poleId: c.poleId, distanceM: c.distanceM })),
    darkZone: zone ? { zoneId: zone.zoneId, reason: zone.reason } : null,
    night,
    triageReasons: triage.reasons.slice(0, 12),
    history: [{ at: nowIso, event: 'created', reportId: report.reportId }],
    timeline: [{ at: nowIso, key: 'status.open_unconfirmed' }],
    version: 1,
  };
}

/** Adds a repeat report. Distinct reporters are counted the same way as in the core store. */
export function mergeReport(outage, report, nowIso) {
  if (outage.reports.some((r) => r.reportId === report.reportId)) return { ok: false, code: 'duplicate_report_id' };
  if (outage.reports.length >= MAX_REPORTS_PER_OUTAGE) return { ok: false, code: 'report_limit_reached' };
  const next = clone(outage);
  next.reports.push(reportEntry({ ...report, receivedAt: nowIso }));
  next.distinctReports = new Set(next.reports.map((r) => r.bucket || `h:${r.imageSha256}`)).size;
  next.lastReportAt = nowIso;
  next.history.push({ at: nowIso, event: 'report_merged', reportId: report.reportId });
  next.version += 1;
  return { ok: true, outage: next };
}

/**
 * Which open outage a new report belongs to. With a matched pole: the open outage
 * on that pole (at most one open outage per pole, so a long outage collects all its
 * reports). Without a pole: the core rule, an unmatched open outage within 20 m
 * whose last report is inside the dedupe window.
 */
export function findMergeTarget(candidates, { report, poleId, nowIso, policy = DEFAULT_POLICY }) {
  const open = (candidates || []).filter((o) => o && OPEN_STATUSES.includes(o.status));
  if (poleId) return open.find((o) => o.poleId === poleId) || null;
  const t = parseIsoUtc(nowIso);
  const windowMs = policy.dedupeWindowHours * 3600000;
  const near = open
    .filter((o) => !o.poleId && Math.abs(t - parseIsoUtc(o.lastReportAt)) <= windowMs)
    .map((o) => ({ o, d: haversineM(report.location, o.location) }))
    .filter((x) => x.d <= NO_POLE_MERGE_M)
    .sort((a, b) => a.d - b.d || (a.o.id < b.o.id ? -1 : 1));
  return near.length ? near[0].o : null;
}

/** Decides create or merge for a report. Pure; the store runs it inside its transaction. */
export function planIngest(candidates, { id, jurisdiction, report, assessment, nowIso, actorRef, policy = DEFAULT_POLICY }) {
  const poleId = assessment.match.poleId || null;
  const target = findMergeTarget(candidates, { report, poleId, nowIso, policy });
  if (target) {
    const merged = mergeReport(target, report, nowIso);
    if (!merged.ok) return merged;
    return {
      ok: true, merged: true, outage: merged.outage,
      audit: { type: 'outage.report_merged', actorId: actorRef, actorRole: 'reporter', data: { reportId: report.reportId, distinctReports: merged.outage.distinctReports } },
    };
  }
  const outage = createOutageRecord({ id, jurisdiction, report, assessment, nowIso });
  return {
    ok: true, merged: false, outage,
    audit: { type: 'outage.created', actorId: actorRef, actorRole: 'reporter', data: { reportId: report.reportId, poleId: outage.poleId, poleMatch: outage.poleMatch, label: outage.label, ruleVersion: RULE_VERSION } },
  };
}

// ---------------------------------------------------------------------------
// Municipal review: verify, update, resolve
// ---------------------------------------------------------------------------

function cleanNote(note) {
  if (note === undefined || note === null) return { ok: true, value: '' };
  return sanitizeNote(note);
}

/**
 * Reviewer verification. confirmed: the light is out (label "failed"). corrected:
 * the reviewer picks the label; "failed" confirms, any other label closes the report.
 * dismissed: closes it (for example a duplicate). Same outcome rule as the core's
 * applyReview. A reason note is required unless a plain confirmation, and also for a
 * confirmation inside an intentionally dark zone.
 */
export function verifyOutage(outage, input, { role, actorRef, nowIso }) {
  if (!can(role, 'decide')) return { ok: false, code: 'forbidden' };
  if (outage.status !== 'open_unconfirmed') return { ok: false, code: 'bad_state' };
  const { decision, finalLabel } = input || {};
  if (!VERIFY_DECISIONS.includes(decision)) return { ok: false, code: 'invalid_decision' };
  if (decision === 'corrected' && !SCENE_LABELS.includes(finalLabel)) return { ok: false, code: 'final_label_required' };
  const n = cleanNote(input && input.note);
  if (!n.ok) return { ok: false, code: 'invalid_note', detail: n.error };
  if ((decision !== 'confirmed' || outage.darkZone) && !n.value) return { ok: false, code: 'note_required' };
  const label = decision === 'confirmed' ? 'failed' : decision === 'corrected' ? finalLabel : outage.label;
  const next = clone(outage);
  if (decision !== 'dismissed' && DEFECT_LABELS.includes(label)) {
    Object.assign(next, { status: 'confirmed', label, confirmedAt: nowIso, workStage: 'awaiting_crew' });
  } else {
    Object.assign(next, { status: 'dismissed', closedAt: nowIso, workStage: null });
    if (decision !== 'dismissed') next.label = label;
  }
  next.history.push({ at: nowIso, event: `review_${next.status}`, decision, label: next.label, by: actorRef, note: n.value });
  next.timeline.push({ at: nowIso, key: `status.${next.status}` });
  next.version += 1;
  return { ok: true, outage: next, audit: { type: 'outage.verified', actorId: actorRef, actorRole: role, data: { decision, status: next.status, label: next.label } } };
}

/**
 * Reviewer update on an open outage: move the repair stage (verified outages only)
 * and/or correct the pole (operator override, as in the core's overridePole).
 */
export function updateOutage(outage, input, { role, actorRef, nowIso, poles }) {
  if (!can(role, 'decide')) return { ok: false, code: 'forbidden' };
  if (!OPEN_STATUSES.includes(outage.status)) return { ok: false, code: 'bad_state' };
  const { workStage, poleId } = input || {};
  if (workStage === undefined && poleId === undefined) return { ok: false, code: 'nothing_to_update' };
  if (workStage !== undefined) {
    if (!WORK_STAGES.includes(workStage)) return { ok: false, code: 'invalid_work_stage' };
    if (outage.status !== 'confirmed') return { ok: false, code: 'bad_state' };
  }
  let pole = null;
  if (poleId !== undefined) {
    pole = (poles || []).find((p) => p.id === poleId) || null;
    if (!pole) return { ok: false, code: 'unknown_pole' };
  }
  const n = cleanNote(input.note);
  if (!n.ok) return { ok: false, code: 'invalid_note', detail: n.error };
  const next = clone(outage);
  const changes = {};
  if (workStage !== undefined && workStage !== outage.workStage) {
    next.workStage = workStage;
    next.timeline.push({ at: nowIso, key: `stage.${workStage}` });
    changes.workStage = workStage;
  }
  if (pole && pole.id !== outage.poleId) {
    Object.assign(next, { poleId: pole.id, ward: pole.ward, feeder: pole.feeder || null, criticalClass: pole.criticalClass || 'none', poleMatch: 'operator_override' });
    next.history.push({ at: nowIso, event: 'pole_override', by: actorRef, from: outage.poleId, to: pole.id });
    changes.poleFrom = outage.poleId;
    changes.poleTo = pole.id;
  }
  if (!Object.keys(changes).length) return { ok: false, code: 'no_change' };
  next.history.push({ at: nowIso, event: 'updated', by: actorRef, note: n.value, ...changes });
  next.version += 1;
  return { ok: true, outage: next, audit: { type: 'outage.updated', actorId: actorRef, actorRole: role, data: changes } };
}

/** Closes a verified outage after repair. Only roles with resolve_outage (operator, supervisor). */
export function resolveOutage(outage, input, { role, actorRef, nowIso }) {
  if (!can(role, 'resolve_outage')) return { ok: false, code: 'forbidden' };
  if (outage.status !== 'confirmed') return { ok: false, code: 'bad_state' };
  const n = cleanNote(input && input.note);
  if (!n.ok) return { ok: false, code: 'invalid_note', detail: n.error };
  const next = clone(outage);
  Object.assign(next, { status: 'resolved', resolvedAt: nowIso, closedAt: nowIso, workStage: null });
  next.history.push({ at: nowIso, event: 'resolved', by: actorRef, note: n.value });
  next.timeline.push({ at: nowIso, key: 'status.resolved' });
  next.version += 1;
  const hours = Math.round(((parseIsoUtc(nowIso) - parseIsoUtc(outage.confirmedAt)) / 3600000) * 100) / 100;
  return { ok: true, outage: next, audit: { type: 'outage.resolved', actorId: actorRef, actorRole: role, data: { hoursSinceConfirmation: hours } } };
}

// ---------------------------------------------------------------------------
// Prioritisation and escalation (outage age + critical-location category)
// ---------------------------------------------------------------------------

const hoursSince = (iso, nowMs) => Math.max(0, (nowMs - parseIsoUtc(iso)) / 3600000);

/**
 * Rule-based priority for one outage, built on the core's computeOutageTier and
 * evaluateEscalation:
 *  - verified outages: age counts from verification; critical locations use the
 *    core's shorter thresholds (criticalAgeFactor) and 3+ distinct reporters bump
 *    the tier; urgent escalates to a supervisor, priority notifies the ward engineer.
 *  - unverified reports: the review lead is notified when verification is overdue.
 *    The overdue time is also shortened by criticalAgeFactor at critical locations
 *    (24 h becomes 12 h with the default policy). This is the one rule added here.
 * score = escalation level * 1000 + 100 for a critical location + age in hours (max 99).
 */
export function assessPriority(outage, nowMs, policy = DEFAULT_POLICY) {
  const critical = Boolean(outage.criticalClass) && outage.criticalClass !== 'none';
  if (CLOSED_STATUSES.includes(outage.status)) {
    return { score: 0, band: 'closed', tier: 'closed', ageHours: null, critical, escalation: { action: 'none', reason: 'closed' }, notification: null, reasons: [] };
  }
  const unconfirmed = outage.status === 'open_unconfirmed';
  const escalationPolicy = critical && unconfirmed
    ? { ...policy, verificationSlaHours: policy.verificationSlaHours * policy.criticalAgeFactor }
    : policy;
  const escalation = evaluateEscalation(outage, nowMs, escalationPolicy);
  const tierInfo = unconfirmed
    ? { tier: 'unconfirmed', ageHours: Math.round(hoursSince(outage.firstReportedAt, nowMs) * 100) / 100 }
    : computeOutageTier(outage, nowMs, policy);
  const level = escalation.action === 'escalate_supervisor' ? 2 : escalation.action === 'none' ? 0 : 1;
  const ageHours = tierInfo.ageHours ?? 0;
  const reasons = [];
  if (critical) reasons.push(`critical_location:${outage.criticalClass}`);
  if (escalation.action !== 'none') reasons.push(escalation.reason);
  if (outage.distinctReports >= policy.repeatBumpAt) reasons.push('repeat_reports');
  if (outage.darkZone) reasons.push('inside_intentionally_dark_zone');
  return {
    score: level * 1000 + (critical ? 100 : 0) + Math.min(99, Math.floor(ageHours)),
    band: level === 2 ? 'urgent' : level === 1 ? 'high' : critical ? 'elevated' : 'normal',
    tier: tierInfo.tier,
    ageHours,
    critical,
    escalation,
    notification: buildNotification(escalation, outage.id, { catalog: workflowCatalog }),
    reasons,
    verificationSlaHours: unconfirmed ? escalationPolicy.verificationSlaHours : null,
  };
}

/** Highest priority first, then the oldest report, then id (stable). */
export function sortByPriority(items) {
  return [...items].sort((a, b) => b.priority.score - a.priority.score
    || (a.firstReportedAt < b.firstReportedAt ? -1 : a.firstReportedAt > b.firstReportedAt ? 1 : 0)
    || (a.id < b.id ? -1 : 1));
}

/** Possible feeder faults among verified outages, from the core's groupOutages. */
export function feederClusters(outages, poles, policy = DEFAULT_POLICY) {
  return groupOutages(outages.filter((o) => o.status === 'confirmed' && o.poleId), poles, policy)
    .filter((g) => g.size > 1);
}

// ---------------------------------------------------------------------------
// Views: what each audience may see
// ---------------------------------------------------------------------------

function timelineWithText(outage, locale) {
  return outage.timeline.map((e) => ({ at: e.at, key: e.key, message: workflowCatalog.t(locale, e.key) }));
}

/** Public view: no reporter data, no notes, no staff references, location rounded to about 110 m. */
export function publicOutageView(outage, nowMs, policy = DEFAULT_POLICY) {
  const p = assessPriority(outage, nowMs, policy);
  return {
    id: outage.id,
    jurisdiction: outage.jurisdiction,
    ward: outage.ward,
    poleId: outage.poleId,
    criticalClass: outage.criticalClass,
    location: coarsenLatLon(outage.location.lat, outage.location.lon, 3),
    status: outage.status,
    workStage: outage.workStage,
    label: outage.status === 'open_unconfirmed' ? null : outage.label,
    firstReportedAt: outage.firstReportedAt,
    confirmedAt: outage.confirmedAt,
    resolvedAt: outage.resolvedAt,
    closedAt: outage.closedAt,
    distinctReports: outage.distinctReports,
    priority: { band: p.band, tier: p.tier, score: p.score, critical: p.critical },
  };
}

/** What a citizen sees for a tracking code: the public view, the status timeline and their own report. */
export function trackingView(outage, reportId, nowMs, { policy = DEFAULT_POLICY, locale = 'en' } = {}) {
  const own = outage.reports.find((r) => r.reportId === reportId) || null;
  const merged = Boolean(own) && outage.reports[0].reportId !== reportId;
  const timeline = timelineWithText(outage, locale);
  return {
    ...publicOutageView(outage, nowMs, policy),
    timeline,
    latestMessage: timeline.length ? timeline[timeline.length - 1].message : '',
    yourReport: own ? { reportId, observedAt: own.observedAt, receivedAt: own.at, declaredState: own.declaredState, merged, mergedMessage: merged ? workflowCatalog.t(locale, 'report.merged') : '' } : null,
  };
}

/** Staff view: adds review details. Reporter buckets and report ids are left out. */
export function staffOutageView(outage, nowMs, { policy = DEFAULT_POLICY, locale = 'en' } = {}) {
  const priority = assessPriority(outage, nowMs, policy);
  return {
    ...publicOutageView(outage, nowMs, policy),
    location: outage.location,
    label: outage.label,
    feeder: outage.feeder,
    poleMatch: outage.poleMatch,
    poleCandidates: outage.poleCandidates || [],
    darkZone: outage.darkZone,
    night: outage.night,
    triageReasons: outage.triageReasons || [],
    lastReportAt: outage.lastReportAt,
    reports: outage.reports.map((r) => ({ at: r.at, observedAt: r.observedAt, declaredState: r.declaredState })),
    history: outage.history.map((h) => {
      const entry = { ...h };
      delete entry.reportId; // tracking codes stay with the citizen
      return entry;
    }),
    timeline: timelineWithText(outage, locale),
    version: outage.version,
    ruleVersion: outage.ruleVersion,
    workflowVersion: outage.workflowVersion,
    priority,
  };
}

// ---------------------------------------------------------------------------
// Audit entries in the core's hash-chain format
// ---------------------------------------------------------------------------

/**
 * Builds the next audit entry after `prev` ({ seq, hash } or null) in exactly the
 * format of the core's createAuditLog, so verifyAuditChain from the core checks a
 * stored chain. The same input checks apply: opaque actor id, no personal data.
 */
export function buildAuditEntry(prev, { type, actorId = 'system', actorRole = 'system', subjectId = null, data = {} }, at) {
  if (typeof type !== 'string' || !/^[a-z0-9_.]{1,64}$/.test(type)) throw new Error('invalid audit type');
  if (!isOpaqueId(actorId)) throw new Error('actorId must be an opaque id');
  const bad = findForbiddenContent(data);
  if (bad.length) throw new Error(`audit data rejected: ${bad[0]}`);
  const entry = {
    seq: (prev && prev.seq ? prev.seq : 0) + 1,
    at,
    type,
    actorId,
    actorRole,
    subjectId,
    data: clone(data),
    prevHash: prev && prev.hash ? prev.hash : 'GENESIS',
  };
  entry.hash = sha256Hex(stableStringify({ ...entry, hash: undefined }));
  return entry;
}

/** Verifies a full chain (from seq 1) with the core's verifyAuditChain, or a recent segment of it. */
export function verifyAuditEntries(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return { ok: true, length: 0, complete: true };
  if (entries[0].seq === 1) return { ...verifyAuditChain(entries), complete: true };
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    const expected = sha256Hex(stableStringify({ ...e, hash: undefined }));
    const linked = i === 0 || (e.seq === entries[i - 1].seq + 1 && e.prevHash === entries[i - 1].hash);
    if (e.hash !== expected || !linked) return { ok: false, brokenAt: e.seq, complete: false };
  }
  return { ok: true, length: entries.length, complete: false };
}
