/**
 * birthDeathCorrectionCaseService.js
 *
 * Birth and Death Record Correction Case Builder (#1404)
 *
 * - Reuses DELAYED_REGISTRATION_TIERS & UP_REGISTRATION_AUTHORITIES from
 *   upBirthDeathRegistrationService.js
 * - Classifies correction categories (spelling, parent details, date/place, delayed registration)
 * - Identifies competent registrar & official affidavit/fee source links where verified
 * - Preserves chronology, generates printable application packet + legal-review disclaimer
 * - Enforces zero-PII (no Aadhaar, PAN, OTP, biometrics), role/jurisdiction auth, and audit log
 */

import {
  DELAYED_REGISTRATION_TIERS,
  UP_REGISTRATION_AUTHORITIES
} from './upBirthDeathRegistrationService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const CORRECTION_CATEGORIES = [
  {
    id: 'clerical_spelling',
    label: 'Clerical / Spelling Error (Name or Typo)',
    statutoryBasis: 'Section 15 of RBD Act, 1969 & State Rule 11',
    requiresMagistrateOrder: false,
    evidenceChecklist: [
      'Original Birth or Death Certificate (or certified extract)',
      'Hospital birth/discharge slip or medical record supporting correct spelling',
      'Two credible witness declarations / self-affidavit before Notary (where required by local registrar)'
    ]
  },
  {
    id: 'parent_details',
    label: 'Parent Name / Particulars Correction',
    statutoryBasis: 'Section 15 of RBD Act, 1969',
    requiresMagistrateOrder: false,
    evidenceChecklist: [
      'Existing Birth Certificate copy',
      'Parents’ official photo ID / Passport / School Leaving Certificate (avoid sharing Aadhaar publicly)',
      'Hospital delivery register extract or Gazette notification (for post-registration name change)'
    ]
  },
  {
    id: 'date_or_place',
    label: 'Date or Place of Event Correction',
    statutoryBasis: 'Section 15 of RBD Act, 1969 (Substantive Entry)',
    requiresMagistrateOrder: true,
    evidenceChecklist: [
      'Hospital admission & discharge summary showing exact date/time and facility',
      'Municipal / Panchayat birth/death register extract',
      'Sworn affidavit explaining discrepancy (SDM/Magistrate verification may be required)'
    ]
  },
  {
    id: 'delayed_registration',
    label: 'Delayed Registration (> 21 Days / > 1 Year)',
    statutoryBasis: 'Section 13 of RBD Act, 1969',
    requiresMagistrateOrder: true,
    evidenceChecklist: [
      'Non-Availability Certificate (NAC / Form 10) from local Registrar',
      'Notarized affidavit stating reason for delay',
      'School TC / immunization card (birth) or cremation/burial receipt (death)',
      'SDM / First-Class Magistrate order (if delay exceeds 1 year)'
    ]
  }
];

