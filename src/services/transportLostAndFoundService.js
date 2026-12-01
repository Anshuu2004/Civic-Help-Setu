/**
 * transportLostAndFoundService.js
 *
 * Public Transport Lost-and-Found Claim Coordination Portal (#1410)
 *
 * - Coordinates lost & found reports across transit operators, depots, and GRP/police desks
 * - Uses category, approximate time, route, and stop-corridor attributes
 * - Redacts contact details and prevents public exact-location/seat/GPS disclosure
 * - Enforces operator-controlled matching and proof-of-ownership review
 * - Distinguishes official operator handoff desks (with sourceUrl, jurisdiction,
 *   effectiveDate, lastVerifiedAt) from citizen-entered reports
 * - Rejects Aadhaar, PAN, OTP, passwords, and biometrics; audits all claim decisions
 */

import { TRANSIT_MODES } from './publicTransportAccessPlannerService.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export { TRANSIT_MODES };

export const LOST_ITEM_CATEGORIES = [
  { id: 'all', label: 'All Categories' },
  { id: 'baggage_backpack', label: 'Bag / Backpack' },
  { id: 'electronics', label: 'Phone / Laptop / Electronics' },
  { id: 'documents_wallet', label: 'Wallet / Non-Aadhaar ID / Pass' },
  { id: 'keys_spectacles', label: 'Keys / Spectacles' },
  { id: 'mobility_aid', label: 'Walking Stick / Mobility Aid' },
  { id: 'other', label: 'Other Personal Item' }
];

export const CLAIM_STATUS = {
  OPEN: 'open',
  MATCHED_PENDING_PROOF: 'matched_pending_proof',
  APPROVED: 'verified_claim_approved',
  REJECTED: 'rejected',
  HANDED_OVER: 'handed_over',
  UNVERIFIED: 'unverified'
};

export const ALLOWED_LOST_FOUND_OPERATORS = [
  'operator',
  'depot_manager',
  'police_desk',
  'admin',
  'reviewer'
];

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/g;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris|pin\s*code)\b/i;
const EXACT_LOC_RE = /\b(?:seat\s*#?\d+|coach\s*[A-Z0-9-]+|\d{1,3}\.\d{4,}\s*,\s*\d{1,3}\.\d{4,}|house\s*no\.?\s*\d+)\b/gi;

export const OFFICIAL_OPERATOR_DESKS = [
  {
    deskId: 'dmrc-lost-found',
    operatorName: 'Delhi Metro Rail Corporation (DMRC) Lost & Found Cell',
    transitMode: TRANSIT_MODES.METRO,
    jurisdiction: 'Delhi NCR',
    sourceUrl: 'https://www.delhimetrorail.com/lost-and-found',
    effectiveDate: '2026-01-15',
    lastVerifiedAt: '2026-11-20T09:00:00Z',
    handoffInstructions: 'Kashmere Gate Metro Station Lost & Found Office (10:00 AM - 05:00 PM, Mon-Sat). Carry government photo ID at pickup only.'
  },
  {
    deskId: 'dtc-depot-cell',
    operatorName: 'Delhi Transport Corporation (DTC) Central Lost Property Desk',
    transitMode: TRANSIT_MODES.CITY_BUS,
    jurisdiction: 'Delhi',
    sourceUrl: 'https://dtc.delhi.gov.in',
    effectiveDate: '2026-02-01',
    lastVerifiedAt: '2026-11-18T10:30:00Z',
    handoffInstructions: 'Contact the terminating bus depot duty officer with route number and approximate trip window.'
  },
  {
    deskId: 'bmtc-kempegowda-desk',
    operatorName: 'BMTC Kempegowda Bus Station Lost & Found',
    transitMode: TRANSIT_MODES.CITY_BUS,
    jurisdiction: 'Bengaluru, Karnataka',
    sourceUrl: 'https://mybmtc.karnataka.gov.in',
    effectiveDate: '2026-01-10',
    lastVerifiedAt: '2026-11-15T11:00:00Z',
    handoffInstructions: 'Visit Traffic Control Room, Kempegowda Bus Station (Majestic), with trip date and route details.'
  },
  {
    deskId: 'grp-suburban-desk',
    operatorName: 'Government Railway Police (GRP) Suburban Lost Property Desk',
    transitMode: TRANSIT_MODES.SUBURBAN_RAIL,
    jurisdiction: 'Mumbai, Maharashtra',
    sourceUrl: 'https://indianrailways.gov.in',
    effectiveDate: '2026-01-05',
    lastVerifiedAt: '2026-11-10T08:00:00Z',
    handoffInstructions: 'Report via RailMadad helpline 139 or nearest station GRP desk with train corridor and boarding time.'
  }
];

export function hasForbiddenLostFoundPII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return AADHAAR_RE.test(str) || PAN_RE.test(str) || SENSITIVE_RE.test(str);
}

