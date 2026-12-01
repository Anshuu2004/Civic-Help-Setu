/**
 * udidJourneyNavigatorService.js
 *
 * Disability Certificate and UDID Journey Navigator (#1403)
 *
 * - Jurisdiction-aware guidance for UDID application, medical board assessment
 *   appointments, correction, renewal, and appeal preparation
 * - Appointment checklist, privacy-safe status diary, and correction workflow
 * - Explicit no-diagnosis and no-eligibility-inference guarantee
 * - Rejects Aadhaar, PAN, phone, email, OTP, passwords, and biometrics
 * - Role/jurisdiction authorization & append-only audit log for rule updates
 */

import { safeHttpUrl } from '../utils/safeContent.js';

export const NO_DIAGNOSIS_DISCLAIMER =
  'No Diagnosis or Eligibility Inference: Civic Help Setu does not diagnose medical conditions or infer disability percentage/eligibility. Only a notified Medical Board under the RPwD Act, 2016 can conduct clinical assessment and issue certification.';

export const UDID_JOURNEY_STAGES = [
  {
    id: 'new_application',
    label: 'New UDID & Disability Certificate Application',
    steps: [
      'Register on the official Swavlamban UDID portal (swavlambancard.gov.in) or nearest District Social Welfare / CSC desk.',
      'Upload a recent photograph, proof of identity (non-Aadhaar options such as Passport, Voter ID, or Ration Card are accepted), and proof of address.',
      'Select your District Medical Authority / Assessment Hospital and note your Enrollment Number.'
    ],
    appointmentChecklist: [
      'Printed UDID Enrollment / Application Slip',
      'Two passport-size photographs',
      'Identity and address proof originals for verification',
      'Existing hospital treatment/specialist summary (carry in person; do not upload sensitive clinical records here)'
    ]
  },
  {
    id: 'assessment_appointment',
    label: 'Medical Board Assessment Appointment',
    steps: [
      'Check SMS/portal notification for assigned Medical Board date and District Hospital room/OPD.',
      'Report to the Medical Board counter with original identity proof and Enrollment Slip.',
      'Collect acknowledgment of assessment completion from the hospital desk.'
    ],
    appointmentChecklist: [
      'Appointment call letter / portal status printout',
      'Original photo ID (non-Aadhaar accepted)',
      'Relevant specialist notes or prior hospital discharge summaries (carried physically)'
    ]
  },
  {
    id: 'correction_request',
    label: 'UDID / Certificate Detail Correction',
    steps: [
      'Log in to swavlambancard.gov.in and choose "Update Personal Profile" or "Surrender / Correction".',
      'Submit supporting documentary proof for spelling, address, or demographic correction.',
      'Track CMO / District Welfare Officer approval status.'
    ],
    appointmentChecklist: [
      'Existing UDID card / Disability Certificate copy',
      'Documentary proof of corrected detail (e.g. Voter ID, Passport, or Municipal certificate)'
    ]
  },
  {
    id: 'renewal',
    label: 'Temporary Certificate Renewal',
    steps: [
      'Apply for renewal on the Swavlamban portal before the temporary certificate expiry date.',
      'Attend scheduled re-assessment before the notified Medical Board.'
    ],
    appointmentChecklist: [
      'Expiring Temporary Disability Certificate & UDID card',
      'Recent follow-up clinical notes carried in person for the Medical Board'
    ]
  },
  {
    id: 'appeal_preparation',
    label: 'Re-Assessment / Appellate Board Preparation',
    steps: [
      'If aggrieved by assessment outcome, file an appeal before the State Appellate Medical Authority / State Commissioner for Persons with Disabilities under RPwD Rules.',
      'Attach copy of the impugned assessment order and request review by a higher Medical Board.'
    ],
    appointmentChecklist: [
      'Copy of original UDID application and impugned assessment certificate/rejection note',
      'Written appeal memorandum stating procedural or factual grounds (avoid uploading sensitive medical files online)'
    ]
  }
];

