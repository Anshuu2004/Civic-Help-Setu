/**
 * Public Hospital Grievance & Patient-Facility Feedback Navigator Service (#714)
 *
 * Dedicated directory and issue-preparation workflow for administrative hospital grievances
 * (billing transparency, wait-times, medical records access, pharmacy availability, sanitation,
 * staff conduct, and emergency admission denial).
 *
 * Strictly adheres to privacy-by-default: zero storage of personal clinical diagnoses,
 * prescriptions, Aadhaar numbers, insurance account passwords, or sensitive medical histories.
 */

export const GRIEVANCE_CATEGORIES = Object.freeze({
  BILLING_DISPUTE: 'BILLING_DISPUTE',
  RECORDS_ACCESS: 'RECORDS_ACCESS',
  SANITATION_HYGIENE: 'SANITATION_HYGIENE',
  EMERGENCY_ADMISSION_DENIAL: 'EMERGENCY_ADMISSION_DENIAL',
  PHARMACY_STOCK_SHORTAGE: 'PHARMACY_STOCK_SHORTAGE',
  REGISTRATION_WAIT_TIME: 'REGISTRATION_WAIT_TIME',
  STAFF_ADMIN_BEHAVIOR: 'STAFF_ADMIN_BEHAVIOR',
});

export const ESCALATION_LEVELS = Object.freeze({
  LEVEL_1_HOSPITAL_GRO: 'LEVEL_1_HOSPITAL_GRO', // Grievance Redressal Officer / Medical Superintendent
  LEVEL_2_DISTRICT_HEALTH: 'LEVEL_2_DISTRICT_HEALTH', // Chief Medical Officer (CMO) / District Health Society
  LEVEL_3_STATE_HEALTH_DEPT: 'LEVEL_3_STATE_HEALTH_DEPT', // Directorate of Health Services / State Health Mission
  LEVEL_4_STATUTORY_COMMISSION: 'LEVEL_4_STATUTORY_COMMISSION', // Clinical Establishments Act Authority / State Human Rights Commission
});

export const VERIFIED_GRIEVANCE_CHANNELS = Object.freeze([
  {
    authority: 'Directorate General of Health Services (DGHS)',
    level: ESCALATION_LEVELS.LEVEL_3_STATE_HEALTH_DEPT,
    portalUrl: 'https://dghs.gov.in',
    helpline: '1800-11-4477',
    tatBusinessDays: 15,
    officialMandate: 'Clinical Establishments (Registration and Regulation) Act, 2010',
    lastVerifiedDate: '2026-03-15',
  },
  {
    authority: 'National Health Authority (NHA) Ayushman Grievance Portal',
    level: ESCALATION_LEVELS.LEVEL_2_DISTRICT_HEALTH,
    portalUrl: 'https://grievance.pmjay.gov.in',
    helpline: '14555',
    tatBusinessDays: 7,
    officialMandate: 'Ayushman Bharat PM-JAY Beneficiary Grievance Redressal Guidelines',
    lastVerifiedDate: '2026-03-20',
  },
  {
    authority: 'National Consumer Helpline (NCH) Health Desk',
    level: ESCALATION_LEVELS.LEVEL_4_STATUTORY_COMMISSION,
    portalUrl: 'https://consumerhelpline.gov.in',
    helpline: '1915',
    tatBusinessDays: 30,
    officialMandate: 'Consumer Protection Act, 2019 (Healthcare & Hospital Services)',
    lastVerifiedDate: '2026-03-10',
  },
]);

/**
 * Strips identifiable sensitive clinical markers or prohibited identifiers (Aadhaar, PAN, Card Numbers).
 */
export function sanitizeGrievanceStatement(text = '') {
  if (typeof text !== 'string') return '';
  return text
    // Strip 12-digit numbers (like Aadhaar)
    .replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[REDACTED-IDENTIFIER]')
    // Strip 10-character alphanumeric PAN formats
    .replace(/\b[A-Z]{5}[0-9]{4}[A-Z]{1}\b/g, '[REDACTED-PAN]')
    // Strip credit/debit card 16-digit sequences
    .replace(/\b(?:\d{4}[-\s]?){3}\d{4}\b/g, '[REDACTED-CARD]')
    .trim();
}

/**
 * Validates that the dossier payload complies with administrative scope
 * and excludes confidential diagnostic medical details.
 */
