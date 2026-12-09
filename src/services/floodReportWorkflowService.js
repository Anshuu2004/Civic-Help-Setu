/**
 * Flood-depth reporting and advisory workflow (#2748).
 *
 * This module connects citizen reports, official readings and the existing estimation
 * service (floodDepthEstimationService.js, #2728). It does not estimate anything on its
 * own: depth comes from `estimateDepthFromManualReading`, fusion from `fuseEvidence`,
 * levels from `gradeAdvisory`, decisions from `createReviewQueue`, publication from
 * `publishAdvisory`, alert text from `renderAlert` and audit sanitising from
 * `createAuditLog`. It is pure (no storage, no network); the API handler and the stores
 * call it.
 *
 * Workflow rules added here (all deterministic):
 *   - A depth that rests on a resident's marker reading is never auto-published: the
 *     advisory gets the review flag `citizen_reading_unverified` and goes to a human.
 *   - A report without a marker is an observation only (`uncalibratedReports`), so the
 *     service caps it at `watch` and never derives a depth from it.
 *   - Officers can approve, reject or correct. A correction re-runs `gradeAdvisory` on the
 *     corrected range with the original evidence, so every safety rule still applies, and
 *     it can never raise the level above what the evidence allowed.
 *   - Decisions are only possible while the advisory is pending and not expired.
 *   - No evacuation instruction is produced anywhere.
 */

import {
  LEVELS,
  FloodEstimationError,
  createAuditLog,
  createReviewQueue,
  estimateDepthFromManualReading,
  explainAdvisory,
  fuseEvidence,
  gradeAdvisory,
  publishAdvisory,
  renderAlert,
  stableHash,
  validateCalibration,
} from './floodDepthEstimationService.js';
import {
  DEMO_FLOOD_AREAS,
  DEMO_REFERENCE_SITES,
  READING_TOLERANCE_OPTIONS_CM,
  VISUAL_DEPTH_BANDS,
} from '../data/floodDepthReportingSeed.js';
import { ensureFloodAlertLocales, pickLabel, resolveFloodLocale } from './floodReportingI18n.js';

export const FLOOD_WORKFLOW_SCHEMA_VERSION = 1;
export const REPORT_WINDOW_MINUTES = 360;
export const MAX_REPORTS_PER_ASSESSMENT = 50;
export const MAX_REPORT_AGE_HOURS = 48;
export const DEFAULT_READING_TOLERANCE_CM = 5;
export const OFFICER_ROLES = Object.freeze(['duty_officer', 'emergency_officer']);
export const OPEN_STATUSES = Object.freeze(['pending_review', 'pending_approval']);
export const ASSESSMENT_STATUSES = Object.freeze(['no_advisory', 'pending_review', 'pending_approval', 'published', 'rejected', 'superseded']);

const MS_MIN = 60000;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;

export class FloodWorkflowError extends Error {
  constructor(code, status = 400, details = undefined) {
    super(code);
    this.name = 'FloodWorkflowError';
    this.code = code;
    this.status = status;
    if (details) this.details = details;
  }
}

function toMs(value) {
  const ms = typeof value === 'number' ? value : value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(ms)) throw new FloodWorkflowError('invalid_time', 400);
  return ms;
}

const iso = (ms) => new Date(ms).toISOString();
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

/* ------------------------------------------------------------------ registry */

/** Areas and registered reference sites. Defaults are the synthetic demo data. */
export function createFloodRegistry({ areas = DEMO_FLOOD_AREAS, sites = DEMO_REFERENCE_SITES } = {}) {
  const areaMap = new Map(areas.map((a) => [a.areaId, a]));
  const siteMap = new Map(sites.map((s) => [s.siteId, s]));
  return {
    areas,
    sites,
    getArea: (id) => (typeof id === 'string' && areaMap.get(id)) || null,
    getSite: (id) => (typeof id === 'string' && siteMap.get(id)) || null,
    sitesForArea: (areaId) => sites.filter((s) => s.areaId === areaId),
  };
}