export const COMPETENT_REGISTRARS = {
  CRS_NATIONAL_URBAN: {
    registrarId: 'CRS_NATIONAL_URBAN',
    jurisdiction: 'Municipal / Urban Local Body (All India CRS)',
    registrarTitle: 'Registrar of Births & Deaths (Municipal Corporation / Nagar Palika Health Officer)',
    higherAuthority: 'District Registrar (CMO / District Statistical Officer)',
    sourceUrl: 'https://dc.crsorgi.gov.in',
    affidavitAndFeeSourceUrl: 'https://crsorgi.gov.in',
    effectiveDate: '2023-10-01',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
    isVerifiedRule: true
  },
  UP_RURAL_PANCHAYAT: {
    registrarId: 'UP_RURAL_PANCHAYAT',
    jurisdiction: 'Uttar Pradesh — Rural Gram Panchayat',
    registrarTitle: UP_REGISTRATION_AUTHORITIES.RURAL.registrar,
    higherAuthority: UP_REGISTRATION_AUTHORITIES.RURAL.higherAuthority,
    sourceUrl: 'https://dc.crsorgi.gov.in',
    affidavitAndFeeSourceUrl: 'https://up.gov.in',
    effectiveDate: '2002-01-01',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    isVerifiedRule: true
  },
  HOSPITAL_INSTITUTIONAL: {
    registrarId: 'HOSPITAL_INSTITUTIONAL',
    jurisdiction: 'Institutional (Government / Approved Hospital)',
    registrarTitle: UP_REGISTRATION_AUTHORITIES.INSTITUTIONAL.registrar,
    higherAuthority: UP_REGISTRATION_AUTHORITIES.INSTITUTIONAL.higherAuthority,
    sourceUrl: 'https://dc.crsorgi.gov.in',
    affidavitAndFeeSourceUrl: 'https://crsorgi.gov.in',
    effectiveDate: '2023-10-01',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
    isVerifiedRule: true
  },
  UNVERIFIED_LOCAL: {
    registrarId: 'UNVERIFIED_LOCAL',
    jurisdiction: 'Other / Unverified Local Jurisdiction',
    registrarTitle: 'Local Registrar of Births & Deaths (Unverified)',
    higherAuthority: 'District Registrar / SDM (Unverified)',
    sourceUrl: null,
    affidavitAndFeeSourceUrl: null,
    effectiveDate: null,
    lastVerifiedAt: null,
    isVerifiedRule: false
  }
};

export const ALLOWED_REGISTRAR_ADMINS = ['registrar_officer', 'sdm_clerk', 'operator', 'admin', 'reviewer'];

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/g;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;

export function hasForbiddenCivilRecordPII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return AADHAAR_RE.test(str) || PAN_RE.test(str) || SENSITIVE_RE.test(str);
}

export function redactContactPII(text) {
  return String(text || '')
    .replace(PHONE_RE, '[redacted-phone]')
    .replace(EMAIL_RE, '[redacted-email]');
}

