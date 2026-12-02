/**
 * utilityOutageAssistanceService.js
 *
 * Civic Utility Outage Assistance Pathway (#1910)
 *
 * - Jurisdiction-specific outage guidance for electricity, water, and piped gas
 * - Separates emergency hazard guidance (downed wires, gas leaks, main bursts)
 *   from routine supply/maintenance support
 * - Tracks official contact timestamps and flags stale contacts (> 90 days)
 * - Supports moderated community outage reports with human review
 * - Enforces zero-PII, least-privilege role/jurisdiction auth, and audit log
 */

import { UPPCL_DISCOMS } from './upElectricityOutageService.js';
import { WATER_BOARD_AUTHORITIES } from './waterMeterDisputeService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const UTILITY_TYPES = [
  { id: 'electricity', label: 'Electricity Supply' },
  { id: 'water', label: 'Municipal Water Supply' },
  { id: 'piped_gas', label: 'Piped Natural Gas (PNG)' }
];

export const URGENCY_LEVEL = {
  EMERGENCY_HAZARD: 'emergency_hazard',
  ROUTINE_OUTAGE: 'routine_outage'
};

export const EMERGENCY_SAFETY_GUIDANCE = {
  electricity: {
    emergencyNumber: '112 / 1912',
    safetyNotices: [
      'Stay at least 10 meters away from fallen power lines, sparking transformers, or flooded meter boxes.',
      'Do not touch wet switches or metallic poles; switch off the main isolator only if dry and safe.'
    ]
  },
  water: {
    emergencyNumber: '112 / 1916',
    safetyNotices: [
      'Avoid using visibly contaminated or sewage-mixed tap water; boil water if contamination is suspected.',
      'Keep away from road cave-ins near burst high-pressure water mains.'
    ]
  },
  piped_gas: {
    emergencyNumber: '1906 (National Gas Emergency) / 112',
    safetyNotices: [
      'If you smell gas, do NOT operate electric switches, lighters, or mobile phones indoors.',
      'Open doors and windows, close the main meter isolation valve if safe, and call 1906 from outdoors.'
    ]
  }
};

export const UTILITY_CONTACTS_CATALOG = [
  {
    contactId: 'elec_dl_bses',
    utilityType: 'electricity',
    jurisdictionId: 'IN-DL',
    jurisdiction: 'Delhi',
    providerName: 'Delhi Discoms (BSES / TPDDL)',
    emergencyHelpline: '19122 / 19123 / 19124',
    routinePortalUrl: 'https://www.bsesdelhi.com',
    sourceUrl: 'https://power.delhi.gov.in',
    effectiveDate: '2026-01-01',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
    isVerifiedSource: true
  },
  {
    contactId: 'elec_up_uppcl',
    utilityType: 'electricity',
    jurisdictionId: 'IN-UP',
    jurisdiction: 'Uttar Pradesh',
    providerName: UPPCL_DISCOMS.MVVNL.name,
    emergencyHelpline: UPPCL_DISCOMS.MVVNL.helpline,
    routinePortalUrl: 'https://uppcl.org',
    sourceUrl: 'https://uppcl.org',
    effectiveDate: '2025-01-01',
    lastVerifiedAt: '2025-02-01T09:00:00Z', // Intentionally stale for testing stale-contact detection
    isVerifiedSource: true
  },
  {
    contactId: 'water_dl_djb',
    utilityType: 'water',
    jurisdictionId: 'IN-DL',
    jurisdiction: 'Delhi',
    providerName: WATER_BOARD_AUTHORITIES.DJB_DELHI.boardName,
    emergencyHelpline: '1916',
    routinePortalUrl: WATER_BOARD_AUTHORITIES.DJB_DELHI.sourceUrl,
    sourceUrl: WATER_BOARD_AUTHORITIES.DJB_DELHI.sourceUrl,
    effectiveDate: '2026-01-01',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    isVerifiedSource: true
  },
  {
    contactId: 'water_ka_bwssb',
    utilityType: 'water',
    jurisdictionId: 'IN-KA',
    jurisdiction: 'Bengaluru, Karnataka',
    providerName: WATER_BOARD_AUTHORITIES.BWSSB_BENGALURU.boardName,
    emergencyHelpline: '1916',
    routinePortalUrl: WATER_BOARD_AUTHORITIES.BWSSB_BENGALURU.sourceUrl,
    sourceUrl: WATER_BOARD_AUTHORITIES.BWSSB_BENGALURU.sourceUrl,
    effectiveDate: '2026-01-01',
    lastVerifiedAt: '2026-11-15T10:00:00Z',
    isVerifiedSource: true
  },
  {
    contactId: 'gas_dl_igl',
    utilityType: 'piped_gas',
    jurisdictionId: 'IN-DL',
    jurisdiction: 'Delhi NCR',
    providerName: 'Indraprastha Gas Limited (IGL)',
    emergencyHelpline: '1906 / 1800-102-5109',
    routinePortalUrl: 'https://www.iglonline.net',
    sourceUrl: 'https://www.iglonline.net',
    effectiveDate: '2026-01-01',
    lastVerifiedAt: '2026-11-18T10:00:00Z',
    isVerifiedSource: true
  }
];

export const ALLOWED_UTILITY_REVIEWERS = ['utility_operator', 'disaster_desk', 'operator', 'admin', 'reviewer'];

const OUT_AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const OUT_PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const OUT_PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;
const OUT_EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const OUT_SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;

export function hasForbiddenOutagePII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return (
    OUT_AADHAAR_RE.test(str) ||
    OUT_PAN_RE.test(str) ||
    OUT_PHONE_RE.test(str) ||
    OUT_EMAIL_RE.test(str) ||
    OUT_SENSITIVE_RE.test(str)
  );
}

