/**
 * Civic Grievance SLA Breach and Escalation Planner (#1415)
 *
 * Extends grievanceEscalationService.js to track filing, acknowledgement, and
 * response dates, apply published SLA pause rules, detect SLA breaches, generate
 * evidence-backed escalation steps, and require explicit user confirmation
 * before marking any grievance resolved.
 */

import { getServiceSlaDays, DEFAULT_SLA_DAYS } from './grievanceEscalationService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const GRIEVANCE_SLA_PLANS_KEY = 'civicbridge_grievance_sla_plans_v1';
export const GRIEVANCE_SLA_AUDIT_KEY = 'civicbridge_grievance_sla_audit_v1';
export const ALLOWED_SLA_ADMIN_ROLES = Object.freeze(['admin', 'maintainer']);

export const JURISDICTION_SLA_RULES = Object.freeze({
  'National (CPGRAMS)': {
    jurisdiction: 'National (CPGRAMS)',
    slaDays: 21,
    pauseRules: ['Clarification awaited from citizen', 'Matter sub-judice'],
    escalationAuthority: 'Director of Public Grievances (DARPG)',
    officialSourceUrl: 'https://pgportal.gov.in/',
    effectiveDate: '2024-08-23',
    lastVerified: '2026-10-01',
    verified: true,
  },
  'Maharashtra (Aaple Sarkar)': {
    jurisdiction: 'Maharashtra (Aaple Sarkar)',
    slaDays: 15,
    pauseRules: ['Incomplete supporting documents requested'],
    escalationAuthority: 'First Appellate Authority (District Collector)',
    officialSourceUrl: 'https://aaplesarkar.mahaonline.gov.in/',
    effectiveDate: '2015-04-28',
    lastVerified: '2026-09-20',
    verified: true,
  },
  'Uttar Pradesh (IGRS)': {
    jurisdiction: 'Uttar Pradesh (IGRS)',
    slaDays: 15,
    pauseRules: ['Field inspection pending'],
    escalationAuthority: 'District Magistrate / Nodal Officer',
    officialSourceUrl: 'https://jansunwai.up.nic.in/',
    effectiveDate: '2024-01-01',
    lastVerified: '2026-09-15',
    verified: true,
  },
  'Delhi (PGMS)': {
    jurisdiction: 'Delhi (PGMS)',
    slaDays: 21,
    pauseRules: ['Inter-departmental transfer'],
    escalationAuthority: 'Appellate Authority (Divisional Commissioner)',
    officialSourceUrl: 'https://pgms.delhi.gov.in/',
    effectiveDate: '2023-06-01',
    lastVerified: '2026-09-10',
    verified: true,
  },
});

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const SENSITIVE_RE = /\b(?:otp|password|pin|biometric)\s*[:=]\s*\S+/i;

let inMemoryPlans = [];
let inMemoryRuleOverrides = new Map();
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text) || SENSITIVE_RE.test(text);
}