export function redactContactDetails(text) {
  return String(text || '')
    .replace(PHONE_RE, '[redacted-phone]')
    .replace(EMAIL_RE, '[redacted-email]');
}

export function redactExactLocation(text) {
  return String(text || '').replace(EXACT_LOC_RE, '[corridor-redacted]');
}

export function authorizeLostFoundOperator(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_LOST_FOUND_OPERATORS.includes(role)) {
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

function sanitizePublicReport(record) {
  return {
    reportId: record.reportId,
    reportType: record.reportType,
    isOfficialRecord: record.isOfficialRecord,
    recordLabel: record.isOfficialRecord ? 'Official Depot / Operator Record' : 'Citizen Report (Redacted)',
    category: record.category,
    transitMode: record.transitMode,
    jurisdiction: record.jurisdiction,
    routeLabel: record.routeLabel,
    stopCorridor: redactExactLocation(record.stopCorridor),
    approximateTime: record.approximateTime,
    itemSummary: redactExactLocation(redactContactDetails(record.itemSummary)),
    status: record.status,
    deskId: record.deskId || null,
    officialDesk: record.officialDesk || null,
    sourceUrl: record.isOfficialRecord ? record.sourceUrl : null,
    effectiveDate: record.isOfficialRecord ? record.effectiveDate : null,
    lastVerifiedAt: record.isOfficialRecord ? record.lastVerifiedAt : null,
    createdAt: record.createdAt
  };
}

function createSeededReports() {
  return [
    {
      reportId: 'lf_seed_found_1',
      reportType: 'found',
      isOfficialRecord: true,
      category: 'baggage_backpack',
      transitMode: TRANSIT_MODES.METRO,
      jurisdiction: 'Delhi NCR',
      routeLabel: 'Yellow Line (Samaypur Badli - Millennium City Centre)',
      stopCorridor: 'Rajiv Chowk - Hauz Khas Corridor',
      approximateTime: '2026-12-01 09:30 AM',
      itemSummary: 'Navy blue laptop backpack without tags logged at Kashmere Gate Lost & Found.',
      status: CLAIM_STATUS.OPEN,
      deskId: 'dmrc-lost-found',
      officialDesk: OFFICIAL_OPERATOR_DESKS[0],
      sourceUrl: OFFICIAL_OPERATOR_DESKS[0].sourceUrl,
      effectiveDate: OFFICIAL_OPERATOR_DESKS[0].effectiveDate,
      lastVerifiedAt: OFFICIAL_OPERATOR_DESKS[0].lastVerifiedAt,
      createdAt: '2026-12-01T04:15:00.000Z'
    },
    {
      reportId: 'lf_seed_lost_1',
      reportType: 'lost',
      isOfficialRecord: false,
      category: 'keys_spectacles',
      transitMode: TRANSIT_MODES.CITY_BUS,
      jurisdiction: 'Bengaluru, Karnataka',
      routeLabel: 'BMTC Route 500D',
      stopCorridor: 'Silk Board - Marathahalli Corridor',
      approximateTime: '2026-12-01 08:45 AM',
      itemSummary: 'Black rectangular spectacles in hard grey case.',
      status: CLAIM_STATUS.OPEN,
      deskId: 'bmtc-kempegowda-desk',
      officialDesk: OFFICIAL_OPERATOR_DESKS[2],
      sourceUrl: null,
      effectiveDate: null,
      lastVerifiedAt: null,
      createdAt: '2026-12-01T03:30:00.000Z'
    }
  ];
}

export class TransportLostAndFoundService {
  constructor({ seed = true } = {}) {
    this.reports = seed ? createSeededReports() : [];
    this.claims = [];
    this.auditLog = [];
  }

  submitReport({
    reportType = 'lost',
    category = 'other',
    transitMode = TRANSIT_MODES.CITY_BUS,
    jurisdiction = 'Unverified',
    routeLabel,
    stopCorridor,
    approximateTime,
    itemSummary,
    privateContactRef = '',
    isOfficialRecord = false,
    deskId = null,
    sourceUrl = null,
    effectiveDate = null,
    actor = null
  }) {
    if (!routeLabel || !stopCorridor || !itemSummary) {
      throw new Error('routeLabel, stopCorridor, and itemSummary are required.');
    }
    if (!['lost', 'found'].includes(reportType)) {
      throw new Error('reportType must be "lost" or "found".');
    }
    if (hasForbiddenLostFoundPII({ routeLabel, stopCorridor, itemSummary, privateContactRef })) {
      throw new Error('Rejected: Aadhaar, PAN, OTP, password, or biometric data is strictly prohibited.');
    }

    if (isOfficialRecord) {
      const auth = authorizeLostFoundOperator(actor, jurisdiction);
      if (!auth.allowed) {
        throw new Error(`Unauthorized official report: ${auth.reason}`);
      }
      if (!sourceUrl || !safeHttpUrl(sourceUrl)) {
        throw new Error('Invalid sourceUrl: official depot records require a valid http/https URL.');
      }
    }

    const officialDesk = OFFICIAL_OPERATOR_DESKS.find((d) => d.deskId === deskId) || null;
    const nowIso = new Date().toISOString();

    const record = {
      reportId: `lf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      reportType,
      isOfficialRecord: Boolean(isOfficialRecord),
      category,
      transitMode,
      jurisdiction: jurisdiction || officialDesk?.jurisdiction || 'Unverified',
      routeLabel: String(routeLabel).slice(0, 120),
      stopCorridor: redactExactLocation(String(stopCorridor).slice(0, 120)),
      approximateTime: String(approximateTime || 'Unverified').slice(0, 60),
      itemSummary: redactExactLocation(redactContactDetails(String(itemSummary).slice(0, 240))),
      hasPrivateContactRef: Boolean(privateContactRef),
      status: CLAIM_STATUS.OPEN,
      deskId: officialDesk?.deskId || deskId || null,
      officialDesk,
      sourceUrl: isOfficialRecord ? safeHttpUrl(sourceUrl) : null,
      effectiveDate: isOfficialRecord ? (effectiveDate || nowIso.slice(0, 10)) : null,
      lastVerifiedAt: isOfficialRecord ? nowIso : null,
      createdAt: nowIso
    };

    this.reports.unshift(record);

    if (isOfficialRecord) {
      this.auditLog.unshift({
        auditId: `lfa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        action: 'official_found_item_logged',
        reportId: record.reportId,
        jurisdiction: record.jurisdiction,
        actorRole: actor?.role || 'operator',
        timestamp: nowIso
      });
    }

    return sanitizePublicReport(record);
  }

  proposeOperatorMatch({ lostReportId, foundReportId, rationale = '', actor }) {
    const lost = this.reports.find((r) => r.reportId === lostReportId && r.reportType === 'lost');
    const found = this.reports.find((r) => r.reportId === foundReportId && r.reportType === 'found');
    if (!lost || !found) {
      throw new Error('Both a valid lostReportId and foundReportId are required.');
    }

    const auth = authorizeLostFoundOperator(actor, found.jurisdiction || lost.jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized match proposal: ${auth.reason}`);
    }

    if (hasForbiddenLostFoundPII(rationale)) {
      throw new Error('Rejected: match rationale must not contain Aadhaar, PAN, OTP, or biometrics.');
    }

    const nowIso = new Date().toISOString();
    const claim = {
      claimId: `claim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      lostReportId,
      foundReportId,
      jurisdiction: found.jurisdiction || lost.jurisdiction,
      status: CLAIM_STATUS.MATCHED_PENDING_PROOF,
      rationale: redactContactDetails(String(rationale || 'Category and route corridor match')).slice(0, 200),
      decisionNotes: '',
      createdAt: nowIso,
      updatedAt: nowIso
    };

    lost.status = CLAIM_STATUS.MATCHED_PENDING_PROOF;
    found.status = CLAIM_STATUS.MATCHED_PENDING_PROOF;
    this.claims.unshift(claim);

    this.auditLog.unshift({
      auditId: `lfa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'operator_match_proposed',
      claimId: claim.claimId,
      lostReportId,
      foundReportId,
      jurisdiction: claim.jurisdiction,
      actorRole: actor.role,
      timestamp: nowIso
    });

    return { ...claim };
  }

  decideClaim({ claimId, decision, verificationNotes = '', actor }) {
    const claim = this.claims.find((c) => c.claimId === claimId);
    if (!claim) {
      throw new Error('Claim record not found.');
    }

    const auth = authorizeLostFoundOperator(actor, claim.jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized claim decision: ${auth.reason}`);
    }

    const allowedDecisions = [
      CLAIM_STATUS.APPROVED,
      CLAIM_STATUS.REJECTED,
      CLAIM_STATUS.HANDED_OVER
    ];
    if (!allowedDecisions.includes(decision)) {
      throw new Error('Invalid claim decision status.');
    }

    if (hasForbiddenLostFoundPII(verificationNotes)) {
      throw new Error('Rejected: decision notes must not store Aadhaar, PAN, OTP, or biometrics.');
    }

    const nowIso = new Date().toISOString();
    claim.status = decision;
    claim.decisionNotes = redactContactDetails(String(verificationNotes || '')).slice(0, 200);
    claim.updatedAt = nowIso;

    const lost = this.reports.find((r) => r.reportId === claim.lostReportId);
    const found = this.reports.find((r) => r.reportId === claim.foundReportId);
    if (lost) lost.status = decision;
    if (found) found.status = decision;

    this.auditLog.unshift({
      auditId: `lfa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'claim_decision_recorded',
      claimId,
      decision,
      jurisdiction: claim.jurisdiction,
      actorRole: actor.role,
      timestamp: nowIso
    });

    return { ...claim };
  }

  listPublicReports({
    category = 'all',
    transitMode = 'all',
    reportType = 'all',
    routeQuery = ''
  } = {}) {
    const q = String(routeQuery || '').trim().toLowerCase();
    return this.reports
      .filter((r) => {
        if (category !== 'all' && r.category !== category) return false;
        if (transitMode !== 'all' && r.transitMode !== transitMode) return false;
        if (reportType !== 'all' && r.reportType !== reportType) return false;
        if (q && !`${r.routeLabel} ${r.stopCorridor} ${r.itemSummary} ${r.jurisdiction}`.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .map(sanitizePublicReport);
  }

  getOfficialDesks() {
    return OFFICIAL_OPERATOR_DESKS.map((d) => ({ ...d }));
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const transportLostAndFoundService = new TransportLostAndFoundService({ seed: true });
