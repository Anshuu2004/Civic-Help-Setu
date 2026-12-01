/**
 * scholarshipDelayTrackerService.js
 *
 * Scholarship Disbursement Delay and Appeal Tracker (#1402)
 *
 * - Reuses SCHOLARSHIP_DIRECTORY from scholarshipDirectoryData.js
 * - Distinguishes application submission, institute verification, nodal sanction,
 *   and PFMS/bank-credit stages
 * - Calculates elapsed days against published stage SLAs
 * - Labels all user-entered stage records explicitly as unverified
 * - Prepares escalation drafts to Institute or District/State Nodal Officers
 * - Rejects Aadhaar, PAN, bank account/IFSC, OTP, passwords, and biometrics
 * - Role/jurisdiction authorization & append-only audit log for nodal updates
 */

import { SCHOLARSHIP_DIRECTORY } from '../data/scholarshipDirectoryData.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const DISBURSEMENT_STAGES = [
  {
    id: 'application_submitted',
    label: '1. Application Submitted (Pending Institute Verification)',
    expectedMaxDays: 14,
    escalationTarget: 'Institute Nodal Officer (L1)'
  },
  {
    id: 'institute_verified',
    label: '2. Institute Verified (Pending District/State Nodal Approval)',
    expectedMaxDays: 21,
    escalationTarget: 'District / State Scholarship Nodal Officer (L2)'
  },
  {
    id: 'nodal_approved_sanctioned',
    label: '3. Nodal Approved & Sanctioned (Pending PFMS / Treasury Release)',
    expectedMaxDays: 30,
    escalationTarget: 'State Directorate / PFMS Grievance Cell'
  },
  {
    id: 'pfms_bank_credit_pending',
    label: '4. PFMS Sent to Bank (Awaiting DBT Credit)',
    expectedMaxDays: 15,
    escalationTarget: 'Sponsor Bank DBT Cell & PFMS Helpdesk'
  },
  {
    id: 'bank_credited',
    label: '5. Bank Account Credited (Disbursed)',
    expectedMaxDays: 0,
    escalationTarget: null
  }
];

export const ALLOWED_SCHOLARSHIP_OFFICERS = [
  'nodal_officer',
  'institute_officer',
  'operator',
  'admin',
  'reviewer'
];

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const IFSC_RE = /\b[A-Z]{4}0[A-Z0-9]{6}\b/i;
const SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris|bank\s*account)\b/i;

export function hasForbiddenScholarshipPII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return (
    AADHAAR_RE.test(str) ||
    PAN_RE.test(str) ||
    PHONE_RE.test(str) ||
    EMAIL_RE.test(str) ||
    IFSC_RE.test(str) ||
    SENSITIVE_RE.test(str)
  );
}

export function authorizeScholarshipOfficer(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_SCHOLARSHIP_OFFICERS.includes(role)) {
    return { allowed: false, reason: 'insufficient_role' };
  }
  const actorJurisdiction = String(actor.jurisdiction || '').trim();
  if (
    actorJurisdiction &&
    actorJurisdiction !== '*' &&
    targetJurisdiction &&
    !String(targetJurisdiction).toLowerCase().includes(actorJurisdiction.toLowerCase())
  ) {
    return { allowed: false, reason: 'jurisdiction_mismatch' };
  }
  return { allowed: true };
}

export function getSchemeProvenance(schemeId) {
  const found = SCHOLARSHIP_DIRECTORY.find((s) => s.id === schemeId);
  if (!found) {
    return {
      schemeId,
      name: 'Other / Unverified Scholarship Scheme',
      jurisdiction: 'Unverified',
      portalUrl: null,
      sourceUrl: null,
      effectiveDate: null,
      lastVerifiedAt: null,
      isVerifiedRule: false
    };
  }
  return {
    schemeId: found.id,
    name: found.name,
    administeringBody: found.administeringBody,
    jurisdiction: found.jurisdiction,
    portalName: found.applicationPortal?.name || 'Official Portal',
    portalUrl: safeHttpUrl(found.applicationPortal?.url || ''),
    sourceUrl: safeHttpUrl(found.guidelineSourceUrl || ''),
    effectiveDate: found.verificationDate,
    lastVerifiedAt: found.verificationDate ? `${found.verificationDate}T00:00:00Z` : null,
    isVerifiedRule: true
  };
}

export function evaluateStageDelay(stageId, stageDate, nowMs = Date.now()) {
  const stage = DISBURSEMENT_STAGES.find((s) => s.id === stageId) || DISBURSEMENT_STAGES[0];
  const parsedMs = new Date(stageDate).getTime();
  const elapsedDays = Number.isFinite(parsedMs)
    ? Math.max(0, Math.floor((nowMs - parsedMs) / (24 * 60 * 60 * 1000)))
    : 0;
  const isDelayed = stage.expectedMaxDays > 0 && elapsedDays > stage.expectedMaxDays;
  const overdueDays = isDelayed ? elapsedDays - stage.expectedMaxDays : 0;

  return {
    stageId: stage.id,
    stageLabel: stage.label,
    expectedMaxDays: stage.expectedMaxDays,
    elapsedDays,
    isDelayed,
    overdueDays,
    escalationTarget: stage.escalationTarget
  };
}