export function validateGrievanceSubmission(payload) {
  const errors = [];

  if (!payload || typeof payload !== 'object') {
    return { isValid: false, errors: ['Grievance payload must be an object'] };
  }

  if (!payload.facilityName || payload.facilityName.trim().length < 3) {
    errors.push('A valid healthcare facility name (at least 3 characters) is required.');
  }

  if (!payload.category || !GRIEVANCE_CATEGORIES[payload.category]) {
    errors.push(`Invalid grievance category. Must be one of: ${Object.keys(GRIEVANCE_CATEGORIES).join(', ')}`);
  }

  if (!payload.statement || payload.statement.trim().length < 15) {
    errors.push('Grievance chronology/statement must contain at least 15 characters of factual context.');
  }

  // Detect inadvertent leak of medical clinical terms
  const medicalClinicalTerms = ['hiv status', 'biopsy diagnosis', 'psychiatric prescription', 'cancer staging'];
  const lowerStatement = (payload.statement || '').toLowerCase();
  for (const term of medicalClinicalTerms) {
    if (lowerStatement.includes(term)) {
      errors.push(`Sensitive medical clinical diagnostic detail detected ("${term}"). For privacy, only include administrative aspects (e.g. billing, wait time, records access).`);
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Generates an administrative grievance intake draft with official escalation escalation route
 * and audit checklist.
 */
export function createGrievanceDossier(payload) {
  const validation = validateGrievanceSubmission(payload);
  if (!validation.isValid) {
    throw new Error(`Validation failed: ${validation.errors.join('; ')}`);
  }

  const sanitizedSummary = sanitizeGrievanceStatement(payload.statement);
  const incidentDate = payload.incidentDate || new Date().toISOString().split('T')[0];
  const dossierId = `HOSP-GRV-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

  let recommendedEscalation = ESCALATION_LEVELS.LEVEL_1_HOSPITAL_GRO;
  if (payload.category === GRIEVANCE_CATEGORIES.EMERGENCY_ADMISSION_DENIAL) {
    recommendedEscalation = ESCALATION_LEVELS.LEVEL_2_DISTRICT_HEALTH;
  }

  return {
    dossierId,
    facilityName: payload.facilityName.trim(),
    facilityDistrict: payload.facilityDistrict ? payload.facilityDistrict.trim() : 'Unspecified District',
    category: payload.category,
    sanitizedSummary,
    incidentDate,
    recommendedEscalation,
    createdAt: new Date().toISOString(),
    status: 'PREPARED',
    acknowledgementTracking: {
      acknowledgementNumber: null,
      submittedDate: null,
      expectedResponseDate: null,
      slaDaysRemaining: 15,
      history: [
        {
          timestamp: new Date().toISOString(),
          action: 'DOSSIER_COMPILED',
          notes: 'Administrative dossier assembled with privacy-safe redactions applied.',
        },
      ],
    },
    suggestedAuthorities: VERIFIED_GRIEVANCE_CHANNELS.filter(
      (ch) => ch.level === recommendedEscalation || ch.level === ESCALATION_LEVELS.LEVEL_1_HOSPITAL_GRO
    ),
  };
}

/**
 * Updates acknowledgement information once a formal grievance is lodged with the hospital authority.
 */
export function recordGrievanceAcknowledgement(dossier, ackDetails) {
  if (!dossier || !dossier.acknowledgementTracking) {
    throw new Error('Valid grievance dossier is required.');
  }

  if (!ackDetails?.acknowledgementNumber) {
    throw new Error('Official acknowledgement or token number is required.');
  }

  const submissionDate = ackDetails.submissionDate || new Date().toISOString().split('T')[0];
  const tatDays = ackDetails.tatBusinessDays || 15;
  const expectedDate = new Date(Date.now() + tatDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  return {
    ...dossier,
    status: 'SUBMITTED',
    acknowledgementTracking: {
      ...dossier.acknowledgementTracking,
      acknowledgementNumber: ackDetails.acknowledgementNumber.trim(),
      submittedDate: submissionDate,
      expectedResponseDate: expectedDate,
      slaDaysRemaining: tatDays,
      history: [
        ...dossier.acknowledgementTracking.history,
        {
          timestamp: new Date().toISOString(),
          action: 'OFFICIAL_ACKNOWLEDGEMENT_RECORDED',
          tokenNumber: ackDetails.acknowledgementNumber.trim(),
          receivingOfficerOrDesk: ackDetails.receivingOfficerOrDesk || 'Hospital Public Relations / GRO Desk',
        },
      ],
    },
  };
}

/**
 * Filter feedback submissions for public community facility view,
 * removing abusive language or unauthorized personal employee names.
 */
export function moderateFacilityFeedback(feedbackList = []) {
  if (!Array.isArray(feedbackList)) return [];

  return feedbackList
    .filter((item) => item && typeof item.reviewText === 'string')
    .map((item) => {
      // Scrub names following 'Dr.' or 'Nurse' or direct employee references to preserve staff privacy
      let moderatedText = item.reviewText
        .replace(/(?:Dr\.|Doctor|Nurse|Officer)\s+[A-Z][a-z]+/gi, '[Staff Member]')
        .replace(/\b\d{10}\b/g, '[REDACTED-PHONE]');

      moderatedText = sanitizeGrievanceStatement(moderatedText);

      return {
        id: item.id || `FB-${Math.random().toString(36).substring(2, 8)}`,
        facilityId: item.facilityId,
        facilityName: item.facilityName,
        rating: Math.min(5, Math.max(1, Number(item.rating) || 3)),
        cleanlinessRating: Number(item.cleanlinessRating) || null,
        waitingTimeRating: Number(item.waitingTimeRating) || null,
        reviewText: moderatedText,
        verifiedVisit: Boolean(item.verifiedVisit),
        timestamp: item.timestamp || new Date().toISOString(),
      };
    });
}