export const UDID_JURISDICTIONS = {
  'IN-CENTRAL': {
    jurisdictionId: 'IN-CENTRAL',
    jurisdiction: 'All India (DEPwD / Swavlamban Portal)',
    authorityName: 'Department of Empowerment of Persons with Disabilities (DEPwD)',
    sourceUrl: 'https://www.swavlambancard.gov.in',
    guidelinesUrl: 'https://depwd.gov.in',
    effectiveDate: '2017-06-15',
    lastVerifiedAt: '2026-11-22T09:00:00Z',
    isVerifiedRule: true
  },
  'IN-DL': {
    jurisdictionId: 'IN-DL',
    jurisdiction: 'Delhi (Notified District Medical Boards)',
    authorityName: 'Department of Social Welfare, Govt. of NCT of Delhi',
    sourceUrl: 'https://www.swavlambancard.gov.in',
    guidelinesUrl: 'https://socialwelfare.delhi.gov.in',
    effectiveDate: '2023-01-01',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    isVerifiedRule: true
  },
  'IN-KA': {
    jurisdictionId: 'IN-KA',
    jurisdiction: 'Karnataka (District Hospitals & Seva Sindhu)',
    authorityName: 'Department for Empowerment of Differently Abled & Senior Citizens, Karnataka',
    sourceUrl: 'https://www.swavlambancard.gov.in',
    guidelinesUrl: 'https://dwdsc.karnataka.gov.in',
    effectiveDate: '2023-04-01',
    lastVerifiedAt: '2026-11-15T11:00:00Z',
    isVerifiedRule: true
  },
  'IN-UNVERIFIED': {
    jurisdictionId: 'IN-UNVERIFIED',
    jurisdiction: 'Other / Unverified State Medical Board',
    authorityName: 'Local District Chief Medical Officer (CMO) — Unverified',
    sourceUrl: null,
    guidelinesUrl: null,
    effectiveDate: null,
    lastVerifiedAt: null,
    isVerifiedRule: false
  }
};

export const ALLOWED_UDID_ADMINS = ['medical_board_admin', 'depwd_coordinator', 'operator', 'admin', 'reviewer'];

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;

export function hasForbiddenUdidPII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return (
    AADHAAR_RE.test(str) ||
    PAN_RE.test(str) ||
    PHONE_RE.test(str) ||
    EMAIL_RE.test(str) ||
    SENSITIVE_RE.test(str)
  );
}