export function authorizeSlaAdmin(actor) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for SLA rule administration.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_SLA_ADMIN_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to update official SLA rules.`,
    };
  }
  return { authorized: true, role };
}

export function getJurisdictionSlaRule(jurisdiction, serviceKey = '') {
  const override = inMemoryRuleOverrides.get(jurisdiction);
  if (override) return override;

  const base = JURISDICTION_SLA_RULES[jurisdiction];
  if (base) {
    const serviceSla = serviceKey ? getServiceSlaDays(serviceKey) : base.slaDays;
    return {
      ...base,
      slaDays: serviceKey ? serviceSla : base.slaDays,
    };
  }

  return {
    jurisdiction: jurisdiction || 'Unknown',
    slaDays: serviceKey ? getServiceSlaDays(serviceKey) : DEFAULT_SLA_DAYS,
    pauseRules: [],
    escalationAuthority: 'Unverified / Check official department portal',
    officialSourceUrl: '',
    effectiveDate: 'Unverified / Not listed',
    lastVerified: 'Unverified / Not listed',
    verified: false,
  };
}

function readPlans() {
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(GRIEVANCE_SLA_PLANS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryPlans];
    }
  }
  return [...inMemoryPlans];
}

function writePlans(list) {
  inMemoryPlans = [...list];
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(GRIEVANCE_SLA_PLANS_KEY, JSON.stringify(inMemoryPlans));
    } catch {
      // ignore
    }
  }
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(GRIEVANCE_SLA_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(GRIEVANCE_SLA_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getGrievanceSlaAuditLog({ actor = null } = {}) {
  const auth = authorizeSlaAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(GRIEVANCE_SLA_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

export function createGrievanceSlaPlan({
  grievanceId,
  serviceKey = '',
  jurisdiction = 'National (CPGRAMS)',
  filingDate,
  acknowledgementDate = '',
  responseDate = '',
  pausedDays = 0,
  pauseReason = '',
  citizenNotes = '',
  nowMs = Date.now(),
} = {}) {
  if (!grievanceId || typeof grievanceId !== 'string' || !grievanceId.trim()) {
    const err = new Error('A valid opaque grievanceId is required.');
    err.status = 400;
    throw err;
  }
  const cleanId = grievanceId.trim();
  if (hasForbiddenPII(cleanId) || hasForbiddenPII(pauseReason) || hasForbiddenPII(citizenNotes)) {
    const err = new Error('Inputs must not contain Aadhaar numbers, emails, phone numbers, passwords, or OTPs.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const filingMs = Date.parse(filingDate);
  if (!filingDate || Number.isNaN(filingMs)) {
    const err = new Error('A valid filingDate is required.');
    err.status = 400;
    throw err;
  }

  const pause = Number(pausedDays || 0);
  if (Number.isNaN(pause) || pause < 0) {
    const err = new Error('pausedDays must be a non-negative number.');
    err.status = 400;
    throw err;
  }

  const endMs = responseDate && !Number.isNaN(Date.parse(responseDate)) ? Date.parse(responseDate) : nowMs;
  const totalElapsedDays = Math.max(0, Math.floor((endMs - filingMs) / 86_400_000));
  const netElapsedDays = Math.max(0, totalElapsedDays - pause);

  const rule = getJurisdictionSlaRule(jurisdiction, serviceKey);
  const breached = netElapsedDays > rule.slaDays;
  const daysOverdue = breached ? netElapsedDays - rule.slaDays : 0;
  const remainingDays = breached ? 0 : rule.slaDays - netElapsedDays;

  let clockStatus = 'ON_TRACK';
  if (breached) clockStatus = 'BREACHED';
  else if (remainingDays <= 3) clockStatus = 'AT_RISK';

  const escalationSteps = breached
    ? [
        `Compile filing reference (${cleanId}), acknowledgement (${acknowledgementDate || 'pending'}), and elapsed SLA (${netElapsedDays}/${rule.slaDays} days).`,
        `Escalate to ${rule.escalationAuthority}.`,
        rule.officialSourceUrl
          ? `Submit escalation via official portal: ${rule.officialSourceUrl}`
          : 'Verify official escalation portal for this jurisdiction.',
      ]
    : [
        `Monitor SLA clock (${remainingDays} day(s) remaining of ${rule.slaDays}-day window).`,
        `Keep filing reference (${cleanId}) and acknowledgement record ready.`,
      ];

  const plan = {
    grievanceId: cleanId,
    serviceKey: String(serviceKey || ''),
    officialRuleSection: {
      isOfficial: true,
      ...rule,
    },
    citizenSection: {
      isOfficialClaim: false,
      filingDate,
      acknowledgementDate: acknowledgementDate || null,
      responseDate: responseDate || null,
      pausedDays: pause,
      pauseReason: String(pauseReason || '').trim(),
      citizenNotes: String(citizenNotes || '').trim(),
    },
    clock: {
      totalElapsedDays,
      netElapsedDays,
      slaDays: rule.slaDays,
      remainingDays,
      daysOverdue,
      breached,
      clockStatus,
    },
    escalationSteps,
    status: 'open',
    userConfirmedResolved: false,
    updatedAt: new Date(nowMs).toISOString(),
  };

  const current = readPlans().filter((p) => p.grievanceId !== cleanId);
  writePlans([plan, ...current]);
  return plan;
}

export function confirmGrievanceResolution({
  grievanceId,
  userConfirmed = false,
  resolutionNote = '',
} = {}) {
  if (userConfirmed !== true) {
    const err = new Error('Explicit user confirmation (userConfirmed: true) is required before marking a grievance resolved.');
    err.status = 400;
    err.code = 'user_confirmation_required';
    throw err;
  }

  const cleanNote = typeof resolutionNote === 'string' ? resolutionNote.trim() : '';
  if (hasForbiddenPII(cleanNote)) {
    const err = new Error('Resolution note must not contain personal data.');
    err.status = 400;
    err.code = 'pii_rejected';
    throw err;
  }

  const current = readPlans();
  const idx = current.findIndex((p) => p.grievanceId === grievanceId);
  if (idx < 0) {
    const err = new Error(`Grievance plan "${grievanceId}" not found.`);
    err.status = 404;
    throw err;
  }

  const updated = {
    ...current[idx],
    status: 'resolved',
    userConfirmedResolved: true,
    resolutionNote: cleanNote,
    resolvedAt: new Date().toISOString(),
  };
  const next = [...current];
  next[idx] = updated;
  writePlans(next);
  return updated;
}

export function updateOfficialSlaRule({
  jurisdiction,
  slaDays,
  escalationAuthority,
  officialSourceUrl = '',
  effectiveDate,
  actor = null,
} = {}) {
  const auth = authorizeSlaAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }

  const days = Number(slaDays);
  if (!jurisdiction || Number.isNaN(days) || days < 1 || !escalationAuthority) {
    const err = new Error('jurisdiction, positive slaDays, and escalationAuthority are required.');
    err.status = 400;
    throw err;
  }

  const safeUrl = officialSourceUrl ? safeHttpUrl(officialSourceUrl) : '';
  if (officialSourceUrl && !safeUrl) {
    const err = new Error('officialSourceUrl must be a valid HTTP/HTTPS URL.');
    err.status = 400;
    throw err;
  }

  const nowIso = new Date().toISOString();
  const rule = {
    jurisdiction: String(jurisdiction).trim(),
    slaDays: days,
    pauseRules: JURISDICTION_SLA_RULES[jurisdiction]?.pauseRules || [],
    escalationAuthority: String(escalationAuthority).trim(),
    officialSourceUrl: safeUrl,
    effectiveDate: effectiveDate || nowIso.split('T')[0],
    lastVerified: nowIso.split('T')[0],
    verified: Boolean(safeUrl),
  };

  inMemoryRuleOverrides.set(rule.jurisdiction, rule);
  appendAuditEntry({
    action: 'SLA_RULE_UPDATED',
    jurisdiction: rule.jurisdiction,
    slaDays: rule.slaDays,
    actorRole: auth.role,
    timestamp: nowIso,
  });

  return rule;
}

export function listGrievanceSlaPlans({ grievanceId = '' } = {}) {
  const all = readPlans();
  if (!grievanceId) return all;
  return all.filter((p) => p.grievanceId === grievanceId);
}

export function clearGrievanceSlaForTesting() {
  inMemoryPlans = [];
  inMemoryRuleOverrides = new Map();
  inMemoryAuditLog = [];
}
