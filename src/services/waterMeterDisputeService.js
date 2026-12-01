/**
 * waterMeterDisputeService.js
 *
 * Municipal Water-Bill Meter Reading Dispute Workspace (#1407)
 *
 * - Reuses published tariff provenance from waterBillTariff.js (PMC, DJB, BWSSB)
 * - Maintains chronological timestamped meter readings & photo references
 * - Compares billing periods and detects anomalous spikes or estimated-bill
 *   discrepancies without asserting fraud
 * - Protects address and consumer/account identifiers in public views
 * - Exports authority-specific complaint packets & supports offline entry
 * - Enforces zero-PII, role/jurisdiction authorization, and auditable reviews
 */

import { BWSSB_TARIFF, DJB_TARIFF, PMC_TARIFF } from './waterBillTariff.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const WATER_BOARD_AUTHORITIES = {
  PMC_PUNE: {
    ...PMC_TARIFF,
    jurisdiction: 'Pune, Maharashtra',
    sourceUrl: 'https://www.pmc.gov.in/en/water-supply',
    grievanceChannel: 'PMC Care / Water Supply Ward Office',
    isVerifiedRule: true
  },
  DJB_DELHI: {
    ...DJB_TARIFF,
    jurisdiction: 'Delhi',
    sourceUrl: 'https://delhijalboard.delhi.gov.in',
    grievanceChannel: 'DJB Zonal Revenue Office & 1916 Helpline',
    isVerifiedRule: true
  },
  BWSSB_BENGALURU: {
    ...BWSSB_TARIFF,
    jurisdiction: 'Bengaluru, Karnataka',
    sourceUrl: 'https://bwssb.karnataka.gov.in',
    grievanceChannel: 'BWSSB Sub-Division Office & 1916 Helpline',
    isVerifiedRule: true
  },
  UNVERIFIED_ULB: {
    boardKey: 'UNVERIFIED_ULB',
    boardName: 'Other / Unverified Municipal Water Board',
    tariffVersion: 'unverified',
    effectiveDate: null,
    lastVerifiedDate: null,
    jurisdiction: 'Unverified',
    sourceUrl: null,
    grievanceChannel: 'Local Municipal Water Works Desk (Unverified)',
    isVerifiedRule: false
  }
};

export const DISPUTE_STATUS = {
  DRAFT: 'draft',
  SUBMITTED_FOR_INSPECTION: 'submitted_for_inspection',
  INSPECTION_SCHEDULED: 'inspection_scheduled',
  ADJUSTMENT_APPROVED: 'adjustment_approved',
  CLOSED_NO_CHANGE: 'closed_no_change'
};