/** Public description of areas and sites for the report form (no calibration internals beyond heights). */
export function describeRegistry(registry, { now, locale = 'en' }) {
  const nowMs = toMs(now);
  return {
    areas: registry.areas.map((a) => ({ areaId: a.areaId, label: pickLabel(a.label, locale) })),
    sites: registry.sites.map((s) => ({
      siteId: s.siteId,
      areaId: s.areaId,
      label: pickLabel(s.label, locale),
      calibrationStatus: validateCalibration(s.calibration, nowMs).status,
      referenceObjects: s.calibration.referenceObjects.map((r) => ({ id: r.id, heightCm: r.heightCm })),
    })),
    visualBands: [...VISUAL_DEPTH_BANDS],
    toleranceOptionsCm: [...READING_TOLERANCE_OPTIONS_CM],
  };
}

/* ------------------------------------------------------------ personal data */

const PERSONAL_KEY_RE = /(name|e-?mail|phone|mobile|contact|address|aadhaa?r|voter|passport|birth|photo|image|selfie|face|plate|latitude|longitude|gps|coords|ip_?addr)/i;
const PERSONAL_KEY_EXACT = new Set(['pan', 'lat', 'lng', 'lon', 'dob', 'ip']);
const PERSONAL_VALUE_RES = Object.freeze([
  ['email', /[^\s@]+@[^\s@]+\.[^\s@]+/],
  ['phone', /(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/],
  ['aadhaar', /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/],
  ['pan', /\b[A-Z]{5}\d{4}[A-Z]\b/i],
  ['house_number', /\b(?:flat|house|door|plot|h\.?\s?no)\b\.?\s*(?:no\.?|number|#)?\s*[a-z0-9/-]*\d/i],
]);

/**
 * Find personal data in a request body: keys that name personal fields (anywhere in the
 * object) and personal-looking values in the free-text fields listed in `textFields`.
 * Returns [{ field, code }]. The values themselves are never returned or logged.
 */
export function findPersonalData(input, textFields = []) {
  const found = [];
  const walk = (value, path, depth) => {
    if (depth > 4 || !value || typeof value !== 'object') return;
    for (const [key, v] of Object.entries(value)) {
      const field = path ? `${path}.${key}` : key;
      if (PERSONAL_KEY_RE.test(key) || PERSONAL_KEY_EXACT.has(key.toLowerCase())) found.push({ field, code: 'personal_data' });
      else walk(v, field, depth + 1);
    }
  };
  walk(input, '', 0);
  for (const field of textFields) {
    const v = input && input[field];
    if (typeof v === 'string' && PERSONAL_VALUE_RES.some(([, re]) => re.test(v))) found.push({ field, code: 'personal_data' });
  }
  return found;
}

function cleanText(value, max) {
  if (value === undefined || value === null || value === '') return { ok: true, text: null };
  if (typeof value !== 'string') return { ok: false, code: 'invalid_text' };
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.length > max) return { ok: false, code: 'too_long' };
  return { ok: true, text: text || null };
}

/* ------------------------------------------------------------------ reports */

const REPORT_FIELDS = new Set(['areaId', 'siteId', 'landmark', 'observedAt', 'measurement']);

/**
 * Validate a citizen flood report. Returns { ok, errors: [{ field, code }], report }.
 * Accepted: area, optional reference site, optional landmark (80 chars), observation
 * time (not in the future, at most 48 hours old) and either a marker reading
 * { type: 'reference', referenceObjectId, visibleAboveWaterCm, readingToleranceCm } or a
 * visual band { type: 'visual', band }. No images, names, contacts or coordinates.
 */
export function validateFloodReportInput(input, { now, registry }) {
  const nowMs = toMs(now);
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: [{ field: 'body', code: 'invalid_body' }] };
  }
  const personal = findPersonalData(input, ['landmark']);
  if (personal.length) return { ok: false, errors: personal, personalData: true };

  const errors = [];
  for (const key of Object.keys(input)) if (!REPORT_FIELDS.has(key)) errors.push({ field: key, code: 'unexpected_field' });

  const area = registry.getArea(input.areaId);
  if (!area) errors.push({ field: 'areaId', code: 'unknown_area' });

  let site = null;
  if (input.siteId !== undefined && input.siteId !== null && input.siteId !== '') {
    site = registry.getSite(input.siteId);
    if (!site || (area && site.areaId !== area.areaId)) {
      errors.push({ field: 'siteId', code: 'unknown_site' });
      site = null;
    }
  }

  const observedMs = typeof input.observedAt === 'string' ? Date.parse(input.observedAt) : NaN;
  if (!Number.isFinite(observedMs)) errors.push({ field: 'observedAt', code: 'invalid_time' });
  else if (observedMs > nowMs + 5 * MS_MIN) errors.push({ field: 'observedAt', code: 'in_future' });
  else if (nowMs - observedMs > MAX_REPORT_AGE_HOURS * 60 * MS_MIN) errors.push({ field: 'observedAt', code: 'too_old' });

  const landmark = cleanText(input.landmark, 80);
  if (!landmark.ok) errors.push({ field: 'landmark', code: landmark.code });

  const m = input.measurement;
  let measurement = null;
  if (!m || typeof m !== 'object' || Array.isArray(m)) {
    errors.push({ field: 'measurement', code: 'invalid_measurement' });
  } else if (m.type === 'reference') {
    const extra = Object.keys(m).filter((k) => !['type', 'referenceObjectId', 'visibleAboveWaterCm', 'readingToleranceCm'].includes(k));
    for (const k of extra) errors.push({ field: `measurement.${k}`, code: 'unexpected_field' });
    if (!site) {
      if (!errors.some((e) => e.field === 'siteId')) errors.push({ field: 'siteId', code: 'unknown_site' });
    } else {
      const ref = site.calibration.referenceObjects.find((r) => r.id === m.referenceObjectId);
      if (!ref) errors.push({ field: 'measurement.referenceObjectId', code: 'unknown_reference_object' });
      if (!isNum(m.visibleAboveWaterCm) || m.visibleAboveWaterCm < 0 || (ref && m.visibleAboveWaterCm > ref.heightCm)) {
        errors.push({ field: 'measurement.visibleAboveWaterCm', code: 'out_of_range' });
      }
      const tol = m.readingToleranceCm === undefined ? DEFAULT_READING_TOLERANCE_CM : m.readingToleranceCm;
      if (!READING_TOLERANCE_OPTIONS_CM.includes(tol)) errors.push({ field: 'measurement.readingToleranceCm', code: 'invalid_tolerance' });
      measurement = { type: 'reference', referenceObjectId: m.referenceObjectId, visibleAboveWaterCm: m.visibleAboveWaterCm, readingToleranceCm: tol };
    }
  } else if (m.type === 'visual') {
    const extra = Object.keys(m).filter((k) => !['type', 'band'].includes(k));
    for (const k of extra) errors.push({ field: `measurement.${k}`, code: 'unexpected_field' });
    if (!VISUAL_DEPTH_BANDS.includes(m.band)) errors.push({ field: 'measurement.band', code: 'invalid_band' });
    measurement = { type: 'visual', band: m.band };
  } else {
    errors.push({ field: 'measurement', code: 'invalid_measurement' });
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    report: {
      areaId: area.areaId,
      jurisdiction: area.jurisdiction,
      siteId: site ? site.siteId : null,
      landmark: landmark.text,
      observedAt: iso(observedMs),
      measurement,
    },
  };
}

