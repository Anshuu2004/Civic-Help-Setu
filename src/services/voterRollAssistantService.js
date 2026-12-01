/**
 * voterRollAssistantService.js
 *
 * Voter Roll Inclusion and Electoral Detail Correction Assistant (#1405)
 *
 * - Guided ECI form selection (Form 6, Form 6A, Form 7, Form 8) based on resident task
 * - Document checklists & BLO/ERO official lookup provenance
 * - Clear separation between Civic Help Setu guidance and official ECI submission
 * - Privacy-preserving application reference tracker (rejects Aadhaar, OTP, biometrics)
 * - Role/jurisdiction authorization & append-only audit log for rule/contact updates
 */

import { safeHttpUrl } from '../utils/safeContent.js';

export const ELECTORAL_TASKS = [
  { id: 'new_inclusion', label: 'New Voter Registration / First-Time Inclusion' },
  { id: 'nri_inclusion', label: 'Overseas (NRI) Elector Registration' },
  { id: 'address_shift', label: 'Shifting of Residence (Same or Different Constituency)' },
  { id: 'detail_correction', label: 'Correction of Name, Age, Gender, Photo, or Relative Details' },
  { id: 'epic_replacement', label: 'Replacement of Lost/Damaged EPIC Card' },
  { id: 'deletion_objection', label: 'Objection to Inclusion / Request for Deletion' }
];

export const ECI_FORMS_CATALOG = {
  FORM_6: {
    formCode: 'Form 6',
    title: 'Application for Inclusion of Name in Electoral Roll (New Voter)',
    tasks: ['new_inclusion'],
    documentChecklist: [
      'Recent passport-size colour photograph',
      'Proof of Age (Birth certificate, Class 10/12 marksheet, Indian Passport, or PAN — avoid Aadhaar unless voluntarily used per ECI rules)',
      'Proof of Ordinary Residence (Utility bill, bank passbook, rent agreement, or Indian Passport)'
    ],
    officialSubmissionUrl: 'https://voters.eci.gov.in',
    sourceUrl: 'https://www.eci.gov.in/voter-registration',
    jurisdiction: 'All India (Election Commission of India)',
    effectiveDate: '2022-08-01',
    lastVerifiedAt: '2026-11-22T09:00:00Z',
    isVerifiedRule: true
  },
  FORM_6A: {
    formCode: 'Form 6A',
    title: 'Application for Inclusion of Name in Electoral Roll by Overseas Elector',
    tasks: ['nri_inclusion'],
    documentChecklist: [
      'Self-attested copy of Indian Passport pages showing photograph, personal particulars, and valid visa',
      'Recent passport-size colour photograph'
    ],
    officialSubmissionUrl: 'https://voters.eci.gov.in',
    sourceUrl: 'https://www.eci.gov.in/overseas-electors',
    jurisdiction: 'All India (Election Commission of India)',
    effectiveDate: '2022-08-01',
    lastVerifiedAt: '2026-11-22T09:00:00Z',
    isVerifiedRule: true
  },
  FORM_7: {
    formCode: 'Form 7',
    title: 'Application for Objection to Inclusion / Deletion of Name in Existing Roll',
    tasks: ['deletion_objection'],
    documentChecklist: [
      'EPIC number of applicant and details of entry objected/requested for deletion',
      'Supporting evidence (death certificate in case of deceased elector, or shifting proof)'
    ],
    officialSubmissionUrl: 'https://voters.eci.gov.in',
    sourceUrl: 'https://www.eci.gov.in/voter-registration',
    jurisdiction: 'All India (Election Commission of India)',
    effectiveDate: '2022-08-01',
    lastVerifiedAt: '2026-11-22T09:00:00Z',
    isVerifiedRule: true
  },
  FORM_8: {
    formCode: 'Form 8',
    title: 'Application for Shifting of Residence, Correction of Entries, Replacement EPIC, or PwD Marking',
    tasks: ['address_shift', 'detail_correction', 'epic_replacement'],
    documentChecklist: [
      'Existing EPIC details (do not share publicly)',
      'For address shift: Proof of new ordinary residence',
      'For detail correction: Official supporting document (Passport, Birth Certificate, Gazette, or School Certificate)',
      'For lost EPIC replacement: Copy of police/general diary report (where applicable)'
    ],
    officialSubmissionUrl: 'https://voters.eci.gov.in',
    sourceUrl: 'https://www.eci.gov.in/voter-registration',
    jurisdiction: 'All India (Election Commission of India)',
    effectiveDate: '2022-08-01',
    lastVerifiedAt: '2026-11-22T09:00:00Z',
    isVerifiedRule: true
  }
};

