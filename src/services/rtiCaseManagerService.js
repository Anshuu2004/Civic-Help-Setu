/**
 * RTI Deadline, Transfer and First-Appeal Case Manager (#1414)
 *
 * Calculates statutory RTI deadlines (Sec 6(3) transfer, Sec 7(1) PIO reply,
 * Sec 7(3) additional-fee pause, Sec 19(1) First Appeal), surfaces explicit
 * legal-rule uncertainty where authoritative holiday/state data is absent,
 * generates first-appeal drafts from user-entered events, and enforces
 * zero-PII validation + role-gated rule updates with audit logging.
 */

import { safeHttpUrl } from '../utils/safeContent.js';

export const RTI_CASES_KEY = 'civicbridge_rti_cases_v1';
export const RTI_AUDIT_KEY = 'civicbridge_rti_audit_v1';
export const ALLOWED_RTI_ADMIN_ROLES = Object.freeze(['admin', 'maintainer']);
export const VALID_REPLY_OUTCOMES = Object.freeze([
  'pending',
  'no_reply',
  'partial_reply',
  'exemption_cited',
  'complete_reply',
]);

export const RTI_RULE_PROFILES = Object.freeze({
  'Central (RTI Act 2005)': {
    profileName: 'Central (RTI Act 2005)',
    pioReplyDays: 30,
    lifeAndLibertyHours: 48,
    transferDays: 5,
    firstAppealDays: 30,
    firstAppealDecisionDays: 30,
    citation: 'Right to Information Act, 2005 (Sections 6(3), 7(1), 7(3), 19(1), 19(6))',
    sourceUrl: 'https://rtionline.gov.in/',
    effectiveDate: '2005-10-12',
    lastVerified: '2026-10-01',
    holidayAdjustmentAvailable: false,
    verified: true,
  },
  'Maharashtra (State RTI Rules)': {
    profileName: 'Maharashtra (State RTI Rules)',
    pioReplyDays: 30,
    lifeAndLibertyHours: 48,
    transferDays: 5,
    firstAppealDays: 30,
    firstAppealDecisionDays: 30,
    citation: 'Maharashtra Right to Information Rules, 2005 & RTI Act, 2005',
    sourceUrl: 'https://rtionline.maharashtra.gov.in/',
    effectiveDate: '2005-10-12',
    lastVerified: '2026-09-20',
    holidayAdjustmentAvailable: false,
    verified: true,
  },
  'Uttar Pradesh (State RTI Rules)': {
    profileName: 'Uttar Pradesh (State RTI Rules)',
    pioReplyDays: 30,
    lifeAndLibertyHours: 48,
    transferDays: 5,
    firstAppealDays: 30,
    firstAppealDecisionDays: 30,
    citation: 'Uttar Pradesh Right to Information Rules, 2015 & RTI Act, 2005',
    sourceUrl: 'https://rtionline.up.gov.in/',
    effectiveDate: '2015-12-03',
    lastVerified: '2026-09-15',
    holidayAdjustmentAvailable: false,
    verified: true,
  },
});

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s-]{8,}\d)/;
const AADHAAR_RE = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
const SENSITIVE_RE = /\b(?:otp|password|pin|biometric)\s*[:=]\s*\S+/i;

let inMemoryCases = [];
let inMemoryRuleOverrides = new Map();
let inMemoryAuditLog = [];

const getStorage = () => (typeof localStorage !== 'undefined' ? localStorage : null);

export function hasForbiddenPII(text) {
  if (!text || typeof text !== 'string') return false;
  return EMAIL_RE.test(text) || PHONE_RE.test(text) || AADHAAR_RE.test(text) || SENSITIVE_RE.test(text);
}

export function authorizeRtiAdmin(actor) {
  if (!actor || !actor.role) {
    return { authorized: false, status: 401, error: 'Authentication required for RTI rule administration.' };
  }
  const role = String(actor.role).toLowerCase();
  if (!ALLOWED_RTI_ADMIN_ROLES.includes(role)) {
    return {
      authorized: false,
      status: 403,
      error: `Role "${actor.role}" is not permitted to update RTI rule profiles.`,
    };
  }
  return { authorized: true, role };
}

export function getRtiRuleProfile(profileName) {
  const override = inMemoryRuleOverrides.get(profileName);
  if (override) return override;
  if (RTI_RULE_PROFILES[profileName]) return RTI_RULE_PROFILES[profileName];

  return {
    profileName: profileName || 'Unverified State Profile',
    pioReplyDays: 30,
    lifeAndLibertyHours: 48,
    transferDays: 5,
    firstAppealDays: 30,
    firstAppealDecisionDays: 30,
    citation: 'Unverified / Default RTI Act 2005 baseline (30-day statutory clock)',
    sourceUrl: '',
    effectiveDate: 'Unverified / Not listed',
    lastVerified: 'Unverified / Not listed',
    holidayAdjustmentAvailable: false,
    verified: false,
  };
}

function addDaysIso(baseMs, days) {
  return new Date(baseMs + days * 86_400_000).toISOString().split('T')[0];
}

