import { CIVIC_OFFICES } from '../data/locationOffices.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export class CivicOfficeAccessibilityDirectoryService {
  constructor() {
    this.offices = new Map();
  }

  registerOffice(officeData = {}) {
    const {
      officeId,
      name,
      district,
      address,
      accessibilityFeatures = {
        hasWheelchairRamp: false,
        hasElevator: false,
        hasAccessibleRestroom: false,
        hasBrailleSignage: false
      },
      citizenFacilities = {
        hasDrinkingWater: true,
        hasWaitingArea: true,
        hasPhotocopyHelpdesk: false
      },
      verifiedDate = new Date().toISOString().split('T')[0]
    } = officeData;

    if (!officeId || !name) {
      throw new Error('officeId and name are required.');
    }

    const office = {
      officeId,
      name,
      district: district || 'Central',
      address: address || '',
      accessibilityFeatures,
      citizenFacilities,
      verifiedDate
    };

    this.offices.set(officeId, office);
    return office;
  }

  filterOfficesByAccessibility(filters = {}) {
    const { requiresRamp = false, requiresElevator = false, requiresAccessibleRestroom = false } = filters;

    return Array.from(this.offices.values()).filter((off) => {
      if (requiresRamp && !off.accessibilityFeatures.hasWheelchairRamp) return false;
      if (requiresElevator && !off.accessibilityFeatures.hasElevator) return false;
      if (requiresAccessibleRestroom && !off.accessibilityFeatures.hasAccessibleRestroom) return false;
      return true;
    });
  }

  getOffice(officeId) {
    return this.offices.get(officeId) || null;
  }
}

export const ACCOMMODATION_STATUS = {
  VERIFIED: 'verified',
  NOT_AVAILABLE: 'not_available',
  UNKNOWN: 'unknown'
};

export const ALLOWED_ACCOMMODATION_REVIEWERS = [
  'accessibility_reviewer',
  'office_admin',
  'operator',
  'admin',
  'reviewer'
];

const ACC_AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const ACC_PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const ACC_PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;
const ACC_EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const ACC_SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;
const DISABILITY_DATA_RE = /\b(?:diagnosis|medical\s*condition|disability\s*(?:type|percentage|%)|udid\s*(?:no|number)|impairment\s*of\s*applicant)\b/i;

export function hasForbiddenAccommodationData(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return (
    ACC_AADHAAR_RE.test(str) ||
    ACC_PAN_RE.test(str) ||
    ACC_PHONE_RE.test(str) ||
    ACC_EMAIL_RE.test(str) ||
    ACC_SENSITIVE_RE.test(str) ||
    DISABILITY_DATA_RE.test(str)
  );
}