export const ALLOWED_WATER_INSPECTORS = [
  'water_inspector',
  'billing_officer',
  'operator',
  'admin',
  'reviewer'
];

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/g;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;
const ACCOUNT_ID_RE = /\b(?:acct|account|consumer|kno|ca\s*no)[:#\s-]*[A-Z0-9-]{5,}\b/gi;
const HOUSE_ADDR_RE = /\b(?:house|flat|plot|door)\s*(?:no\.?|#)?\s*[A-Z0-9/-]{1,8}\b/gi;

export function hasForbiddenWaterDisputePII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return AADHAAR_RE.test(str) || PAN_RE.test(str) || SENSITIVE_RE.test(str);
}

export function redactAccountAndAddress(text) {
  return String(text || '')
    .replace(PHONE_RE, '[redacted-phone]')
    .replace(EMAIL_RE, '[redacted-email]')
    .replace(ACCOUNT_ID_RE, '[redacted-account]')
    .replace(HOUSE_ADDR_RE, '[redacted-address]');
}

export function authorizeWaterInspector(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_WATER_INSPECTORS.includes(role)) {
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

export function compareBillingPeriods(readings = []) {
  const sorted = [...readings].sort((a, b) => String(a.readingDate).localeCompare(String(b.readingDate)));
  if (sorted.length < 2) {
    return {
      hasComparison: false,
      anomalies: [],
      summary: 'Add at least two chronological readings to compare billing periods.'
    };
  }

  const latest = sorted[sorted.length - 1];
  const prior = sorted.slice(0, -1);
  const avgConsumption = prior.reduce((sum, r) => sum + Number(r.consumptionKl || 0), 0) / prior.length;
  const avgBill = prior.reduce((sum, r) => sum + Number(r.billedAmountInr || 0), 0) / prior.length;

  const anomalies = [];
  if (avgConsumption > 0 && Number(latest.consumptionKl) > avgConsumption * 1.8) {
    anomalies.push({
      code: 'anomalous_consumption_spike',
      severity: 'review_recommended',
      message: `Latest consumption (${latest.consumptionKl} kL) is more than 1.8x the prior period average (${avgConsumption.toFixed(1)} kL). Request a physical meter check or leak inspection.`
    });
  }
  if (avgBill > 0 && Number(latest.billedAmountInr) > avgBill * 2.0) {
    anomalies.push({
      code: 'anomalous_bill_jump',
      severity: 'review_recommended',
      message: `Latest billed amount (Rs ${latest.billedAmountInr}) is more than 2x the prior average (Rs ${avgBill.toFixed(0)}).`
    });
  }
  if (latest.readingType === 'billed_estimated') {
    anomalies.push({
      code: 'estimated_reading_billed',
      severity: 'info',
      message: 'Latest bill is marked as an estimated reading rather than an actual meter read.'
    });
  }
  if (sorted.length >= 2 && Number(latest.meterValueKl) < Number(sorted[sorted.length - 2].meterValueKl)) {
    anomalies.push({
      code: 'meter_reading_regression',
      severity: 'review_recommended',
      message: 'Reported meter index is lower than the previous chronological reading; verify meter replacement or rollover.'
    });
  }

  return {
    hasComparison: true,
    latestPeriod: latest.readingDate,
    baselineAvgConsumptionKl: Number(avgConsumption.toFixed(2)),
    baselineAvgBillInr: Number(avgBill.toFixed(2)),
    anomalies,
    summary: anomalies.length > 0
      ? `${anomalies.length} billing/meter discrepancy indicator(s) detected for authority review.`
      : 'No anomalous jump detected compared to prior period baseline.'
  };
}

export function generateDisputeComplaintPacket({
  boardKey = 'DJB_DELHI',
  readings = [],
  disputeReason = '',
  maskedConsumerRef = 'XXXX-0000'
}) {
  const board = WATER_BOARD_AUTHORITIES[boardKey] || WATER_BOARD_AUTHORITIES.UNVERIFIED_ULB;
  const sorted = [...readings].sort((a, b) => String(a.readingDate).localeCompare(String(b.readingDate)));
  const comparison = compareBillingPeriods(sorted);

  return {
    packetId: `wbp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    generatedAt: new Date().toISOString(),
    authority: {
      boardKey: board.boardKey,
      boardName: board.boardName,
      jurisdiction: board.jurisdiction,
      sourceUrl: board.sourceUrl,
      effectiveDate: board.effectiveDate,
      lastVerifiedDate: board.lastVerifiedDate,
      grievanceChannel: board.grievanceChannel,
      isVerifiedRule: board.isVerifiedRule
    },
    maskedConsumerRef: redactAccountAndAddress(maskedConsumerRef),
    disputeReason: redactAccountAndAddress(disputeReason),
    readingChronology: sorted.map((r) => ({
      readingDate: r.readingDate,
      readingType: r.readingType,
      meterValueKl: r.meterValueKl,
      consumptionKl: r.consumptionKl,
      billedAmountInr: r.billedAmountInr,
      photoRef: r.photoRef || null
    })),
    comparison,
    inspectionChecklist: [
      'Attach timestamped photo of current meter dial showing serial/index.',
      'Include previous 2 billing cycle receipts for baseline comparison.',
      'Request joint physical meter inspection if billed reading was estimated.'
    ]
  };
}

export class WaterMeterDisputeService {
  constructor({ seed = true } = {}) {
    this.readings = seed
      ? [
          {
            readingId: 'wmr_seed_1',
            boardKey: 'DJB_DELHI',
            readingDate: '2026-10-01',
            readingType: 'billed_actual',
            meterValueKl: 120,
            consumptionKl: 18,
            billedAmountInr: 420,
            photoRef: null,
            notes: 'October actual meter read.'
          },
          {
            readingId: 'wmr_seed_2',
            boardKey: 'DJB_DELHI',
            readingDate: '2026-11-01',
            readingType: 'billed_estimated',
            meterValueKl: 162,
            consumptionKl: 42,
            billedAmountInr: 1380,
            photoRef: null,
            notes: 'November bill issued on estimated reading.'
          }
        ]
      : [];
    this.disputes = [];
    this.auditLog = [];
  }

  addReading({
    boardKey = 'DJB_DELHI',
    readingDate,
    readingType = 'user_actual',
    meterValueKl,
    consumptionKl = 0,
    billedAmountInr = 0,
    photoRef = null,
    notes = ''
  }) {
    if (!readingDate || meterValueKl === undefined || meterValueKl === null || Number(meterValueKl) < 0) {
      throw new Error('Valid readingDate and non-negative meterValueKl are required.');
    }
    if (hasForbiddenWaterDisputePII({ notes, photoRef })) {
      throw new Error('Rejected: Aadhaar, PAN, OTP, password, or biometric data is strictly prohibited.');
    }
    let safePhoto = null;
    if (photoRef) {
      safePhoto = safeHttpUrl(photoRef) || (String(photoRef).startsWith('local-ref:') ? String(photoRef).slice(0, 80) : null);
      if (!safePhoto) {
        throw new Error('Invalid photoRef: use an http/https URL or local-ref:<id>.');
      }
    }

    const record = {
      readingId: `wmr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      boardKey,
      readingDate: String(readingDate).slice(0, 10),
      readingType,
      meterValueKl: Number(meterValueKl),
      consumptionKl: Number(consumptionKl) || 0,
      billedAmountInr: Number(billedAmountInr) || 0,
      photoRef: safePhoto,
      notes: redactAccountAndAddress(String(notes || '').slice(0, 200)),
      recordCategory: readingType === 'user_actual' ? 'citizen_entered' : 'billed_record'
    };

    this.readings.push(record);
    this.readings.sort((a, b) => String(a.readingDate).localeCompare(String(b.readingDate)));
    return { ...record };
  }

  submitDispute({ boardKey = 'DJB_DELHI', disputeReason, maskedConsumerRef = 'XXXX-0000' }) {
    if (!disputeReason || String(disputeReason).trim().length < 10) {
      throw new Error('disputeReason (min 10 characters) is required.');
    }
    if (hasForbiddenWaterDisputePII({ disputeReason, maskedConsumerRef })) {
      throw new Error('Rejected: Aadhaar, PAN, OTP, password, or biometric data is strictly prohibited.');
    }

    const board = WATER_BOARD_AUTHORITIES[boardKey] || WATER_BOARD_AUTHORITIES.UNVERIFIED_ULB;
    const boardReadings = this.readings.filter((r) => r.boardKey === boardKey);
    const packet = generateDisputeComplaintPacket({
      boardKey,
      readings: boardReadings,
      disputeReason,
      maskedConsumerRef
    });

    const dispute = {
      disputeId: `wbd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      boardKey: board.boardKey,
      jurisdiction: board.jurisdiction,
      status: DISPUTE_STATUS.SUBMITTED_FOR_INSPECTION,
      disputeReason: redactAccountAndAddress(disputeReason),
      maskedConsumerRef: redactAccountAndAddress(maskedConsumerRef),
      packet,
      createdAt: new Date().toISOString()
    };

    this.disputes.unshift(dispute);
    return { ...dispute };
  }

  reviewDispute({ disputeId, decision, inspectorNotes = '', actor }) {
    const dispute = this.disputes.find((d) => d.disputeId === disputeId);
    if (!dispute) {
      throw new Error('Dispute record not found.');
    }
    const auth = authorizeWaterInspector(actor, dispute.jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized dispute review: ${auth.reason}`);
    }
    if (hasForbiddenWaterDisputePII(inspectorNotes)) {
      throw new Error('Rejected: inspector notes must not contain forbidden PII.');
    }
    const allowed = [
      DISPUTE_STATUS.INSPECTION_SCHEDULED,
      DISPUTE_STATUS.ADJUSTMENT_APPROVED,
      DISPUTE_STATUS.CLOSED_NO_CHANGE
    ];
    if (!allowed.includes(decision)) {
      throw new Error('Invalid dispute review decision.');
    }

    const nowIso = new Date().toISOString();
    dispute.status = decision;
    dispute.inspectorNotes = redactAccountAndAddress(inspectorNotes);
    dispute.reviewedAt = nowIso;

    this.auditLog.unshift({
      auditId: `wba_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'water_dispute_reviewed',
      disputeId,
      decision,
      jurisdiction: dispute.jurisdiction,
      actorRole: actor.role,
      timestamp: nowIso
    });

    return { ...dispute };
  }

  getDashboardState(boardKey = 'DJB_DELHI') {
    const board = WATER_BOARD_AUTHORITIES[boardKey] || WATER_BOARD_AUTHORITIES.UNVERIFIED_ULB;
    const readings = this.readings
      .filter((r) => r.boardKey === boardKey)
      .sort((a, b) => String(a.readingDate).localeCompare(String(b.readingDate)));
    return {
      authority: board,
      readings,
      comparison: compareBillingPeriods(readings),
      disputes: this.disputes.filter((d) => d.boardKey === boardKey)
    };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const waterMeterDisputeService = new WaterMeterDisputeService({ seed: true });