export const BLO_ERO_SOURCES = [
  {
    sourceId: 'eci-national-portal',
    jurisdiction: 'All India (ECI)',
    authorityName: 'Election Commission of India — Voters’ Service Portal & Helpline 1950',
    lookupUrl: 'https://voters.eci.gov.in',
    electoralSearchUrl: 'https://electoralsearch.eci.gov.in',
    helpline: '1950 (Toll-Free)',
    effectiveDate: '2022-08-01',
    lastVerifiedAt: '2026-11-22T09:00:00Z',
    isVerifiedSource: true,
    notes: 'Use "Know Your BLO / ERO" on voters.eci.gov.in by selecting State, District, and Assembly Constituency.'
  },
  {
    sourceId: 'ceo-delhi',
    jurisdiction: 'Delhi',
    authorityName: 'Chief Electoral Officer (CEO) Delhi — ERO & BLO Directory',
    lookupUrl: 'https://ceodelhi.gov.in',
    electoralSearchUrl: 'https://electoralsearch.eci.gov.in',
    helpline: '1950',
    effectiveDate: '2024-01-01',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    isVerifiedSource: true,
    notes: 'District Election Officer and ERO contact tables published per Assembly Constituency.'
  },
  {
    sourceId: 'ceo-karnataka',
    jurisdiction: 'Karnataka',
    authorityName: 'Chief Electoral Officer (CEO) Karnataka — ERO & BLO Directory',
    lookupUrl: 'https://ceo.karnataka.gov.in',
    electoralSearchUrl: 'https://electoralsearch.eci.gov.in',
    helpline: '1950',
    effectiveDate: '2024-01-01',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    isVerifiedSource: true,
    notes: 'Includes Bengaluru BBMP and district ERO/AERO contact lists.'
  }
];

export const TRACKER_STATUSES = [
  'submitted_on_eci',
  'blo_verification_pending',
  'ero_hearing_scheduled',
  'accepted_on_roll',
  'rejected'
];

export const ALLOWED_ELECTORAL_ADMINS = ['ero_officer', 'blo_coordinator', 'operator', 'admin', 'reviewer'];

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;

export function hasForbiddenElectoralPII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return (
    AADHAAR_RE.test(str) ||
    PAN_RE.test(str) ||
    PHONE_RE.test(str) ||
    EMAIL_RE.test(str) ||
    SENSITIVE_RE.test(str)
  );
}