/** Complete a validated report with server-side fields. */
export function createReportRecord(validReport, { id, now }) {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw new FloodWorkflowError('invalid_id', 500);
  return {
    ...validReport,
    id,
    schemaVersion: FLOOD_WORKFLOW_SCHEMA_VERSION,
    receivedAt: iso(toMs(now)),
    assessmentId: null,
  };
}

/* --------------------------------------------------------------- assessment */

/** Apply the workflow rule for resident readings to a graded advisory (mutates and returns it). */
export function applyCitizenReadingRule(advisory) {
  if (advisory.sources.some((s) => s.kind === 'reference_reading')) {
    if (!advisory.reviewFlags.includes('citizen_reading_unverified')) advisory.reviewFlags.push('citizen_reading_unverified');
    if (advisory.publishState === 'auto_publishable') {
      advisory.publishState = 'pending_review';
      advisory.requiredApproverRole = 'duty_officer';
    }
  }
  return advisory;
}

/**
 * Build an assessment for one area from recent reports and evidence (output of an
 * evidence provider). Reports observed in the last 6 hours (at most 50, newest first)
 * are considered; the estimation service still applies its own age limits and lists
 * everything it drops.
 */
export function buildAssessment({ id, area, reports, evidence, registry, now, trigger = 'report' }) {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw new FloodWorkflowError('invalid_id', 500);
  const nowMs = toMs(now);
  const windowStart = nowMs - REPORT_WINDOW_MINUTES * MS_MIN;
  const considered = (reports || [])
    .filter((r) => r.areaId === area.areaId)
    .filter((r) => {
      const t = Date.parse(r.observedAt);
      return t >= windowStart && t <= nowMs + 5 * MS_MIN;
    })
    .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt) || (a.id < b.id ? -1 : 1))
    .slice(0, MAX_REPORTS_PER_ASSESSMENT);

  const manualEstimates = [];
  const uncalibratedReports = [];
  for (const r of considered) {
    if (r.measurement && r.measurement.type === 'reference') {
      const site = registry.getSite(r.siteId);
      const est = estimateDepthFromManualReading(
        {
          readingId: r.id,
          siteId: r.siteId,
          referenceObjectId: r.measurement.referenceObjectId,
          visibleAboveWaterCm: r.measurement.visibleAboveWaterCm,
          readingToleranceCm: r.measurement.readingToleranceCm,
          observedAt: r.observedAt,
        },
        site ? site.calibration : null,
        nowMs,
      );
      manualEstimates.push(est);
      // A reading that cannot give a depth (for example an expired calibration) is still
      // a sign that water is present, so it is kept as an observation without depth.
      if (!est.ok && !est.stale && !est.reasons.includes('invalid_capture_time')) {
        uncalibratedReports.push({ reportId: r.id, observedAt: r.observedAt });
      }
    } else {
      uncalibratedReports.push({ reportId: r.id, observedAt: r.observedAt });
    }
  }

  const ev = evidence || {};
  const fused = fuseEvidence(
    {
      manualEstimates,
      sensors: ev.sensors || [],
      rain: ev.rain || undefined,
      elevation: ev.elevation || undefined,
      uncalibratedReports,
    },
    nowMs,
  );
  const advisory = applyCitizenReadingRule(gradeAdvisory(fused, nowMs));

  let status;
  let published = null;
  if (advisory.publishState === 'no_advisory') status = 'no_advisory';
  else if (advisory.publishState === 'auto_publishable') {
    published = publishAdvisory(advisory, null, nowMs);
    status = 'published';
  } else status = advisory.publishState;

  const at = iso(nowMs);
  return {
    id,
    schemaVersion: FLOOD_WORKFLOW_SCHEMA_VERSION,
    areaId: area.areaId,
    jurisdiction: area.jurisdiction,
    trigger,
    createdAt: at,
    updatedAt: at,
    version: 1,
    status,
    reportIds: considered.map((r) => r.id),
    siteIds: [...new Set(considered.map((r) => r.siteId).filter(Boolean))],
    advisory,
    published,
    fusedSummary: { rain: fused.rain, lowLying: fused.lowLying, photoReports: fused.photoReports },
    evidenceProvenance: (ev.provenance || []).slice(0, 20),
    decision: null,
    correction: null,
    originalAdvisory: null,
    supersededBy: null,
    history: [{ at, status, by: 'system', role: 'system' }],
  };
}

