/**
 * Hand-off of a corrected government form to the existing service workflow (#2755).
 *
 * The form OCR review workflow does not invent what happens after a form is corrected. Each
 * form in src/data/formOcrGovernmentForms.js names an existing workflow of the app, and this
 * module feeds the corrected values to that workflow's own deterministic function:
 *
 *   certificate-readiness   CertificateReadinessService#evaluateCertificateReadiness (#1400):
 *                           the verified document list for the certificate type and state,
 *                           with the conditional documents that the form answers trigger.
 *   birth-death-correction  buildCorrectionCasePacket (#1404): correction category, competent
 *                           registrar, evidence checklist and a printable application draft.
 *
 * Output:
 *   { status: 'prepared' | 'needs_staff', code?, workflowId, route, serviceId, tracking,
 *     summary, detail }
 *   - `summary` holds no applicant values (rule ids, document lists, registrar titles). It is
 *     stored in clear so staff can see where the form went.
 *   - `detail` can hold applicant text (the printable draft). The caller stores it sealed,
 *     together with the values, and erases it with them.
 *   - `needs_staff` means the target workflow refused the input (for example a correction
 *     text that is too short). The submission is still accepted: the applicant is never
 *     silently rejected, and staff see the code and help.
 *
 * Pure and deterministic apart from the case packet's own id and timestamp.
 */
import { CERTIFICATE_JURISDICTIONS, CERTIFICATE_TYPES, CertificateReadinessService } from './certificateReadinessService.js';
import { COMPETENT_REGISTRARS, CORRECTION_CATEGORIES, buildCorrectionCasePacket, hasForbiddenCivilRecordPII } from './birthDeathCorrectionCaseService.js';
import { parseDate } from './formOcrCorrectionService.js';

export const HANDOFF_VERSION = 'form-ocr-handoff-1';

/** Catalogue service ids (src/data/services.js) for certificate types that have one. */
const CATALOGUE_SERVICE_IDS = Object.freeze({ income: 'income-certificate' });

const DAY_MS = 24 * 60 * 60 * 1000;

function ageInYears(isoDate, nowMs) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const now = new Date(nowMs);
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
  return age;
}

/** Last four characters, the rest replaced: the registration number is never kept in full. */
export function maskReference(value) {
  const text = String(value || '').replace(/\s+/g, '');
  if (!text) return '';
  if (text.length <= 4) return 'X'.repeat(text.length);
  return `${'X'.repeat(text.length - 4)}${text.slice(-4)}`;
}

function certificateHandoff(form, values, nowMs) {
  const certificateType = CERTIFICATE_TYPES.some((c) => c.id === values.certificateType) ? values.certificateType : null;
  const jurisdictionId = CERTIFICATE_JURISDICTIONS.some((j) => j.id === values.stateCode) ? values.stateCode : 'IN-UNVERIFIED';
  const base = { workflowId: form.workflow.id, route: form.workflow.route, serviceId: certificateType ? CATALOGUE_SERVICE_IDS[certificateType] || null : null };
  if (!certificateType) {
    return { ...base, status: 'needs_staff', code: 'certificate_type_missing', tracking: { serviceName: 'Certificate application', category: 'Certificates' }, summary: { jurisdictionId }, detail: null };
  }
  const dob = parseDate(values.dateOfBirth);
  const circumstances = {
    isRentedResidence: values.residenceType === 'rented',
    isMinor: dob ? ageInYears(dob, nowMs) < 18 : false,
  };
  const result = new CertificateReadinessService().evaluateCertificateReadiness({ certificateType, jurisdictionId, circumstances });
  const rule = result.rule || {};
  const label = (CERTIFICATE_TYPES.find((c) => c.id === certificateType) || {}).label || 'Certificate';
  return {
    ...base,
    status: 'prepared',
    tracking: { serviceName: label, category: 'Certificates' },
    summary: {
      certificateType,
      jurisdictionId,
      circumstances,
      ruleId: rule.id || `${certificateType}:${jurisdictionId}`,
      ruleName: rule.name || '',
      isVerifiedRule: result.isVerifiedRule === true,
      documents: Array.isArray(rule.documents) ? rule.documents.slice(0, 30) : [],
      portalUrl: rule.portalUrl || null,
      sourceUrl: rule.sourceUrl || null,
      lastVerifiedAt: rule.lastVerifiedAt || null,
      notice: result.isVerifiedRule ? null : rule.message || null,
    },
    detail: null,
  };
}

