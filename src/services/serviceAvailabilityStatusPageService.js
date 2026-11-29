/**
 * src/services/serviceAvailabilityStatusPageService.js
 *
 * Civic Help Setu Service Availability Status Page (#1596).
 *
 * Extends `FeatureAvailabilitySloService` (`featureAvailabilitySloService.js`) and
 * `NOTICE_TIME_ZONE` (`serviceAvailabilityNoticeService.js`):
 *   - Aggregates per-component availability & SLO metrics
 *   - Keeps Official Maintainer Status/Incidents (`official_record`) visibly distinct from
 *     Citizen-Reported Signals (`citizen_entered`)
 *   - Enforces role authorization on maintainer incident mutations & audit logs
 *   - Rejects sensitive PII (Aadhaar, PAN, OTP, password, biometrics)
 */

import {
  CRITICAL_FEATURE,
  FeatureAvailabilitySloService,
} from './featureAvailabilitySloService.js';
import { NOTICE_TIME_ZONE, NOTICE_TIME_ZONE_LABEL } from './serviceAvailabilityNoticeService.js';

export const STATUS_PAGE_STORAGE_KEY = 'civicbridge_service_availability_status_v1';

export const COMPONENT_CATALOG = Object.freeze([
  { id: CRITICAL_FEATURE.CIVIC_SEARCH, name: 'Civic Search & Query Recovery', tier: 'TIER_1_CRITICAL' },
  { id: CRITICAL_FEATURE.SERVICE_DISCOVERY, name: 'Service Catalogue & Discovery', tier: 'TIER_1_CRITICAL' },
  { id: CRITICAL_FEATURE.BENEFIT_ELIGIBILITY, name: 'Benefit Eligibility Engine', tier: 'TIER_1_CRITICAL' },
  { id: CRITICAL_FEATURE.DOCUMENT_PREPARATION, name: 'Document & Checklist Preparation', tier: 'TIER_2_STANDARD' },
  { id: CRITICAL_FEATURE.GRIEVANCE_SUBMISSION, name: 'Grievance & Evidence Preparation', tier: 'TIER_1_CRITICAL' },
]);

export const VALID_COMPONENT_STATUSES = Object.freeze([
  'operational',
  'degraded',
  'partial_outage',
  'major_outage',
]);

const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const SENSITIVE_KEY_RE = /\b(aadhaar|password|otp|biometric|fingerprint|iris)\b/i;

export function hasForbiddenPII(input) {
  if (!input) return false;
  if (typeof input === 'string') {
    return AADHAAR_RE.test(input) || PAN_RE.test(input);
  }
  if (typeof input === 'object') {
    for (const [k, v] of Object.entries(input)) {
      if (SENSITIVE_KEY_RE.test(k) && v !== undefined && v !== null && String(v).trim() !== '') {
        return true;
      }
      if (hasForbiddenPII(v)) return true;
    }
  }
  return false;
}

const getDefaultStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