export function authorizeRegistrarAdmin(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_REGISTRAR_ADMINS.includes(role)) {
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

export function resolveDelayTier(delayDays = 0) {
  const days = Math.max(0, Number(delayDays) || 0);
  if (days <= DELAYED_REGISTRATION_TIERS.ON_TIME.maxDays) return DELAYED_REGISTRATION_TIERS.ON_TIME;
  if (days <= DELAYED_REGISTRATION_TIERS.DELAYED_21_TO_30_DAYS.maxDays) {
    return DELAYED_REGISTRATION_TIERS.DELAYED_21_TO_30_DAYS;
  }
  if (days <= DELAYED_REGISTRATION_TIERS.DELAYED_30_TO_365_DAYS.maxDays) {
    return DELAYED_REGISTRATION_TIERS.DELAYED_30_TO_365_DAYS;
  }
  return DELAYED_REGISTRATION_TIERS.DELAYED_OVER_1_YEAR;
}

export function buildCorrectionCasePacket({
  recordType = 'birth',
  categoryId = 'clerical_spelling',
  registrarId = 'CRS_NATIONAL_URBAN',
  delayDays = 0,
  maskedRegistrationNo = 'REG-XXXX-0000',
  requestedChangeSummary = '',
  chronology = []
}) {
  if (!['birth', 'death'].includes(recordType)) {
    throw new Error('recordType must be "birth" or "death".');
  }
  if (!requestedChangeSummary || String(requestedChangeSummary).trim().length < 10) {
    throw new Error('requestedChangeSummary (min 10 characters) is required.');
  }
  if (hasForbiddenCivilRecordPII({ maskedRegistrationNo, requestedChangeSummary, chronology })) {
    throw new Error('Rejected: case packet must not contain Aadhaar, PAN, OTP, or biometric data.');
  }

  const category = CORRECTION_CATEGORIES.find((c) => c.id === categoryId) || CORRECTION_CATEGORIES[0];
  const registrar = COMPETENT_REGISTRARS[registrarId] || COMPETENT_REGISTRARS.UNVERIFIED_LOCAL;
  const delayTier = categoryId === 'delayed_registration' ? resolveDelayTier(delayDays) : null;

  const sortedChronology = [...chronology]
    .filter((item) => item && item.date && item.event)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((item) => ({
      date: String(item.date).slice(0, 10),
      event: redactContactPII(String(item.event).slice(0, 160))
    }));

  const safeRegNo = redactContactPII(maskedRegistrationNo);
  const safeSummary = redactContactPII(requestedChangeSummary);

  return {
    caseId: `bdc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    generatedAt: new Date().toISOString(),
    recordType,
    classification: {
      categoryId: category.id,
      label: category.label,
      statutoryBasis: category.statutoryBasis,
      requiresMagistrateOrder: category.requiresMagistrateOrder,
      delayTier: delayTier ? delayTier.tier : null,
      statutoryFeeINR: delayTier ? delayTier.statutoryFeeINR : null
    },
    competentRegistrar: { ...registrar },
    evidenceChecklist: delayTier
      ? [...category.evidenceChecklist, ...delayTier.requirements]
      : [...category.evidenceChecklist],
    chronology: sortedChronology,
    printableApplicationDraft: `To the ${registrar.registrarTitle} (${registrar.jurisdiction}): Subject: Application for ${category.label} in ${recordType.toUpperCase()} record (Ref: ${safeRegNo}) under ${category.statutoryBasis}. Requested correction: ${safeSummary}.`,
    legalReviewDisclaimer: 'Guidance Only — Not Legal Advice. Confirm exact state rules, stamp/affidavit format, and prescribed fees with your competent Registrar or District Magistrate before filing.'
  };
}

export class BirthDeathCorrectionCaseService {
  constructor() {
    this.registrars = { ...COMPETENT_REGISTRARS };
    this.cases = [];
    this.auditLog = [];
  }

  listRegistrars() {
    return Object.values(this.registrars).map((r) => ({ ...r }));
  }

  createCase(params) {
    const packet = buildCorrectionCasePacket(params);
    this.cases.unshift(packet);
    return packet;
  }

  updateRegistrarSource({ registrarId, jurisdiction, registrarTitle, sourceUrl, affidavitAndFeeSourceUrl, effectiveDate, actor }) {
    const existing = this.registrars[registrarId];
    const auth = authorizeRegistrarAdmin(actor, jurisdiction || existing?.jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized registrar update: ${auth.reason}`);
    }
    const safeSource = safeHttpUrl(sourceUrl);
    if (!safeSource) {
      throw new Error('Invalid sourceUrl: only http/https official URLs are permitted.');
    }
    const safeFeeUrl = affidavitAndFeeSourceUrl ? safeHttpUrl(affidavitAndFeeSourceUrl) : safeSource;
    if (!safeFeeUrl) {
      throw new Error('Invalid affidavitAndFeeSourceUrl: only http/https URLs are permitted.');
    }
    const nowIso = new Date().toISOString();
    this.registrars[registrarId] = {
      ...(existing || COMPETENT_REGISTRARS.UNVERIFIED_LOCAL),
      registrarId,
      jurisdiction: jurisdiction || existing?.jurisdiction || 'Unverified',
      registrarTitle: registrarTitle || existing?.registrarTitle || 'Local Registrar',
      sourceUrl: safeSource,
      affidavitAndFeeSourceUrl: safeFeeUrl,
      effectiveDate: effectiveDate || nowIso.slice(0, 10),
      lastVerifiedAt: nowIso,
      isVerifiedRule: true
    };

    this.auditLog.unshift({
      auditId: `bda_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'registrar_source_updated',
      registrarId,
      jurisdiction: this.registrars[registrarId].jurisdiction,
      actorRole: actor.role,
      timestamp: nowIso
    });

    return { ...this.registrars[registrarId] };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const birthDeathCorrectionCaseService = new BirthDeathCorrectionCaseService();