export function authorizeElectoralAdmin(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_ELECTORAL_ADMINS.includes(role)) {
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

export function recommendElectoralForm(taskId) {
  const matched = Object.values(ECI_FORMS_CATALOG).find((f) => f.tasks.includes(taskId));
  if (!matched) {
    return {
      isVerifiedRule: false,
      formCode: 'Unverified',
      title: 'Unverified electoral task — consult official ECI portal',
      documentChecklist: [],
      officialSubmissionUrl: 'https://voters.eci.gov.in',
      guidanceDisclaimer: 'Guidance Only: Official form submission must be completed on voters.eci.gov.in or via your BLO.'
    };
  }
  return {
    ...matched,
    guidanceDisclaimer: 'Guidance Only: Civic Help Setu helps you select the right ECI form and track your reference locally. Official submission must be completed on voters.eci.gov.in or via your BLO.'
  };
}

export class VoterRollAssistantService {
  constructor({ seed = true } = {}) {
    this.bloSources = BLO_ERO_SOURCES.map((s) => ({ ...s }));
    this.trackedApplications = seed
      ? [
          {
            trackerId: 'trk_seed_1',
            eciReferenceNo: 'S12026004819',
            formCode: 'Form 8',
            taskId: 'address_shift',
            state: 'Delhi',
            status: 'blo_verification_pending',
            submittedDate: '2026-11-24',
            notes: 'Shifted residence within South Delhi AC; awaiting BLO field check.',
            recordCategory: 'citizen_tracked_reference'
          }
        ]
      : [];
    this.auditLog = [];
  }

  trackApplication({ eciReferenceNo, formCode = 'Form 6', taskId = 'new_inclusion', state = 'All India', status = 'submitted_on_eci', submittedDate, notes = '' }) {
    const ref = String(eciReferenceNo || '').trim();
    if (ref.length < 6 || ref.length > 32) {
      throw new Error('eciReferenceNo must be between 6 and 32 characters.');
    }
    if (!TRACKER_STATUSES.includes(status)) {
      throw new Error('Invalid tracker status.');
    }
    if (hasForbiddenElectoralPII({ eciReferenceNo: ref, notes, state })) {
      throw new Error('Rejected: tracker must not contain Aadhaar, PAN, phone, email, OTP, or biometrics.');
    }

    const existing = this.trackedApplications.find((t) => t.eciReferenceNo === ref);
    const nowIso = new Date().toISOString();
    if (existing) {
      existing.status = status;
      if (notes) existing.notes = String(notes).slice(0, 200);
      existing.updatedAt = nowIso;
      return { updated: true, application: { ...existing } };
    }

    const record = {
      trackerId: `trk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      eciReferenceNo: ref,
      formCode,
      taskId,
      state,
      status,
      submittedDate: submittedDate || nowIso.slice(0, 10),
      notes: String(notes || '').slice(0, 200),
      recordCategory: 'citizen_tracked_reference',
      updatedAt: nowIso
    };
    this.trackedApplications.unshift(record);
    return { updated: false, application: { ...record } };
  }

  upsertBloSource({ sourceId, jurisdiction, authorityName, lookupUrl, helpline = '1950', effectiveDate, notes = '', actor }) {
    const auth = authorizeElectoralAdmin(actor, jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized BLO/ERO source update: ${auth.reason}`);
    }
    const safeUrl = safeHttpUrl(lookupUrl);
    if (!safeUrl) {
      throw new Error('Invalid lookupUrl: only http/https official URLs are permitted.');
    }
    if (hasForbiddenElectoralPII({ jurisdiction, authorityName, notes })) {
      throw new Error('Rejected: source record contains forbidden PII.');
    }
    const nowIso = new Date().toISOString();
    const record = {
      sourceId: sourceId || `ceo_${Date.now()}`,
      jurisdiction,
      authorityName,
      lookupUrl: safeUrl,
      electoralSearchUrl: 'https://electoralsearch.eci.gov.in',
      helpline,
      effectiveDate: effectiveDate || nowIso.slice(0, 10),
      lastVerifiedAt: nowIso,
      isVerifiedSource: true,
      notes: String(notes || '').slice(0, 200)
    };
    const idx = this.bloSources.findIndex((s) => s.sourceId === record.sourceId);
    if (idx >= 0) this.bloSources[idx] = record;
    else this.bloSources.unshift(record);

    this.auditLog.unshift({
      auditId: `vra_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'blo_source_updated',
      sourceId: record.sourceId,
      jurisdiction,
      actorRole: actor.role,
      timestamp: nowIso
    });
    return { ...record };
  }

  getDashboardData() {
    return {
      tasks: ELECTORAL_TASKS,
      forms: Object.values(ECI_FORMS_CATALOG),
      bloSources: this.bloSources.map((s) => ({ ...s })),
      trackedApplications: this.trackedApplications.map((t) => ({ ...t }))
    };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const voterRollAssistantService = new VoterRollAssistantService({ seed: true });
