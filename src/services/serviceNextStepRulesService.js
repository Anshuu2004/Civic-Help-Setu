/**
 * src/services/serviceNextStepRulesService.js
 *
 * Rules-Based Next-Step Guide After Service Selection (#1591).
 *
 * Extends `serviceCatalog.js` (`getServiceById`, `getAllServices`):
 *   - Deterministic, explainable rules mapping selected service + citizen context
 *     to ordered next steps
 *   - Keeps Official Service Facts (`official_record`) visibly distinct from
 *     Citizen-Entered Context (`citizen_entered`)
 *   - Enforces admin/maintainer role checks on rule overrides & audit logs
 *   - Rejects sensitive PII (Aadhaar, PAN, OTPs, passwords, biometrics)
 */

import { getServiceById, getAllServices } from './serviceCatalog.js';

export const NEXT_STEP_STORAGE_KEY = 'civicbridge_service_next_step_rules_v1';

export const DEFAULT_NEXT_STEP_RULES = Object.freeze({
  verify_jurisdiction: {
    ruleId: 'verify_jurisdiction',
    title: 'Confirm Jurisdictional Authority',
    priority: 'immediate',
    enabled: true,
    provenance: 'official_record',
  },
  gather_documents: {
    ruleId: 'gather_documents',
    title: 'Prepare Required & Conditional Documents',
    priority: 'immediate',
    enabled: true,
    provenance: 'official_record',
  },
  choose_submission_channel: {
    ruleId: 'choose_submission_channel',
    title: 'Select Official Submission Channel',
    priority: 'next',
    enabled: true,
    provenance: 'official_record',
  },
  track_or_escalate: {
    ruleId: 'track_or_escalate',
    title: 'Track Application or Escalate Delay',
    priority: 'immediate',
    enabled: true,
    provenance: 'official_record',
  },
});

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
  if (!storage) return { ruleOverrides: {}, auditLog: [] };
  try {
    const raw = storage.getItem(NEXT_STEP_STORAGE_KEY);
    if (!raw) return { ruleOverrides: {}, auditLog: [] };
    const parsed = JSON.parse(raw);
    return {
      ruleOverrides: parsed?.ruleOverrides && typeof parsed.ruleOverrides === 'object' ? parsed.ruleOverrides : {},
      auditLog: Array.isArray(parsed?.auditLog) ? parsed.auditLog : [],
    };
  } catch {
    return { ruleOverrides: {}, auditLog: [] };
  }
}