/** Status as seen now: an open or published advisory past `validUntil` is `expired`. */
export function effectiveStatus(record, now) {
  const nowMs = toMs(now);
  if ((record.status === 'published' || OPEN_STATUSES.includes(record.status)) && nowMs > Date.parse(record.advisory.validUntil)) {
    return 'expired';
  }
  return record.status;
}

/* ---------------------------------------------------------------- decisions */

const SERVICE_ERROR_STATUS = {
  human_required: 403,
  forbidden: 403,
  note_required: 400,
  invalid_decision: 400,
  invalid_id: 400,
  expired: 409,
  approval_required: 409,
  not_reviewable: 409,
  duplicate: 409,
};

function rethrow(err) {
  if (err instanceof FloodEstimationError) throw new FloodWorkflowError(err.code, SERVICE_ERROR_STATUS[err.code] || 400);
  throw err;
}

function assertOpen(record, nowMs) {
  if (!OPEN_STATUSES.includes(record.status)) throw new FloodWorkflowError('not_pending', 409);
  if (effectiveStatus(record, nowMs) === 'expired') throw new FloodWorkflowError('expired', 409);
}

function checkNote(note) {
  if (typeof note !== 'string') throw new FloodWorkflowError('note_required', 400);
  if (note.length > 500) throw new FloodWorkflowError('too_long', 400);
  if (findPersonalData({ note }, ['note']).length) throw new FloodWorkflowError('personal_data', 400);
}