function readCases() {
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(RTI_CASES_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryCases];
    }
  }
  return [...inMemoryCases];
}

function writeCases(list) {
  inMemoryCases = [...list];
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(RTI_CASES_KEY, JSON.stringify(inMemoryCases));
    } catch {
      // ignore
    }
  }
}

function appendAuditEntry(entry) {
  const storage = getStorage();
  if (storage) {
    try {
      const existing = JSON.parse(storage.getItem(RTI_AUDIT_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 100);
      storage.setItem(RTI_AUDIT_KEY, JSON.stringify(next));
      return;
    } catch {
      // fallback
    }
  }
  inMemoryAuditLog = [entry, ...inMemoryAuditLog].slice(0, 100);
}

export function getRtiRuleAuditLog({ actor = null } = {}) {
  const auth = authorizeRtiAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(RTI_AUDIT_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [...inMemoryAuditLog];
    }
  }
  return [...inMemoryAuditLog];
}

export function createOrUpdateRtiCase({
  caseId,
  profileName = 'Central (RTI Act 2005)',
  publicAuthority = 'Public Information Officer (PIO)',
  filingDate,
  lifeAndLiberty = false,
  transferDate = '',
  additionalFeeNoticeDate = '',
  additionalFeePaidDate = '',
  pioReplyDate = '',
  replyOutcome = 'pending',
  exemptionCited = '',
  citizenNotes = '',
  nowMs = Date.now(),
} = {}) {
  if (!caseId || typeof caseId !== 'string' || !caseId.trim()) {
    const err = new Error('A valid opaque caseId is required.');
    err.status = 400;
    throw err;
  }
  const cleanId = caseId.trim();
  if (
    hasForbiddenPII(cleanId) ||
    hasForbiddenPII(publicAuthority) ||
    hasForbiddenPII(exemptionCited) ||
    hasForbiddenPII(citizenNotes)
  ) {
    const err = new Error('RTI case fields must not contain Aadhaar numbers, emails, phone numbers, passwords, or OTPs.');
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

  if (!VALID_REPLY_OUTCOMES.includes(replyOutcome)) {
    const err = new Error(`Invalid replyOutcome "${replyOutcome}".`);
    err.status = 400;
    throw err;
  }

  const rule = getRtiRuleProfile(profileName);

  // Sec 7(3)(a): period between dispatch of additional-fee intimation and payment is excluded
  let feePauseDays = 0;
  if (additionalFeeNoticeDate && additionalFeePaidDate) {
    const noticeMs = Date.parse(additionalFeeNoticeDate);
    const paidMs = Date.parse(additionalFeePaidDate);
    if (!Number.isNaN(noticeMs) && !Number.isNaN(paidMs) && paidMs >= noticeMs) {
      feePauseDays = Math.floor((paidMs - noticeMs) / 86_400_000);
    }
  }

  const effectivePioDays = lifeAndLiberty ? 2 : rule.pioReplyDays + feePauseDays;
  const pioDeadlineDate = addDaysIso(filingMs, effectivePioDays);
  const transferDeadlineDate = addDaysIso(filingMs, rule.transferDays);

  const appealAnchorMs = pioReplyDate && !Number.isNaN(Date.parse(pioReplyDate))
    ? Date.parse(pioReplyDate)
    : Date.parse(pioDeadlineDate);
  const firstAppealDeadlineDate = addDaysIso(appealAnchorMs, rule.firstAppealDays);

  const todayMs = nowMs;
  const pioOverdue = !pioReplyDate && todayMs > Date.parse(pioDeadlineDate);
  const appealDaysRemaining = Math.max(0, Math.ceil((Date.parse(firstAppealDeadlineDate) - todayMs) / 86_400_000));

  const uncertaintyNotice = rule.verified
    ? 'Statutory days shown do not auto-adjust for local gazetted holidays or postal transit time; verify regional office holidays.'
    : 'Unverified jurisdiction profile: confirm exact state RTI rules and gazetted holidays with the State Information Commission.';

  const reminders = [];
  if (transferDate) {
    reminders.push(`Sec 6(3) transfer recorded on ${transferDate} (statutory transfer window: ${rule.transferDays} days from filing).`);
  }
  if (pioOverdue) {
    reminders.push(`PIO reply deadline (${pioDeadlineDate}) has passed — eligible for First Appeal under Sec 19(1) as deemed refusal.`);
  } else if (!pioReplyDate) {
    reminders.push(`PIO reply due by ${pioDeadlineDate} (${lifeAndLiberty ? '48-hour Life & Liberty' : `${rule.pioReplyDays}d + ${feePauseDays}d fee pause`}).`);
  }
  if (replyOutcome !== 'complete_reply') {
    reminders.push(`First Appeal window closes on ${firstAppealDeadlineDate} (${appealDaysRemaining} day(s) remaining).`);
  }

  const rtiCase = {
    caseId: cleanId,
    officialRuleSection: {
      isOfficial: true,
      ...rule,
      uncertaintyNotice,
    },
    citizenSection: {
      isOfficialClaim: false,
      publicAuthority: String(publicAuthority || 'Public Information Officer (PIO)').trim(),
      filingDate,
      lifeAndLiberty: Boolean(lifeAndLiberty),
      transferDate: transferDate || null,
      additionalFeeNoticeDate: additionalFeeNoticeDate || null,
      additionalFeePaidDate: additionalFeePaidDate || null,
      feePauseDays,
      pioReplyDate: pioReplyDate || null,
      replyOutcome,
      exemptionCited: String(exemptionCited || '').trim(),
      citizenNotes: String(citizenNotes || '').trim(),
    },
    deadlines: {
      transferDeadlineDate,
      pioDeadlineDate,
      firstAppealDeadlineDate,
      pioOverdue,
      appealDaysRemaining,
    },
    reminders,
    updatedAt: new Date(nowMs).toISOString(),
  };

  const next = [rtiCase, ...readCases().filter((c) => c.caseId !== cleanId)];
  writeCases(next);
  return rtiCase;
}

export function generateFirstAppealDraft({ caseId } = {}) {
  const target = readCases().find((c) => c.caseId === caseId);
  if (!target) {
    const err = new Error(`RTI case "${caseId}" not found.`);
    err.status = 404;
    throw err;
  }

  const c = target.citizenSection;
  const r = target.officialRuleSection;
  const d = target.deadlines;

  const ground = c.replyOutcome === 'no_reply' || d.pioOverdue
    ? 'No reply received from the PIO within the statutory period (deemed refusal under Section 7(1)).'
    : c.replyOutcome === 'partial_reply'
      ? 'Incomplete / partial information supplied by the PIO.'
      : c.replyOutcome === 'exemption_cited'
        ? `Exemption cited (${c.exemptionCited || 'Section 8/9'}) without adequate speaking-order justification.`
        : 'Applicant seeks First Appellate Authority review of PIO response.';

  const draftText = [
    `DRAFT FIRST APPEAL UNDER SECTION 19(1) OF THE RTI ACT, 2005`,
    `(User-generated draft suggestion — verify details before submission)`,
    ``,
    `To: The First Appellate Authority, ${c.publicAuthority}`,
    `Case Reference: ${target.caseId}`,
    `Original RTI Filing Date: ${c.filingDate}`,
    c.transferDate ? `Sec 6(3) Transfer Date: ${c.transferDate}` : null,
    `PIO Statutory Deadline: ${d.pioDeadlineDate}`,
    `First Appeal Deadline: ${d.firstAppealDeadlineDate}`,
    ``,
    `Grounds of Appeal:`,
    `- ${ground}`,
    ``,
    `Citation: ${r.citation}`,
    r.sourceUrl ? `Official Portal: ${r.sourceUrl}` : null,
  ]
    .filter((line) => line !== null)
    .join('\n');

  return {
    caseId: target.caseId,
    isDraftSuggestion: true,
    isOfficialClaim: false,
    draftText,
  };
}

export function updateRtiRuleProfile({
  profileName,
  pioReplyDays,
  firstAppealDays,
  citation,
  sourceUrl = '',
  effectiveDate,
  actor = null,
} = {}) {
  const auth = authorizeRtiAdmin(actor);
  if (!auth.authorized) {
    const err = new Error(auth.error);
    err.status = auth.status;
    throw err;
  }
  const replyD = Number(pioReplyDays);
  const appealD = Number(firstAppealDays);
  if (!profileName || Number.isNaN(replyD) || replyD < 1 || Number.isNaN(appealD) || appealD < 1) {
    const err = new Error('profileName and positive pioReplyDays/firstAppealDays are required.');
    err.status = 400;
    throw err;
  }
  const safeUrl = sourceUrl ? safeHttpUrl(sourceUrl) : '';
  if (sourceUrl && !safeUrl) {
    const err = new Error('sourceUrl must be a valid HTTP/HTTPS URL.');
    err.status = 400;
    throw err;
  }

  const nowIso = new Date().toISOString();
  const rule = {
    profileName: String(profileName).trim(),
    pioReplyDays: replyD,
    lifeAndLibertyHours: 48,
    transferDays: 5,
    firstAppealDays: appealD,
    firstAppealDecisionDays: 30,
    citation: String(citation || 'RTI Act, 2005').trim(),
    sourceUrl: safeUrl,
    effectiveDate: effectiveDate || nowIso.split('T')[0],
    lastVerified: nowIso.split('T')[0],
    holidayAdjustmentAvailable: false,
    verified: Boolean(safeUrl),
  };

  inMemoryRuleOverrides.set(rule.profileName, rule);
  appendAuditEntry({
    action: 'RTI_RULE_UPDATED',
    profileName: rule.profileName,
    actorRole: auth.role,
    timestamp: nowIso,
  });

  return rule;
}

export function listRtiCases({ caseId = '' } = {}) {
  const all = readCases();
  if (!caseId) return all;
  return all.filter((c) => c.caseId === caseId);
}

export function clearRtiCasesForTesting() {
  inMemoryCases = [];
  inMemoryRuleOverrides = new Map();
  inMemoryAuditLog = [];
}
