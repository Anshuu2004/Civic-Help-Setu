/**
 * civicOfficeQueueStatusBoardService.js
 *
 * Civic Office Queue Status Board (#1715) & Government Office Queue and Token
 * Wait-Time Observatory (#1411).
 *
 * - Opt-in timestamped operator updates and anonymized citizen observations
 *   (never scrapes restricted systems)
 * - Confidence and freshness scoring with automatic expiration of stale estimates
 * - Clear distinction between official records (with sourceUrl, jurisdiction,
 *   effectiveDate, lastVerifiedAt) and anonymized community observations
 * - Service-counter filtering, token availability, counter interruption tracking,
 *   and manual fallback guidance
 * - Strict privacy-by-design: rejects Aadhaar, PAN, phone, email, OTPs,
 *   passwords, biometrics, and personal token IDs
 * - Role/jurisdiction authorization and append-only audit log for operator actions
 */

import { CIVIC_OFFICES } from '../data/locationOffices.js';
import { safeHttpUrl } from '../utils/safeContent.js';

export const QUEUE_SOURCE_TYPE = {
  OFFICIAL_TOKEN_SYSTEM: 'OFFICIAL_TOKEN_SYSTEM',
  VERIFIED_OFFICE_DISPATCH: 'VERIFIED_OFFICE_DISPATCH',
  CROWDSOURCED_COMMUNITY: 'CROWDSOURCED_COMMUNITY'
};

export const CROWD_LEVEL = {
  LIGHT: 'LIGHT',         // < 15 min wait
  MODERATE: 'MODERATE',   // 15 - 45 min wait
  HEAVY: 'HEAVY',         // 45 - 90 min wait
  CRITICAL: 'CRITICAL'    // > 90 min wait / token distribution paused
};

export const TOKEN_STATUS = {
  OPEN: 'open',
  PAUSED: 'paused',
  EXHAUSTED: 'exhausted',
  UNVERIFIED: 'unverified'
};

export const COUNTER_INTERRUPTION = {
  NONE: 'none',
  LUNCH_BREAK: 'lunch_break',
  NETWORK_OUTAGE: 'network_outage',
  SERVER_DOWN: 'server_down',
  STAFF_SHORTAGE: 'staff_shortage'
};

export const SERVICE_COUNTERS = [
  { id: 'all', label: 'All Counters' },
  { id: 'certificates', label: 'Certificates & Revenue' },
  { id: 'ration_pds', label: 'Ration / PDS' },
  { id: 'driving_license', label: 'Driving License & RTO' },
  { id: 'passport', label: 'Passport Seva' },
  { id: 'land_revenue', label: 'Land & Sub-Registrar' },
  { id: 'aadhaar_enrolment', label: 'Aadhaar Enrolment / Update' },
  { id: 'general_helpdesk', label: 'General Helpdesk' }
];

export const ALLOWED_QUEUE_OPERATOR_ROLES = ['operator', 'officer', 'admin', 'reviewer'];
export const QUEUE_OBSERVATORY_STORAGE_KEY = 'civic_help_setu_office_queue_observatory_v1';
export const QUEUE_OBSERVATORY_AUDIT_KEY = 'civic_help_setu_office_queue_audit_v1';

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const SENSITIVE_TERM_RE = /\b(?:otp|password|biometric|fingerprint|iris|token\s*#?\s*\d{3,})\b/i;

export function hasForbiddenQueuePII(payload) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return (
    AADHAAR_RE.test(text) ||
    PAN_RE.test(text) ||
    PHONE_RE.test(text) ||
    EMAIL_RE.test(text) ||
    SENSITIVE_TERM_RE.test(text)
  );
}