export function authorizeUtilityReviewer(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_UTILITY_REVIEWERS.includes(role)) {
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

export function evaluateContactFreshness(lastVerifiedAt, maxAgeDays = 90, nowMs = Date.now()) {
  if (!lastVerifiedAt) {
    return { isStale: true, ageDays: null, freshnessStatus: 'unknown' };
  }
  const ts = new Date(lastVerifiedAt).getTime();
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

export class UtilityOutageAssistanceService {
  constructor({ maxContactAgeDays = 90 } = {}) {
    this.maxContactAgeDays = maxContactAgeDays;
    this.contacts = UTILITY_CONTACTS_CATALOG.map((c) => ({ ...c }));
    this.reports = [];
    this.auditLog = [];
  }

  getOutagePathway({ utilityType = 'electricity', jurisdictionId = 'IN-DL', urgency = URGENCY_LEVEL.ROUTINE_OUTAGE, nowMs = Date.now() } = {}) {
    const safety = EMERGENCY_SAFETY_GUIDANCE[utilityType] || EMERGENCY_SAFETY_GUIDANCE.electricity;
    const matched = this.contacts
      .filter((c) => c.utilityType === utilityType && (jurisdictionId === 'all' || c.jurisdictionId === jurisdictionId))
      .map((c) => ({
        ...c,
        freshness: evaluateContactFreshness(c.lastVerifiedAt, this.maxContactAgeDays, nowMs)
      }));

    return {
      utilityType,
      jurisdictionId,
      urgency,
      isEmergency: urgency === URGENCY_LEVEL.EMERGENCY_HAZARD,
      emergencyGuidance: safety,
      officialChannels: matched,
      hasVerifiedChannels: matched.length > 0,
      unverifiedNotice: matched.length === 0
        ? 'No verified local utility contact indexed for this jurisdiction. Use national emergency helpline 112 for hazards.'
        : null,
      reports: this.reports.filter((r) => r.utilityType === utilityType)
    };
  }

  submitOutageReport({ utilityType = 'electricity', jurisdictionId = 'IN-DL', urgency = URGENCY_LEVEL.ROUTINE_OUTAGE, localityCorridor, notes = '' }) {
    if (!localityCorridor || String(localityCorridor).trim().length < 4) {
      throw new Error('localityCorridor (min 4 characters, no house number) is required.');
    }
    if (!Object.values(URGENCY_LEVEL).includes(urgency)) {
      throw new Error('Invalid urgency level.');
    }
    if (hasForbiddenOutagePII({ localityCorridor, notes })) {
      throw new Error('Rejected: reports must not contain Aadhaar, PAN, phone, email, OTP, or biometrics.');
    }

    const report = {
      reportId: `uor_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      utilityType,
      jurisdictionId,
      urgency,
      localityCorridor: String(localityCorridor).slice(0, 120),
      notes: String(notes || '').slice(0, 200),
      moderationStatus: 'pending_human_review',
      isOfficialNotice: false,
      createdAt: new Date().toISOString()
    };
    this.reports.unshift(report);
    return report;
  }

  reviewOutageReport({ reportId, decision, officialNoticeUrl = '', reviewNotes = '', actor }) {
    const report = this.reports.find((r) => r.reportId === reportId);
    if (!report) {
      throw new Error('Outage report not found.');
    }
    const auth = authorizeUtilityReviewer(actor, report.jurisdictionId);
    if (!auth.allowed) {
      throw new Error(`Unauthorized outage review: ${auth.reason}`);
    }
    if (!['verify', 'reject'].includes(decision)) {
      throw new Error('decision must be "verify" or "reject".');
    }
    if (hasForbiddenOutagePII(reviewNotes)) {
      throw new Error('Rejected: reviewNotes must not contain PII.');
    }
    let safeUrl = null;
    if (officialNoticeUrl) {
      safeUrl = safeHttpUrl(officialNoticeUrl);
      if (!safeUrl) {
        throw new Error('Invalid officialNoticeUrl: only http/https URLs are permitted.');
      }
    }

    const nowIso = new Date().toISOString();
    report.moderationStatus = decision === 'verify' ? 'verified_outage' : 'rejected';
    report.isOfficialNotice = decision === 'verify' && Boolean(safeUrl);
    report.officialNoticeUrl = safeUrl;
    report.reviewNotes = String(reviewNotes || '').slice(0, 200);
    report.reviewedAt = nowIso;

    this.auditLog.unshift({
      auditId: `uoa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: `outage_report_${decision}`,
      reportId,
      jurisdictionId: report.jurisdictionId,
      actorRole: actor.role,
      timestamp: nowIso
    });

    return { ...report };
  }

  verifyContactFreshness({ contactId, sourceUrl, actor }) {
    const contact = this.contacts.find((c) => c.contactId === contactId);
    if (!contact) {
      throw new Error('Contact record not found.');
    }
    const auth = authorizeUtilityReviewer(actor, contact.jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized contact update: ${auth.reason}`);
    }
    const safeUrl = sourceUrl ? safeHttpUrl(sourceUrl) : contact.sourceUrl;
    if (sourceUrl && !safeUrl) {
      throw new Error('Invalid sourceUrl: only http/https URLs are permitted.');
    }
    const nowIso = new Date().toISOString();
    contact.sourceUrl = safeUrl;
    contact.lastVerifiedAt = nowIso;
    this.auditLog.unshift({
      auditId: `uoa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'utility_contact_reverified',
      contactId,
      jurisdiction: contact.jurisdiction,
      actorRole: actor.role,
      timestamp: nowIso
    });
    return {
      ...contact,
      freshness: evaluateContactFreshness(contact.lastVerifiedAt, this.maxContactAgeDays)
    };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const utilityOutageAssistanceService = new UtilityOutageAssistanceService();