/**
 * Approve or reject a pending assessment. The role and human checks, the reason rule
 * and the publication gate are the estimation service's own (`createReviewQueue`,
 * `publishAdvisory`). `actor` is { type: 'human', id, role }. Only the note's length is kept.
 * Returns { record, auditEvents } where auditEvents are the service's sanitised events.
 */
export function decideAssessment(record, actor, { decision, note } = {}, now) {
  const nowMs = toMs(now);
  assertOpen(record, nowMs);
  if (!['approve', 'reject'].includes(decision)) throw new FloodWorkflowError('invalid_decision', 400);
  checkNote(note);
  const audit = createAuditLog();
  let item;
  let published = null;
  try {
    const queue = createReviewQueue({ audit, now: nowMs });
    queue.enqueue(record.advisory, record.id);
    item = queue.decide(record.id, actor, decision, note);
    if (decision === 'approve') published = publishAdvisory(record.advisory, item, nowMs);
  } catch (err) {
    rethrow(err);
  }
  const at = iso(nowMs);
  const status = decision === 'approve' ? 'published' : 'rejected';
  return {
    record: {
      ...record,
      status,
      published,
      decision: { decision, by: actor.id, role: actor.role, at, noteLength: note.length },
      updatedAt: at,
      version: record.version + 1,
      history: [...record.history, { at, status, by: actor.id, role: actor.role }],
    },
    auditEvents: audit.all(),
  };
}

/**
 * Correct the depth range of a pending assessment and publish it. The level is graded
 * again by `gradeAdvisory` from the corrected range plus the ORIGINAL evidence, so the
 * emergency and calibration rules still hold. The corrected level may not exceed the
 * original level or its `possibleLevel`, may not be `none` (use reject), keeps the
 * original `validUntil`, and needs an emergency officer if either version needs one.
 */