export class ScholarshipDelayTrackerService {
  constructor({ seed = true } = {}) {
    this.schemeSlaOverrides = new Map();
    this.timelineEntries = seed
      ? [
          {
            entryId: 'sch_trk_seed_1',
            schemeId: 'sch_post_matric_sc_st',
            stageId: 'institute_verified',
            stageDate: new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
            maskedReferenceNo: 'NSP-2026-XXXX-419',
            evidenceRef: 'local-ref:nsp-bonafide-receipt',
            notes: 'Institute verified application; awaiting District Nodal sanction.',
            verificationStatus: 'unverified_user_entered',
            isOfficialRecord: false
          }
        ]
      : [];
    this.auditLog = [];
  }

  recordStageEntry({
    schemeId = 'sch_post_matric_sc_st',
    stageId = 'application_submitted',
    stageDate,
    maskedReferenceNo,
    evidenceRef = '',
    notes = ''
  }) {
    if (!stageDate || !maskedReferenceNo) {
      throw new Error('stageDate and maskedReferenceNo are required.');
    }
    if (hasForbiddenScholarshipPII({ maskedReferenceNo, evidenceRef, notes })) {
      throw new Error('Rejected: entries must not contain Aadhaar, PAN, bank account/IFSC, phone, email, OTP, or biometrics.');
    }
    let safeEvidence = null;
    if (evidenceRef) {
      safeEvidence = safeHttpUrl(evidenceRef) || (String(evidenceRef).startsWith('local-ref:') ? String(evidenceRef).slice(0, 80) : null);
      if (!safeEvidence) {
        throw new Error('Invalid evidenceRef: use local-ref:<id> or an http/https URL.');
      }
    }

    const entry = {
      entryId: `sch_trk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      schemeId,
      stageId,
      stageDate: String(stageDate).slice(0, 10),
      maskedReferenceNo: String(maskedReferenceNo).slice(0, 40),
      evidenceRef: safeEvidence,
      notes: String(notes || '').slice(0, 200),
      verificationStatus: 'unverified_user_entered',
      isOfficialRecord: false,
      createdAt: new Date().toISOString()
    };

    this.timelineEntries.unshift(entry);
    return {
      ...entry,
      delayEvaluation: evaluateStageDelay(entry.stageId, entry.stageDate)
    };
  }

  prepareEscalationDraft({ entryId, schemeId, stageId, stageDate, maskedReferenceNo }) {
    const entry = entryId ? this.timelineEntries.find((e) => e.entryId === entryId) : null;
    const resolvedSchemeId = entry?.schemeId || schemeId || 'sch_post_matric_sc_st';
    const resolvedStageId = entry?.stageId || stageId || 'institute_verified';
    const resolvedDate = entry?.stageDate || stageDate || new Date().toISOString().slice(0, 10);
    const resolvedRef = entry?.maskedReferenceNo || maskedReferenceNo || 'NSP-XXXX-0000';

    const scheme = getSchemeProvenance(resolvedSchemeId);
    const delay = evaluateStageDelay(resolvedStageId, resolvedDate);

    return {
      draftId: `sch_esc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      scheme,
      delay,
      recipient: delay.escalationTarget || 'Scholarship Nodal Officer',
      subject: `Follow-up Representation: ${scheme.name} (Ref: ${resolvedRef})`,
      body: `Respected ${delay.escalationTarget || 'Nodal Officer'}, my scholarship application (Ref: ${resolvedRef}) under ${scheme.name} has been at stage "${delay.stageLabel}" since ${resolvedDate} (${delay.elapsedDays} days elapsed; published stage timeline: ${delay.expectedMaxDays} days). Kindly review and expedite verification/disbursal. Note: Status dates are applicant-recorded and subject to official portal verification.`,
      officialPortalUrl: scheme.portalUrl || 'https://scholarships.gov.in'
    };
  }

  publishOfficialSlaUpdate({ schemeId, stageId, expectedMaxDays, sourceUrl, actor }) {
    const scheme = getSchemeProvenance(schemeId);
    const auth = authorizeScholarshipOfficer(actor, scheme.jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized SLA update: ${auth.reason}`);
    }
    const safeUrl = safeHttpUrl(sourceUrl);
    if (!safeUrl) {
      throw new Error('Invalid sourceUrl: only http/https official URLs are permitted.');
    }
    const days = Number(expectedMaxDays);
    if (!Number.isFinite(days) || days < 1 || days > 365) {
      throw new Error('expectedMaxDays must be between 1 and 365.');
    }
    const nowIso = new Date().toISOString();
    this.schemeSlaOverrides.set(`${schemeId}:${stageId}`, {
      schemeId,
      stageId,
      expectedMaxDays: days,
      sourceUrl: safeUrl,
      updatedAt: nowIso
    });
    this.auditLog.unshift({
      auditId: `scha_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'scholarship_sla_updated',
      schemeId,
      stageId,
      expectedMaxDays: days,
      actorRole: actor.role,
      timestamp: nowIso
    });
    return this.schemeSlaOverrides.get(`${schemeId}:${stageId}`);
  }

  getDashboardData(nowMs = Date.now()) {
    return {
      schemes: SCHOLARSHIP_DIRECTORY.map((s) => getSchemeProvenance(s.id)),
      stages: DISBURSEMENT_STAGES,
      timelineEntries: this.timelineEntries.map((e) => ({
        ...e,
        delayEvaluation: evaluateStageDelay(e.stageId, e.stageDate, nowMs)
      }))
    };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const scholarshipDelayTrackerService = new ScholarshipDelayTrackerService({ seed: true });