function writeStore(store, storage = getDefaultStorage()) {
  if (!storage) return false;
  storage.setItem(NEXT_STEP_STORAGE_KEY, JSON.stringify(store));
  return true;
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function listNextStepRules(storage = getDefaultStorage()) {
  const store = readStore(storage);
  return Object.values(DEFAULT_NEXT_STEP_RULES).map((r) => ({
    ...r,
    ...(store.ruleOverrides[r.ruleId] || {}),
  }));
}

export function evaluateNextSteps({
  serviceId,
  serviceOverride = null,
  context = {},
  storage = getDefaultStorage(),
} = {}) {
  if (hasForbiddenPII({ serviceId, context })) {
    return { ok: false, code: 400, error: 'Inputs must not contain Aadhaar, PAN, OTPs, or passwords.' };
  }
  if (!serviceId && !serviceOverride) {
    return { ok: false, code: 400, error: 'serviceId is required.' };
  }

  const service = serviceOverride || getServiceById(serviceId);
  if (!service) {
    return { ok: false, code: 404, error: `Service "${serviceId}" not found.` };
  }

  const rules = Object.fromEntries(listNextStepRules(storage).map((r) => [r.ruleId, r]));
  const hasRequiredDocuments = Boolean(context.hasRequiredDocuments);
  const submissionMode = ['online', 'offline', 'undecided'].includes(context.submissionMode)
    ? context.submissionMode
    : 'undecided';
  const applicationStatus = ['none', 'submitted', 'delayed', 'rejected'].includes(context.applicationStatus)
    ? context.applicationStatus
    : 'none';

  const steps = [];
  const hasUnverifiedDocs = Object.values(service.documentRequirements || {}).some(
    (req) => req?.type === 'unverified'
  );

  if (rules.verify_jurisdiction?.enabled) {
    const jurText = typeof service.jurisdiction === 'object'
      ? `${service.jurisdiction.level || 'local'} (${(service.jurisdiction.states || []).join(', ') || 'Check local office'})`
      : String(service.jurisdiction || 'UNVERIFIED');
    steps.push({
      stepId: 'step-jurisdiction',
      ruleId: 'verify_jurisdiction',
      title: rules.verify_jurisdiction.title,
      action: `Confirm your application falls under ${service.department || 'the designated authority'} (${jurText}).`,
      reason: 'Rule: Jurisdiction check always runs first so applications are not filed in the wrong office.',
      priority: rules.verify_jurisdiction.priority,
      provenance: 'official_record',
      verificationStatus: service.department ? 'VERIFIED' : 'UNVERIFIED',
    });
  }

  if (rules.gather_documents?.enabled && !hasRequiredDocuments && applicationStatus === 'none') {
    const docCount = Array.isArray(service.documents) ? service.documents.length : 0;
    steps.push({
      stepId: 'step-documents',
      ruleId: 'gather_documents',
      title: rules.gather_documents.title,
      action: `Gather ${docCount} listed document(s) before visiting or uploading.${hasUnverifiedDocs ? ' Note: some checklist items are marked unverified by public sources—confirm at the counter.' : ''}`,
      reason: 'Rule Triggered: citizenContext.hasRequiredDocuments is false.',
      priority: 'immediate',
      provenance: 'official_record',
      verificationStatus: hasUnverifiedDocs ? 'UNVERIFIED' : 'VERIFIED',
    });
  }

  if (rules.choose_submission_channel?.enabled && applicationStatus === 'none') {
    steps.push({
      stepId: 'step-channel',
      ruleId: 'choose_submission_channel',
      title: rules.choose_submission_channel.title,
      action:
        submissionMode === 'offline'
          ? `Visit the designated ${service.department || 'office'} counter with physical copies.`
          : `Use the official ${service.type || 'Online / Offline'} channel for ${service.name}.`,
      reason: `Rule Triggered: submissionMode="${submissionMode}", applicationStatus="none".`,
      priority: hasRequiredDocuments ? 'immediate' : 'next',
      provenance: 'official_record',
      verificationStatus: service.steps?.length ? 'VERIFIED' : 'UNVERIFIED',
    });
  }

  if (rules.track_or_escalate?.enabled && applicationStatus !== 'none') {
    steps.push({
      stepId: 'step-track-escalate',
      ruleId: 'track_or_escalate',
      title: rules.track_or_escalate.title,
      action:
        applicationStatus === 'delayed' || applicationStatus === 'rejected'
          ? 'Open the Grievance / Evidence Builder with your acknowledgement receipt to prepare an escalation.'
          : 'Monitor your acknowledgement reference against the expected service timeline.',
      reason: `Rule Triggered: citizenContext.applicationStatus="${applicationStatus}".`,
      priority: 'immediate',
      provenance: 'citizen_entered',
      verificationStatus: 'VERIFIED',
    });
  }

  return {
    ok: true,
    service: {
      id: service.id,
      name: service.name,
      category: service.category,
      department: service.department || 'UNVERIFIED',
    },
    citizenContext: {
      hasRequiredDocuments,
      submissionMode,
      applicationStatus,
      provenance: 'citizen_entered',
    },
    nextSteps: steps,
  };
}

export function updateNextStepRule({
  ruleId,
  actorId,
  role = 'citizen',
  enabled,
  priority,
  storage = getDefaultStorage(),
}) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can update next-step rules.' };
  }
  if (!DEFAULT_NEXT_STEP_RULES[ruleId]) {
    return { ok: false, code: 404, error: 'Rule not found.' };
  }
  if (priority && !['immediate', 'next', 'optional'].includes(priority)) {
    return { ok: false, code: 400, error: 'Invalid priority.' };
  }

  const store = readStore(storage);
  store.ruleOverrides[ruleId] = {
    enabled: typeof enabled === 'boolean' ? enabled : DEFAULT_NEXT_STEP_RULES[ruleId].enabled,
    priority: priority || DEFAULT_NEXT_STEP_RULES[ruleId].priority,
    updatedBy: actorId,
    updatedAt: new Date().toISOString(),
  };
  store.auditLog.push({
    auditId: makeId('aud'),
    timestamp: new Date().toISOString(),
    actorId,
    role,
    action: 'update_rule',
    ruleId,
  });
  writeStore(store, storage);
  return { ok: true, rule: { ...DEFAULT_NEXT_STEP_RULES[ruleId], ...store.ruleOverrides[ruleId] } };
}

export function getNextStepAuditLog({ actorId, role = 'citizen', storage = getDefaultStorage() }) {
  if (!actorId) return { ok: false, code: 401, error: 'Authentication required.' };
  if (!['admin', 'maintainer', 'reviewer'].includes(role)) {
    return { ok: false, code: 403, error: 'Only admins or maintainers can read audit logs.' };
  }
  const store = readStore(storage);
  return { ok: true, entries: store.auditLog };
}

export function listSelectableServices() {
  return getAllServices().map((s) => ({ id: s.id, name: s.name, category: s.category }));
}