export function correctAssessment(record, actor, { lowCm, highCm, note } = {}, now) {
  const nowMs = toMs(now);
  assertOpen(record, nowMs);
  if (!isNum(lowCm) || lowCm < 0 || lowCm > 1000) throw new FloodWorkflowError('invalid_range', 400);
  if (highCm !== null && (!isNum(highCm) || highCm < lowCm || highCm > 1000)) throw new FloodWorkflowError('invalid_range', 400);
  checkNote(note);
  const original = record.advisory;
  const summary = record.fusedSummary || {};
  const regraded = gradeAdvisory(
    {
      depth: { lowCm, highCm, conflict: false, lowerBoundOnly: highCm === null },
      rain: summary.rain || null,
      lowLying: Boolean(summary.lowLying),
      photoReports: summary.photoReports || 0,
      used: original.sources,
      dropped: original.excludedSources,
    },
    nowMs,
  );
  if (regraded.level === 'none') throw new FloodWorkflowError('correction_to_none_use_reject', 400);
  const ceiling = Math.max(LEVELS.indexOf(original.level), LEVELS.indexOf(original.possibleLevel || 'none'));
  if (LEVELS.indexOf(regraded.level) > ceiling) throw new FloodWorkflowError('correction_exceeds_evidence', 422);
  const needsEmergency = original.requiredApproverRole === 'emergency_officer' || regraded.publishState === 'pending_approval';
  const corrected = {
    ...regraded,
    validUntil: original.validUntil,
    reasons: [...regraded.reasons, 'corrected_by_officer'],
    reviewFlags: [...new Set([...original.reviewFlags, ...regraded.reviewFlags])],
    publishState: needsEmergency ? 'pending_approval' : 'pending_review',
    requiredApproverRole: needsEmergency ? 'emergency_officer' : 'duty_officer',
  };
  const audit = createAuditLog();
  let published;
  try {
    const queue = createReviewQueue({ audit, now: nowMs });
    queue.enqueue(corrected, record.id);
    const item = queue.decide(record.id, actor, 'approve', note);
    published = publishAdvisory(corrected, item, nowMs);
  } catch (err) {
    rethrow(err);
  }
  const at = iso(nowMs);
  return {
    record: {
      ...record,
      status: 'published',
      advisory: corrected,
      originalAdvisory: original,
      published,
      correction: {
        from: { level: original.level, depthRangeCm: original.depthRangeCm },
        to: { level: corrected.level, depthRangeCm: corrected.depthRangeCm },
        by: actor.id,
        role: actor.role,
        at,
        noteLength: note.length,
      },
      decision: { decision: 'correct', by: actor.id, role: actor.role, at, noteLength: note.length },
      updatedAt: at,
      version: record.version + 1,
      history: [...record.history, { at, status: 'published', by: actor.id, role: actor.role, corrected: true }],
    },
    auditEvents: audit.all(),
  };
}

/* -------------------------------------------------------------- superseding */

/**
 * Which existing records of the same area `changed` replaces: a new assessment
 * replaces older open ones; a newly published advisory replaces older published ones.
 * A new `no_advisory` result never withdraws a published advisory (that is an
 * officer's call); the old one simply expires.
 */
export function supersedeTargets(existing, changed) {
  const changedAt = Date.parse(changed.createdAt);
  return existing.filter((r) => {
    if (r.id === changed.id || r.areaId !== changed.areaId || Date.parse(r.createdAt) > changedAt) return false;
    if (changed.version === 1 && OPEN_STATUSES.includes(r.status)) return true;
    return r.status === 'published' && changed.status === 'published';
  });
}

export function markSuperseded(record, byId, at) {
  return {
    ...record,
    status: 'superseded',
    supersededBy: byId,
    updatedAt: at,
    version: record.version + 1,
    history: [...record.history, { at, status: 'superseded', by: 'system', role: 'system' }],
  };
}

/* -------------------------------------------------------------------- audit */

/**
 * Prepare an audit entry with the estimation service's sanitiser (drops keys that look
 * personal, keeps primitives, truncates strings) and event-type rule.
 */
export function prepareAuditEntry(type, actorRef, subjectId, detail, at) {
  const e = createAuditLog().append(type, actorRef, subjectId, detail, at);
  return { at: e.at, type: e.type, actorRef: e.actorId, subjectId: e.subjectId, detail: e.detail };
}

/** Append-only hash chain over persisted audit entries (same hash as the service). */
export function chainAuditEntry(prev, entry) {
  const body = {
    seq: prev ? prev.seq + 1 : 1,
    at: entry.at,
    type: entry.type,
    actorRef: entry.actorRef,
    role: entry.role || null,
    jurisdiction: entry.jurisdiction || null,
    subjectId: entry.subjectId,
    detail: entry.detail || {},
    prevHash: prev ? prev.hash : 'genesis',
  };
  return { ...body, hash: stableHash(JSON.stringify(body)) };
}

/** Recompute the chain (oldest first); returns { ok, brokenAt }. */
export function verifyAuditChain(entries) {
  let prev = null;
  for (const e of entries) {
    const expected = chainAuditEntry(prev, e);
    if (e.seq !== expected.seq || e.prevHash !== expected.prevHash || e.hash !== expected.hash) return { ok: false, brokenAt: e.seq };
    prev = e;
  }
  return { ok: true, brokenAt: null };
}

/* ------------------------------------------------------------ notifications */