export function authorizeAccommodationReviewer(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_ACCOMMODATION_REVIEWERS.includes(role)) {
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

export function evaluateEvidenceFreshness(reviewDate, maxAgeDays = 180, nowMs = Date.now()) {
  if (!reviewDate) {
    return { isStale: true, ageDays: null, freshnessStatus: 'unknown' };
  }
  const ts = new Date(reviewDate).getTime();
  if (!Number.isFinite(ts)) {
    return { isStale: true, ageDays: null, freshnessStatus: 'unknown' };
  }
  const ageDays = Math.max(0, Math.floor((nowMs - ts) / (24 * 60 * 60 * 1000)));
  const isStale = ageDays > maxAgeDays;
  return {
    isStale,
    ageDays,
    freshnessStatus: isStale ? 'stale' : 'current'
  };
}

function mapBoolToStatus(val) {
  if (val === true) return ACCOMMODATION_STATUS.VERIFIED;
  if (val === false) return ACCOMMODATION_STATUS.NOT_AVAILABLE;
  return ACCOMMODATION_STATUS.UNKNOWN;
}

function buildSeededAccommodations() {
  return CIVIC_OFFICES.slice(0, 6).map((office, idx) => {
    const acc = office.accessibility || {};
    const reviewDate = idx === 4 ? '2025-01-10' : (office.auditMetadata?.reviewDate || '2026-09-15');
    return {
      officeId: office.id,
      officeName: office.name,
      jurisdiction: `${office.district}, ${office.state}`,
      accommodationChannels: {
        wheelchairRamp: mapBoolToStatus(acc.wheelchairRamp),
        elevator: mapBoolToStatus(acc.elevator),
        accessibleRestroom: mapBoolToStatus(acc.accessibleRestroom),
        brailleSignage: mapBoolToStatus(acc.brailleSignage),
        assistiveListening: mapBoolToStatus(acc.assistiveListening),
        signLanguageSupport: mapBoolToStatus(acc.signLanguageSupport),
        tactilePaving: mapBoolToStatus(acc.tactilePaving)
      },
      assistedDeskPhone: office.contact?.helpline || office.contact?.phone || '1076',
      evidence: {
        sourceUrl: safeHttpUrl(office.auditMetadata?.sourceUrl || office.contact?.portalUrl || '') || null,
        summary: office.auditMetadata?.verificationNotes || 'Ground accessibility status unverified.',
        verifiedBy: office.auditMetadata?.verifiedBy || 'Unverified'
      },
      reviewDate,
      lastVerifiedAt: reviewDate ? `${reviewDate}T00:00:00Z` : null,
      isVerifiedRecord: Boolean(office.auditMetadata?.sourceUrl)
    };
  });
}

export class AccessibilityAccommodationDirectoryStore {
  constructor({ maxEvidenceAgeDays = 180 } = {}) {
    this.maxEvidenceAgeDays = maxEvidenceAgeDays;
    this.records = buildSeededAccommodations();
    this.corrections = [];
    this.auditLog = [];
  }

  listRecords({ query = '', channel = 'all', includeStale = true, nowMs = Date.now() } = {}) {
    const q = String(query || '').trim().toLowerCase();
    return this.records
      .map((rec) => ({
        ...rec,
        freshness: evaluateEvidenceFreshness(rec.reviewDate, this.maxEvidenceAgeDays, nowMs)
      }))
      .filter((rec) => {
        if (!includeStale && rec.freshness.isStale) return false;
        if (channel !== 'all' && rec.accommodationChannels[channel] !== ACCOMMODATION_STATUS.VERIFIED) {
          return false;
        }
        if (q && !`${rec.officeName} ${rec.jurisdiction} ${rec.officeId}`.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      });
  }

  submitCorrection({ officeId, channelKey, observedStatus = ACCOMMODATION_STATUS.UNKNOWN, notes = '', evidenceUrl = '' }) {
    if (!officeId || !channelKey) {
      throw new Error('officeId and channelKey are required.');
    }
    if (!Object.values(ACCOMMODATION_STATUS).includes(observedStatus)) {
      throw new Error('observedStatus must be verified, not_available, or unknown.');
    }
    if (hasForbiddenAccommodationData({ officeId, channelKey, notes, evidenceUrl })) {
      throw new Error('Rejected: submissions must not contain personal disability data, Aadhaar, PAN, phone, email, OTP, or biometrics.');
    }
    let safeUrl = null;
    if (evidenceUrl) {
      safeUrl = safeHttpUrl(evidenceUrl);
      if (!safeUrl) {
        throw new Error('Invalid evidenceUrl: only http/https URLs are permitted.');
      }
    }

    const correction = {
      correctionId: `acc_corr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      officeId,
      channelKey,
      observedStatus,
      notes: String(notes || '').slice(0, 200),
      evidenceUrl: safeUrl,
      moderationStatus: 'pending_human_review',
      submittedAt: new Date().toISOString()
    };
    this.corrections.unshift(correction);
    return correction;
  }

  reviewCorrection({ correctionId, decision, sourceUrl = '', reviewNotes = '', actor }) {
    const correction = this.corrections.find((c) => c.correctionId === correctionId);
    if (!correction) {
      throw new Error('Correction submission not found.');
    }
    const record = this.records.find((r) => r.officeId === correction.officeId);
    if (!record) {
      throw new Error('Target office record not found.');
    }
    const auth = authorizeAccommodationReviewer(actor, record.jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized review: ${auth.reason}`);
    }
    if (!['approve', 'reject'].includes(decision)) {
      throw new Error('decision must be "approve" or "reject".');
    }
    if (hasForbiddenAccommodationData(reviewNotes)) {
      throw new Error('Rejected: reviewNotes must not contain personal disability or PII data.');
    }

    const nowIso = new Date().toISOString();
    correction.moderationStatus = decision === 'approve' ? 'approved' : 'rejected';
    correction.reviewedAt = nowIso;

    if (decision === 'approve') {
      const safeUrl = sourceUrl ? safeHttpUrl(sourceUrl) : record.evidence.sourceUrl;
      if (sourceUrl && !safeUrl) {
        throw new Error('Invalid sourceUrl: only http/https URLs are permitted.');
      }
      record.accommodationChannels[correction.channelKey] = correction.observedStatus;
      record.reviewDate = nowIso.slice(0, 10);
      record.lastVerifiedAt = nowIso;
      if (safeUrl) record.evidence.sourceUrl = safeUrl;
      if (reviewNotes) record.evidence.summary = String(reviewNotes).slice(0, 200);
      record.isVerifiedRecord = Boolean(record.evidence.sourceUrl);
    }

    this.auditLog.unshift({
      auditId: `acca_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: `accommodation_correction_${decision}`,
      correctionId,
      officeId: record.officeId,
      jurisdiction: record.jurisdiction,
      actorRole: actor.role,
      timestamp: nowIso
    });

    return {
      correction: { ...correction },
      record: { ...record }
    };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const accommodationDirectoryStore = new AccessibilityAccommodationDirectoryStore();