function readStore(storage = getDefaultStorage()) {
  if (!storage) return { componentOverrides: {}, incidents: [], citizenSignals: [], auditLog: [] };
  try {
    const raw = storage.getItem(STATUS_PAGE_STORAGE_KEY);
    if (!raw) return { componentOverrides: {}, incidents: [], citizenSignals: [], auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      componentOverrides: parsed?.componentOverrides && typeof parsed.componentOverrides === 'object' ? parsed.componentOverrides : {},
      incidents: Array.isArray(parsed?.incidents) ? parsed.incidents : [],
      citizenSignals: Array.isArray(parsed?.citizenSignals) ? parsed.citizenSignals : [],
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { componentOverrides: {}, incidents: [], citizenSignals: [], auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(STATUS_PAGE_STORAGE_KEY, JSON.stringify(store));
  return true;
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function getServiceAvailabilitySnapshot({
  sloService = new FeatureAvailabilitySloService(),
  storage = getDefaultStorage(),
} = {}) {
  const store = readStore(storage);
  const nowIso = new Date().toISOString();

  const components = COMPONENT_CATALOG.map((comp) => {
    const slo = sloService.computeFeatureSloMetrics(comp.id);
    const override = store.componentOverrides[comp.id] || null;
    const derivedStatus = !slo.meetsAvailabilitySlo
      ? 'degraded'
      : !slo.meetsLatencySlo
        ? 'degraded'
        : 'operational';

    return {
      componentId: comp.id,
      name: comp.name,
      tier: comp.tier,
      status: override?.status || derivedStatus,
      availabilityPercent: Number(slo.availabilityPercent.toFixed(2)),
      p95LatencyMs: slo.p95LatencyMs,
      provenance: 'official_record',
      lastVerifiedAt: override?.updatedAt || nowIso,
      jurisdiction: 'Civic Help Setu Platform',
    };
  });

  const activeIncidents = store.incidents.filter((i) => i.status !== 'resolved');
  let overallStatus = 'operational';
  if (components.some((c) => c.status === 'major_outage')) overallStatus = 'major_outage';
  else if (components.some((c) => c.status === 'partial_outage')) overallStatus = 'partial_outage';
  else if (components.some((c) => c.status === 'degraded') || activeIncidents.length > 0) overallStatus = 'degraded';

  return {
    generatedAt: nowIso,
    timeZone: NOTICE_TIME_ZONE,
    timeZoneLabel: NOTICE_TIME_ZONE_LABEL,
    overallStatus,
    components,
    incidents: store.incidents,
    citizenSignals: store.citizenSignals,
  };
}

export function publishMaintainerIncident({
  actorId,
  role = 'citizen',
  componentId,
  title,
  summary,
  componentStatus = 'degraded',
  sourceUrl = '',
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only maintainers or admins can publish official status incidents.' };
  }
  if (hasForbiddenPII({ title, summary, sourceUrl })) {
    return { ok: false, code: 400, error: 'Incident details must not contain Aadhaar, PAN, OTPs, or passwords.' };
  }
  if (!title || !String(title).trim() || !VALID_COMPONENT_STATUSES.includes(componentStatus)) {
    return { ok: false, code: 400, error: 'Valid title and componentStatus are required.' };
  }

  const store = readStore(storage);
  const incident = {
    incidentId: makeId('inc'),
    componentId: componentId || CRITICAL_FEATURE.CIVIC_SEARCH,
    title: String(title).trim(),
    summary: String(summary || '').trim(),
    componentStatus,
    status: 'investigating',
    sourceUrl: sourceUrl || null,
    provenance: 'official_record',
    createdBy: actorId,
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  };

  store.incidents.unshift(incident);
  store.componentOverrides[incident.componentId] = {
    status: componentStatus,
    updatedAt: incident.createdAt,
  };
  store.auditLog.push({
    auditId: makeId('aud'),
    timestamp: incident.createdAt,
    actorId,
    role,
    action: 'publish_incident',
    incidentId: incident.incidentId,
    componentId: incident.componentId,
  });
  writeStore(store, storage);
  return { ok: true, incident };
}

export function resolveMaintainerIncident({
  actorId,
  role = 'citizen',
  incidentId,
  resolutionNote = 'Service restored',
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only maintainers or admins can resolve incidents.' };
  }
  if (hasForbiddenPII({ resolutionNote })) {
    return { ok: false, code: 400, error: 'Resolution note must not contain sensitive PII.' };
  }

  const store = readStore(storage);
  const inc = store.incidents.find((i) => i.incidentId === incidentId);
  if (!inc) return { ok: false, code: 404, error: 'Incident not found.' };

  inc.status = 'resolved';
  inc.resolutionNote = String(resolutionNote || 'Service restored').trim();
  inc.resolvedAt = new Date().toISOString();
  store.componentOverrides[inc.componentId] = {
    status: 'operational',
    updatedAt: inc.resolvedAt,
  };
  store.auditLog.push({
    auditId: makeId('aud'),
    timestamp: inc.resolvedAt,
    actorId,
    role,
    action: 'resolve_incident',
    incidentId,
  });
  writeStore(store, storage);
  return { ok: true, incident: inc };
}

export function submitCitizenOutageSignal({
  actorId,
  componentId,
  note,
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (hasForbiddenPII({ componentId, note })) {
    return { ok: false, code: 400, error: 'Reports must not contain Aadhaar, PAN, OTPs, or passwords.' };
  }
  if (!note || !String(note).trim()) {
    return { ok: false, code: 400, error: 'A brief description is required.' };
  }

  const store = readStore(storage);
  const signal = {
    signalId: makeId('sig'),
    componentId: componentId || CRITICAL_FEATURE.CIVIC_SEARCH,
    note: String(note).trim().slice(0, 280),
    provenance: 'citizen_entered',
    reportedAt: new Date().toISOString(),
  };
  store.citizenSignals.unshift(signal);
  writeStore(store, storage);
  return { ok: true, signal };
}

export function getStatusAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only maintainers or admins can read the status audit log.' };
  }
  const store = readStore(storage);
  return { ok: true, entries: store.auditLog };
}