/**
 * Notifications to store after a record is created or changed. Public ones only for
 * published advisories; everything else goes to officers. They carry ids and codes
 * only; the page renders the text in the reader's language.
 */
export function notificationsFor(record, { newId, now }) {
  const at = iso(toMs(now));
  const base = {
    at,
    areaId: record.areaId,
    jurisdiction: record.jurisdiction,
    assessmentId: record.id,
    level: record.advisory.level,
    requiredRole: record.advisory.requiredApproverRole || null,
  };
  const out = [];
  if (record.status === 'published') out.push({ ...base, id: newId(), audience: 'public', kind: record.correction ? 'advisory_corrected' : 'advisory_published' });
  if (record.status === 'pending_review') out.push({ ...base, id: newId(), audience: 'officers', kind: 'review_needed' });
  if (record.status === 'pending_approval') out.push({ ...base, id: newId(), audience: 'officers', kind: 'approval_needed' });
  if (record.status === 'rejected') out.push({ ...base, id: newId(), audience: 'officers', kind: 'advisory_rejected' });
  return out;
}

/* ---------------------------------------------------------------- projections */

function siteLabelFor(registry, siteId, locale) {
  const site = registry.getSite(siteId);
  return site ? pickLabel(site.label, locale) : null;
}

function renderPublishedAlert(record, registry, locale) {
  ensureFloodAlertLocales();
  const area = registry.getArea(record.areaId);
  return renderAlert(record.published, { locale: resolveFloodLocale(locale), placeLabel: pickLabel(area && area.label, locale) || record.areaId });
}

function uncertaintyOf(advisory) {
  const r = advisory.depthRangeCm;
  return {
    rangeWidthCm: r && r.highCm !== null ? r.highCm - r.lowCm : null,
    lowerBoundOnly: Boolean(r && r.lowerBoundOnly),
    possibleLevel: advisory.possibleLevel || null,
    sourcesDisagree: advisory.reviewFlags.includes('sources_disagree'),
  };
}

/**
 * Public view of an assessment. While an advisory is under review its level is not
 * shown publicly; after it is published (or expired after publication) the depth range,
 * uncertainty, evidence kinds and times are shown. Report ids and officer ids are not.
 */