export function authorizeUdidAdmin(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_UDID_ADMINS.includes(role)) {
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

export function getUdidJourneyGuide(stageId = 'new_application', jurisdictionId = 'IN-CENTRAL') {
  const stage = UDID_JOURNEY_STAGES.find((s) => s.id === stageId) || UDID_JOURNEY_STAGES[0];
  const jurisdiction = UDID_JURISDICTIONS[jurisdictionId] || UDID_JURISDICTIONS['IN-UNVERIFIED'];
  return {
    stage,
    jurisdiction,
    noDiagnosisDisclaimer: NO_DIAGNOSIS_DISCLAIMER
  };
}

export class UdidJourneyNavigatorService {
  constructor({ seed = true } = {}) {
    this.jurisdictions = { ...UDID_JURISDICTIONS };
    this.diaryEntries = seed
      ? [
          {
            entryId: 'ud_seed_1',
            stageId: 'assessment_appointment',
            jurisdictionId: 'IN-DL',
            milestoneDate: '2026-11-28',
            status: 'appointment_scheduled',
            documentRef: 'local-ref:udid-enrollment-slip',
            notes: 'District Hospital Medical Board slot confirmed.',
            recordCategory: 'citizen_status_diary'
          }
        ]
      : [];
    this.correctionRequests = [];
    this.auditLog = [];
  }

  addDiaryEntry({ stageId = 'new_application', jurisdictionId = 'IN-CENTRAL', milestoneDate, status = 'in_progress', documentRef = '', notes = '' }) {
    if (!milestoneDate) {
      throw new Error('milestoneDate is required.');
    }
    if (hasForbiddenUdidPII({ stageId, jurisdictionId, documentRef, notes })) {
      throw new Error('Rejected: diary entries must not contain Aadhaar, PAN, phone, email, OTP, or biometrics.');
    }
    let safeRef = null;
    if (documentRef) {
      safeRef = safeHttpUrl(documentRef) || (String(documentRef).startsWith('local-ref:') ? String(documentRef).slice(0, 80) : null);
      if (!safeRef) {
        throw new Error('Invalid documentRef: use local-ref:<id> or an http/https URL.');
      }
    }
    const entry = {
      entryId: `ud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      stageId,
      jurisdictionId,
      milestoneDate: String(milestoneDate).slice(0, 10),
      status: String(status).slice(0, 40),
      documentRef: safeRef,
      notes: String(notes || '').slice(0, 200),
      recordCategory: 'citizen_status_diary'
    };
    this.diaryEntries.unshift(entry);
    return { ...entry };
  }

  prepareCorrectionDraft({ maskedUdidRef = 'UDID-XXXX-0000', correctionType = 'spelling', summary }) {
    if (!summary || String(summary).trim().length < 10) {
      throw new Error('summary (min 10 characters) is required.');
    }
    if (hasForbiddenUdidPII({ maskedUdidRef, summary })) {
      throw new Error('Rejected: correction draft must not contain Aadhaar, PAN, phone, email, OTP, or biometrics.');
    }
    const draft = {
      draftId: `udc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      maskedUdidRef: String(maskedUdidRef).slice(0, 40),
      correctionType,
      summary: String(summary).slice(0, 240),
      officialPortalUrl: 'https://www.swavlambancard.gov.in',
      noDiagnosisDisclaimer: NO_DIAGNOSIS_DISCLAIMER,
      createdAt: new Date().toISOString()
    };
    this.correctionRequests.unshift(draft);
    return draft;
  }

  updateJurisdictionRule({ jurisdictionId, jurisdiction, authorityName, sourceUrl, guidelinesUrl, effectiveDate, actor }) {
    const existing = this.jurisdictions[jurisdictionId];
    const auth = authorizeUdidAdmin(actor, jurisdiction || existing?.jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized UDID rule update: ${auth.reason}`);
    }
    const safeSource = safeHttpUrl(sourceUrl);
    if (!safeSource) {
      throw new Error('Invalid sourceUrl: only http/https official URLs are permitted.');
    }
    const safeGuidelines = guidelinesUrl ? safeHttpUrl(guidelinesUrl) : safeSource;
    if (!safeGuidelines) {
      throw new Error('Invalid guidelinesUrl: only http/https official URLs are permitted.');
    }
    const nowIso = new Date().toISOString();
    this.jurisdictions[jurisdictionId] = {
      ...(existing || UDID_JURISDICTIONS['IN-UNVERIFIED']),
      jurisdictionId,
      jurisdiction: jurisdiction || existing?.jurisdiction || 'Unverified',
      authorityName: authorityName || existing?.authorityName || 'District Medical Authority',
      sourceUrl: safeSource,
      guidelinesUrl: safeGuidelines,
      effectiveDate: effectiveDate || nowIso.slice(0, 10),
      lastVerifiedAt: nowIso,
      isVerifiedRule: true
    };
    this.auditLog.unshift({
      auditId: `uda_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'udid_jurisdiction_rule_updated',
      jurisdictionId,
      actorRole: actor.role,
      timestamp: nowIso
    });
    return { ...this.jurisdictions[jurisdictionId] };
  }

  getDashboardData(stageId = 'new_application', jurisdictionId = 'IN-CENTRAL') {
    return {
      ...getUdidJourneyGuide(stageId, jurisdictionId),
      stages: UDID_JOURNEY_STAGES,
      jurisdictions: Object.values(this.jurisdictions),
      diaryEntries: this.diaryEntries.map((d) => ({ ...d }))
    };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const udidJourneyNavigatorService = new UdidJourneyNavigatorService({ seed: true });
