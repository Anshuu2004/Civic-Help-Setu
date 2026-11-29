/**
 * src/services/contributorVerificationGuideService.js
 *
 * Contributor Guide & Pre-Flight Validator for Service Data Verification (#1583).
 *
 * Extends `sourceVerificationService.js` (`getVerificationFreshness`):
 *   - Codifies official source & metadata requirements for contributors
 *   - Validates proposed service data updates before PR/review submission
 *   - Enforces zero-PII rules (no Aadhaar, PAN, OTPs, passwords, biometrics)
 */

import { getVerificationFreshness } from './sourceVerificationService.js';

export const VERIFICATION_CHECKLIST_STEPS = Object.freeze([
  {
    id: 'official_url',
    title: 'Use an Official HTTPS Government Source',
    detail: 'Cite primary .gov.in, .nic.in, .gov, or statutory gazette URLs over https://.',
    provenance: 'official_record',
  },
  {
    id: 'jurisdiction_and_dates',
    title: 'Record Jurisdiction, Effective Date & Last-Verified Date',
    detail: 'State-specific rules must never be generalized nationally; unknown rules must be marked UNVERIFIED.',
    provenance: 'official_record',
  },
  {
    id: 'provenance_separation',
    title: 'Keep Official Facts Distinct from Community Notes',
    detail: 'Tag official rules as official_record and citizen/contributor tips as citizen_entered.',
    provenance: 'official_record',
  },
  {
    id: 'zero_pii',
    title: 'Exclude All Personal & Sensitive Data',
    detail: 'Never include Aadhaar numbers, PAN, OTPs, passwords, biometrics, or real citizen contact details.',
    provenance: 'official_record',
  },
]);

const GOV_DOMAIN_RE = /\.(gov\.in|nic\.in|gov|ac\.in|edu\.in|org\.in)$/i;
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

export function validateContributorSubmission({
  serviceId = '',
  sourceUrl = '',
  jurisdiction = '',
  effectiveDate = '',
  lastVerifiedAt = '',
  summary = '',
} = {}) {
  if (hasForbiddenPII({ serviceId, sourceUrl, jurisdiction, summary })) {
    return { ok: false, code: 400, error: 'Submission must not contain Aadhaar, PAN, OTPs, or passwords.' };
  }
  if (!serviceId || !String(serviceId).trim()) {
    return { ok: false, code: 400, error: 'serviceId is required.' };
  }

  const issues = [];
  if (!sourceUrl) {
    issues.push({ code: 'missing_source_url', severity: 'critical', message: 'Official sourceUrl is required.' });
  } else {
    try {
      const u = new URL(sourceUrl);
      if (u.protocol !== 'https:') {
        issues.push({ code: 'non_https_url', severity: 'warning', message: 'Prefer https:// for official source URLs.' });
      }
      if (!GOV_DOMAIN_RE.test(u.hostname)) {
        issues.push({ code: 'non_gov_domain', severity: 'warning', message: `Host "${u.hostname}" is not a standard .gov/.nic domain.` });
      }
    } catch {
      issues.push({ code: 'invalid_url', severity: 'critical', message: 'sourceUrl is not a valid URL.' });
    }
  }

  if (!jurisdiction || !String(jurisdiction).trim()) {
    issues.push({ code: 'missing_jurisdiction', severity: 'critical', message: 'jurisdiction is required.' });
  }
  if (!effectiveDate || Number.isNaN(Date.parse(effectiveDate))) {
    issues.push({ code: 'missing_effective_date', severity: 'warning', message: 'Valid effectiveDate is recommended.' });
  }

  const freshness = getVerificationFreshness(lastVerifiedAt);
  if (freshness.status === 'unverified') {
    issues.push({ code: 'missing_last_verified', severity: 'critical', message: 'Valid lastVerifiedAt timestamp is required.' });
  }

  const hasCritical = issues.some((i) => i.severity === 'critical');
  return {
    ok: true,
    serviceId: String(serviceId).trim(),
    readyForReview: !hasCritical,
    verificationStatus: hasCritical ? 'UNVERIFIED' : issues.length > 0 ? 'NEEDS_REVIEW' : 'VERIFIED',
    issues,
  };
}