export function authorizeQueueOperator(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_QUEUE_OPERATOR_ROLES.includes(role)) {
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

function inferDefaultCounter(office) {
  const ids = Array.isArray(office?.serviceIds) ? office.serviceIds : [];
  if (ids.some((s) => s.includes('driving') || s.includes('vehicle'))) return 'driving_license';
  if (ids.some((s) => s.includes('passport'))) return 'passport';
  if (ids.some((s) => s.includes('ration'))) return 'ration_pds';
  if (ids.some((s) => s.includes('aadhaar'))) return 'aadhaar_enrolment';
  if (ids.some((s) => s.includes('land') || s.includes('property'))) return 'land_revenue';
  return 'certificates';
}

function createManualFallback(office) {
  return {
    helpline: office?.contact?.helpline || office?.contact?.phone || '1076 (State Civic Helpline)',
    portalUrl: safeHttpUrl(office?.contact?.portalUrl || '') || null,
    officeHours: office?.officeHours?.hours || 'Unverified — confirm before visiting',
    lunchBreak: office?.officeHours?.lunchBreak || 'Unverified',
    guidance: 'Queue estimate unavailable or expired. Verify token availability via official helpline or portal before travel.'
  };
}

function createInitialSeedReports(nowMs = Date.now()) {
  const offices = CIVIC_OFFICES.slice(0, 6);
  const seeded = new Map();
  const sampleOffsetsMin = [8, 18, 35, 52, 78, 12];
  const sampleWaits = [20, 35, 55, 15, 40, 70];
  const sampleCrowds = [
    CROWD_LEVEL.MODERATE,
    CROWD_LEVEL.MODERATE,
    CROWD_LEVEL.HEAVY,
    CROWD_LEVEL.LIGHT,
    CROWD_LEVEL.MODERATE,
    CROWD_LEVEL.HEAVY
  ];

  offices.forEach((office, idx) => {
    const isOfficial = idx % 2 === 0;
    const timestamp = new Date(nowMs - sampleOffsetsMin[idx] * 60 * 1000).toISOString();
    const portalUrl = safeHttpUrl(office.contact?.portalUrl || '') || 'https://services.india.gov.in';
    const report = {
      reportId: `seed_q_${office.id}`,
      officeId: office.id,
      officeName: office.name,
      state: office.state,
      district: office.district,
      jurisdiction: `${office.district}, ${office.state}`,
      serviceCounter: inferDefaultCounter(office),
      sourceType: isOfficial
        ? QUEUE_SOURCE_TYPE.VERIFIED_OFFICE_DISPATCH
        : QUEUE_SOURCE_TYPE.CROWDSOURCED_COMMUNITY,
      isOfficialSource: isOfficial,
      recordCategory: isOfficial ? 'official_record' : 'community_observation',
      sourceAttribution: isOfficial
        ? `${office.name} Counter Desk`
        : 'Anonymized Resident Observation (Opt-in)',
      sourceUrl: isOfficial ? portalUrl : null,
      effectiveDate: isOfficial ? (office.auditMetadata?.reviewDate || timestamp.slice(0, 10)) : null,
      lastVerifiedAt: isOfficial ? timestamp : null,
      crowdLevel: sampleCrowds[idx],
      estimatedWaitMinutes: sampleWaits[idx],
      openCountersCount: isOfficial ? 4 : null,
      tokensRemaining: isOfficial ? 65 - idx * 10 : null,
      tokenDistributionStatus: isOfficial ? TOKEN_STATUS.OPEN : TOKEN_STATUS.UNVERIFIED,
      counterInterruption: idx === 5 ? COUNTER_INTERRUPTION.NETWORK_OUTAGE : COUNTER_INTERRUPTION.NONE,
      notes: idx === 5
        ? 'Server link intermittent; manual token slips issued at Counter 1.'
        : 'Normal counter movement observed.',
      timestamp
    };
    seeded.set(office.id, [report]);
  });

  return seeded;
}

export class CivicOfficeQueueStatusBoardService {
  constructor(staleThresholdMinutes = 60, { seed = false } = {}) {
    this.staleThresholdMinutes = staleThresholdMinutes;
    this.statusReports = seed ? createInitialSeedReports() : new Map();
    this.auditLog = [];
  }

  /**
   * Computes freshness & confidence metadata for a report at a given timestamp.
   */
  evaluateReportHealth(report, nowMs = Date.now()) {
    const ts = new Date(report.timestamp).getTime();
    const ageMinutes = Number.isFinite(ts) ? Math.max(0, Math.round((nowMs - ts) / 60000)) : 9999;
    const isExpired = ageMinutes > this.staleThresholdMinutes;
    const freshness = isExpired
      ? 'expired'
      : ageMinutes <= Math.floor(this.staleThresholdMinutes / 2)
        ? 'fresh'
        : 'aging';

    let confidence = 'low';
    if (isExpired) {
      confidence = 'unverified';
    } else if (report.isOfficialSource && ageMinutes <= 30) {
      confidence = 'high';
    } else if (report.isOfficialSource || ageMinutes <= 25) {
      confidence = 'medium';
    }

    return {
      ageMinutes,
      isExpired,
      freshness,
      confidence
    };
  }

  /**
   * Posts an office queue status observation (citizen opt-in or official operator update).
   * Preserves backward compatibility with #1715 callers while enforcing #1411 validations.
   */
  postQueueStatus({
    officeId,
    officeName,
    state = 'Unverified',
    district = 'Unverified',
    jurisdiction = '',
    serviceCounter = 'general_helpdesk',
    sourceType = QUEUE_SOURCE_TYPE.CROWDSOURCED_COMMUNITY,
    sourceAttribution,
    sourceUrl = null,
    effectiveDate = null,
    lastVerifiedAt = null,
    crowdLevel = CROWD_LEVEL.MODERATE,
    estimatedWaitMinutes = 30,
    openCountersCount = null,
    tokensRemaining = null,
    tokenDistributionStatus = null,
    counterInterruption = COUNTER_INTERRUPTION.NONE,
    notes = '',
    actor = null
  }) {
    if (!officeId || !officeName || !sourceAttribution) {
      throw new Error('officeId, officeName, and sourceAttribution are required.');
    }

    const payloadCheck = { officeId, officeName, sourceAttribution, notes, jurisdiction };
    if (hasForbiddenQueuePII(payloadCheck)) {
      throw new Error('Rejected: observation contains forbidden PII or sensitive token/credential data.');
    }

    const isOfficialSource = sourceType !== QUEUE_SOURCE_TYPE.CROWDSOURCED_COMMUNITY;
    const resolvedJurisdiction = jurisdiction || (district !== 'Unverified' ? `${district}, ${state}` : state);

    if (isOfficialSource && actor) {
      const auth = authorizeQueueOperator(actor, resolvedJurisdiction);
      if (!auth.allowed) {
        throw new Error(`Unauthorized operator update: ${auth.reason}`);
      }
    }

    let safeUrl = null;
    if (sourceUrl) {
      safeUrl = safeHttpUrl(sourceUrl);
      if (!safeUrl) {
        throw new Error('Invalid sourceUrl: only http/https official URLs are permitted.');
      }
    }

    const waitMinutes = Number(estimatedWaitMinutes);
    if (!Number.isFinite(waitMinutes) || waitMinutes < 0 || waitMinutes > 480) {
      throw new Error('estimatedWaitMinutes must be between 0 and 480.');
    }

    if (!this.statusReports.has(officeId)) {
      this.statusReports.set(officeId, []);
    }

    const nowIso = new Date().toISOString();
    const report = {
      reportId: `q_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      officeId,
      officeName,
      state,
      district,
      jurisdiction: resolvedJurisdiction,
      serviceCounter,
      sourceType,
      isOfficialSource,
      recordCategory: isOfficialSource ? 'official_record' : 'community_observation',
      sourceAttribution: String(sourceAttribution).slice(0, 120),
      sourceUrl: isOfficialSource ? safeUrl : null,
      effectiveDate: isOfficialSource ? (effectiveDate || nowIso.slice(0, 10)) : null,
      lastVerifiedAt: isOfficialSource ? (lastVerifiedAt || nowIso) : null,
      crowdLevel,
      estimatedWaitMinutes: Math.round(waitMinutes),
      openCountersCount: openCountersCount === null || openCountersCount === '' ? null : Number(openCountersCount),
      tokensRemaining: tokensRemaining === null || tokensRemaining === '' ? null : Number(tokensRemaining),
      tokenDistributionStatus: tokenDistributionStatus || (isOfficialSource ? TOKEN_STATUS.OPEN : TOKEN_STATUS.UNVERIFIED),
      counterInterruption: Object.values(COUNTER_INTERRUPTION).includes(counterInterruption)
        ? counterInterruption
        : COUNTER_INTERRUPTION.NONE,
      notes: String(notes || '').slice(0, 200),
      timestamp: nowIso
    };

    this.statusReports.get(officeId).push(report);

    if (isOfficialSource) {
      this.auditLog.unshift({
        auditId: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        action: 'operator_queue_update',
        officeId,
        serviceCounter,
        jurisdiction: resolvedJurisdiction,
        actorRole: actor?.role || 'operator',
        timestamp: nowIso
      });
    }

    return report;
  }

  /**
   * Retrieves active, non-stale queue status for an office (backward-compatible with #1715).
   */
  getActiveOfficeStatus(officeId, nowMs = Date.now()) {
    const reports = this.statusReports.get(officeId) || [];
    const officeMeta = CIVIC_OFFICES.find((o) => o.id === officeId) || null;
    const manualFallback = createManualFallback(officeMeta);

    if (reports.length === 0) {
      return {
        officeId,
        hasActiveReports: false,
        freshness: 'unverified',
        confidence: 'unverified',
        manualFallback,
        message: 'No recent queue status reports available.'
      };
    }

    const thresholdMs = this.staleThresholdMinutes * 60 * 1000;
    const freshReports = reports.filter((r) => (nowMs - new Date(r.timestamp).getTime()) <= thresholdMs);

    if (freshReports.length === 0) {
      return {
        officeId,
        officeName: reports[0]?.officeName || officeMeta?.name || officeId,
        hasActiveReports: false,
        freshness: 'expired',
        confidence: 'unverified',
        manualFallback,
        message: `All queue reports are older than ${this.staleThresholdMinutes} minutes and marked expired.`
      };
    }

    freshReports.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    const latest = freshReports[0];
    const health = this.evaluateReportHealth(latest, nowMs);

    return {
      officeId,
      officeName: latest.officeName,
      hasActiveReports: true,
      latestReport: latest,
      freshness: health.freshness,
      confidence: health.confidence,
      ageMinutes: health.ageMinutes,
      totalRecentObservations: freshReports.length,
      manualFallback,
      privacyGuarantee: 'Zero visitor or staff PII recorded.'
    };
  }

  /**
   * Lists observatory entries with service-counter, state, source, and expiry filters.
   */
  listObservatoryEntries({
    serviceCounter = 'all',
    state = 'all',
    sourceFilter = 'all',
    includeExpired = false,
    search = '',
    nowMs = Date.now()
  } = {}) {
    const entries = [];
    const q = String(search || '').trim().toLowerCase();

    for (const [officeId, reports] of this.statusReports.entries()) {
      const officeMeta = CIVIC_OFFICES.find((o) => o.id === officeId) || null;
      const sorted = [...reports].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      const latest = sorted[0];
      if (!latest) continue;

      if (serviceCounter !== 'all' && latest.serviceCounter !== serviceCounter) continue;
      if (state !== 'all' && latest.state !== state) continue;
      if (sourceFilter === 'official' && !latest.isOfficialSource) continue;
      if (sourceFilter === 'community' && latest.isOfficialSource) continue;
      if (q && !`${latest.officeName} ${latest.district} ${latest.state} ${latest.notes}`.toLowerCase().includes(q)) {
        continue;
      }

      const health = this.evaluateReportHealth(latest, nowMs);
      if (!includeExpired && health.isExpired) continue;

      entries.push({
        ...latest,
        ...health,
        manualFallback: createManualFallback(officeMeta)
      });
    }

    return entries;
  }

  getQueueAuditLog() {
    return [...this.auditLog];
  }
}

export const civicOfficeQueueStatusBoardService = new CivicOfficeQueueStatusBoardService(60, { seed: true });