export function toPublicAssessment(record, { now, registry, locale = 'en' }) {
  const status = effectiveStatus(record, now);
  const area = registry.getArea(record.areaId);
  const base = {
    id: record.id,
    areaId: record.areaId,
    areaLabel: pickLabel(area && area.label, locale),
    status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
  const showDetails = record.published && (status === 'published' || status === 'expired' || status === 'superseded');
  if (record.status === 'no_advisory') return { ...base, level: 'none' };
  if (!showDetails) return base;
  const a = record.advisory;
  return {
    ...base,
    level: a.level,
    depthRangeCm: a.depthRangeCm,
    uncertainty: uncertaintyOf(a),
    reasons: a.reasons,
    sources: a.sources.map((s) => ({ kind: s.kind, observedAt: s.observedAt })),
    excluded: a.excludedSources.map((s) => ({ kind: s.kind, reasons: s.reasons })),
    evidenceOldestAt: a.evidenceOldestAt,
    issuedAt: a.issuedAt,
    validUntil: a.validUntil,
    corrected: Boolean(record.correction),
    alert: status === 'published' ? renderPublishedAlert(record, registry, locale) : null,
  };
}

function officerReportView(report, registry, locale) {
  return {
    id: report.id,
    observedAt: report.observedAt,
    receivedAt: report.receivedAt,
    siteId: report.siteId,
    siteLabel: siteLabelFor(registry, report.siteId, locale),
    landmark: report.landmark,
    measurement: report.measurement,
  };
}

/** Full view for officers in scope: everything needed to decide, including reports. */
export function toOfficerAssessment(record, { now, registry, locale = 'en', reportsById = new Map() }) {
  const status = effectiveStatus(record, now);
  const area = registry.getArea(record.areaId);
  return {
    ...record,
    storedStatus: record.status,
    status,
    areaLabel: pickLabel(area && area.label, locale),
    uncertainty: uncertaintyOf(record.advisory),
    explanation: explainAdvisory(record.advisory),
    reports: record.reportIds.map((id) => reportsById.get(id)).filter(Boolean).map((r) => officerReportView(r, registry, locale)),
    alert: status === 'published' && record.published ? renderPublishedAlert(record, registry, locale) : null,
    decidable: OPEN_STATUSES.includes(status),
  };
}

/** Status of one report for the person holding its receipt number. */
export function reportStatusView(report, assessment, { now, registry, locale = 'en' }) {
  const area = registry.getArea(report.areaId);
  const view = {
    reportId: report.id,
    areaId: report.areaId,
    areaLabel: pickLabel(area && area.label, locale),
    siteLabel: siteLabelFor(registry, report.siteId, locale),
    measurementType: report.measurement.type,
    observedAt: report.observedAt,
    receivedAt: report.receivedAt,
    usedAs: 'pending',
    excludedReasons: [],
    assessment: null,
    timeline: [{ step: 'received', at: report.receivedAt }],
  };
  if (!assessment) return view;
  const a = assessment.advisory;
  const excluded = a.excludedSources.find((s) => s.id === report.id && s.kind === 'reference_reading');
  if (a.sources.some((s) => s.id === report.id)) view.usedAs = 'depth_reading';
  else if (excluded) {
    view.usedAs = 'excluded';
    view.excludedReasons = excluded.reasons;
  } else view.usedAs = 'observation_only';
  const pub = toPublicAssessment(assessment, { now, registry, locale });
  view.assessment = { id: pub.id, status: pub.status, level: pub.level ?? null, depthRangeCm: pub.depthRangeCm ?? null, updatedAt: pub.updatedAt };
  view.timeline.push({ step: 'assessed', at: assessment.createdAt });
  if (pub.status !== 'no_advisory') view.timeline.push({ step: pub.status, at: assessment.updatedAt });
  return view;
}

/**
 * Per-area public dashboard rows: the current published advisory (if any), whether a
 * newer assessment is under review, and where recent reports came from (area and
 * marker only; landmarks are not published).
 */
export function buildPublicAreaSummaries({ assessments, reports, registry, now, locale = 'en' }) {
  const nowMs = toMs(now);
  const windowStart = nowMs - REPORT_WINDOW_MINUTES * MS_MIN;
  return registry.areas.map((area) => {
    const mine = assessments
      .filter((r) => r.areaId === area.areaId)
      .sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));
    const current = mine.find((r) => r.status === 'published' && effectiveStatus(r, nowMs) === 'published') || null;
    const underReview = mine.some((r) => OPEN_STATUSES.includes(r.status) && effectiveStatus(r, nowMs) !== 'expired');
    const recent = reports.filter((r) => r.areaId === area.areaId && Date.parse(r.observedAt) >= windowStart);
    const groups = new Map();
    for (const r of recent) {
      const key = r.siteId || '';
      const g = groups.get(key) || { siteId: r.siteId || null, label: siteLabelFor(registry, r.siteId, locale), markerReadings: 0, observations: 0 };
      if (r.measurement.type === 'reference') g.markerReadings += 1;
      else g.observations += 1;
      groups.set(key, g);
    }
    return {
      areaId: area.areaId,
      areaLabel: pickLabel(area.label, locale),
      current: current ? toPublicAssessment(current, { now: nowMs, registry, locale }) : null,
      underReview,
      lastAssessedAt: mine[0] ? mine[0].createdAt : null,
      lastStatus: mine[0] ? effectiveStatus(mine[0], nowMs) : null,
      reportCount: recent.length,
      reportLocations: [...groups.values()],
    };
  });
}

/* ------------------------------------------------------------------ actors */

/** Does an officer's jurisdiction ('*' or a comma-separated list) cover this one? */
export function jurisdictionCovers(scope, jurisdiction) {
  if (scope === '*') return true;
  if (typeof scope !== 'string' || !scope.trim() || !jurisdiction) return false;
  return scope.split(',').map((s) => s.trim().toLowerCase()).includes(String(jurisdiction).toLowerCase());
}

export function isOfficerRole(role) {
  return OFFICER_ROLES.includes(role);
}