function correctionHandoff(form, values) {
  const base = { workflowId: form.workflow.id, route: form.workflow.route, serviceId: null, tracking: { serviceName: values.recordType === 'death' ? 'Death record correction' : 'Birth record correction', category: 'Certificates' } };
  const recordType = values.recordType === 'death' ? 'death' : values.recordType === 'birth' ? 'birth' : null;
  const categoryId = CORRECTION_CATEGORIES.some((c) => c.id === values.correctionCategory) ? values.correctionCategory : null;
  const registrarId = Object.prototype.hasOwnProperty.call(COMPETENT_REGISTRARS, values.registrarId) ? values.registrarId : 'UNVERIFIED_LOCAL';
  if (!recordType || !categoryId) {
    return { ...base, status: 'needs_staff', code: recordType ? 'correction_category_missing' : 'record_type_missing', summary: { registrarId }, detail: null };
  }
  const eventIso = parseDate(values.eventDate);
  const registeredIso = parseDate(values.registrationDate);
  const delayDays = eventIso && registeredIso ? Math.max(0, Math.round((Date.parse(registeredIso) - Date.parse(eventIso)) / DAY_MS)) : 0;
  const input = {
    recordType,
    categoryId,
    registrarId,
    delayDays,
    maskedRegistrationNo: maskReference(values.registrationNumber) || 'not given',
    requestedChangeSummary: String(values.requestedChange || ''),
    chronology: [eventIso && { date: eventIso, event: `${recordType} event` }, registeredIso && { date: registeredIso, event: 'registered' }].filter(Boolean),
  };
  if (hasForbiddenCivilRecordPII(input)) {
    // The case builder refuses identity numbers, PAN, OTP and similar text in a packet.
    return { ...base, status: 'needs_staff', code: 'correction_text_has_identity_data', summary: { recordType, categoryId, registrarId }, detail: null };
  }
  let packet;
  try {
    packet = buildCorrectionCasePacket(input);
  } catch {
    return { ...base, status: 'needs_staff', code: 'correction_text_too_short', summary: { recordType, categoryId, registrarId }, detail: null };
  }
  const registrar = packet.competentRegistrar || {};
  return {
    ...base,
    status: 'prepared',
    summary: {
      recordType,
      categoryId,
      registrarId,
      classification: { ...packet.classification },
      registrar: {
        registrarTitle: registrar.registrarTitle || '',
        jurisdiction: registrar.jurisdiction || '',
        sourceUrl: registrar.sourceUrl || null,
        isVerifiedRule: registrar.isVerifiedRule === true,
      },
      evidenceChecklist: (packet.evidenceChecklist || []).slice(0, 30),
      legalReviewDisclaimer: packet.legalReviewDisclaimer,
    },
    // The printable draft repeats the requested change in the applicant's words: sealed with the values.
    detail: { printableApplicationDraft: packet.printableApplicationDraft, chronology: packet.chronology },
  };
}

const ADAPTERS = Object.freeze({
  'certificate-readiness': certificateHandoff,
  'birth-death-correction': correctionHandoff,
});

export const HANDOFF_WORKFLOW_IDS = Object.freeze(Object.keys(ADAPTERS));

/** Hand corrected values to the form's workflow. Never throws for bad values; see the header. */
export function buildWorkflowHandoff(form, values, { nowMs = Date.now() } = {}) {
  const adapter = form && form.workflow ? ADAPTERS[form.workflow.id] : null;
  if (!adapter) {
    return { workflowId: form?.workflow?.id || 'unknown', route: null, serviceId: null, status: 'needs_staff', code: 'workflow_not_connected', tracking: { serviceName: 'Government form', category: 'General' }, summary: {}, detail: null };
  }
  return { version: HANDOFF_VERSION, ...adapter(form, values || {}, nowMs) };
}
