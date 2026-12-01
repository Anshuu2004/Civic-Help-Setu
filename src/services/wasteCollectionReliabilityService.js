/**
 * wasteCollectionReliabilityService.js
 *
 * Household Waste Collection Missed-Pickup Reliability Tracker (#1408)
 *
 * - Ward & route-level collection schedule versions with provenance (sourceUrl,
 *   jurisdiction, effectiveDate, lastVerifiedAt)
 * - Resident missed-pickup observations with automatic duplicate clustering by
 *   (wardId, routeCode, missedDate, wasteStream)
 * - Authority response history & operator resolution workflow (distinct from
 *   general litter/dumping reporting)
 * - Aggregate reliability metrics separating verified schedules from community reports
 * - Role/jurisdiction authorization, zero-PII enforcement, and append-only audit log
 */

import { safeHttpUrl } from '../utils/safeContent.js';

export const WASTE_STREAMS = ['wet', 'dry', 'sanitary_reject', 'mixed'];

export const RESOLUTION_STATUS = {
  REPORTED: 'reported',
  ACKNOWLEDGED: 'acknowledged',
  RECOVERY_DISPATCHED: 'dispatched_recovery_van',
  RESOLVED_COLLECTED: 'resolved_collected',
  DISPUTED_UNVERIFIED: 'unverified_disputed'
};

export const ALLOWED_SANITATION_ROLES = [
  'sanitation_officer',
  'ward_supervisor',
  'contractor_lead',
  'operator',
  'admin',
  'reviewer'
];

const AADHAAR_RE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{9}\b/;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const SENSITIVE_RE = /\b(?:otp|password|biometric|fingerprint|iris)\b/i;

export function hasForbiddenWastePII(payload) {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  return (
    AADHAAR_RE.test(str) ||
    PAN_RE.test(str) ||
    PHONE_RE.test(str) ||
    EMAIL_RE.test(str) ||
    SENSITIVE_RE.test(str)
  );
}

export function authorizeSanitationActor(actor, targetJurisdiction) {
  if (!actor || !actor.userId) {
    return { allowed: false, reason: 'authentication_required' };
  }
  const role = String(actor.role || '').toLowerCase();
  if (!ALLOWED_SANITATION_ROLES.includes(role)) {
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

function createSeededSchedules() {
  return [
    {
      scheduleId: 'sched_blr_151_v2',
      wardId: 'BLR-W151',
      wardName: 'Koramangala Ward 151',
      routeCode: 'KRM-R04',
      jurisdiction: 'Bengaluru, Karnataka',
      collectionDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      timeWindow: '07:00 AM - 09:30 AM',
      wasteStreams: ['wet', 'dry', 'sanitary_reject'],
      version: 2,
      scheduledPickupsPerMonth: 26,
      isVerifiedSchedule: true,
      sourceUrl: 'https://bbmp.gov.in/swm-schedules',
      effectiveDate: '2026-02-01',
      lastVerifiedAt: '2026-11-25T08:00:00Z'
    },
    {
      scheduleId: 'sched_del_s12_v1',
      wardId: 'DEL-S12',
      wardName: 'Saket Ward S-12',
      routeCode: 'SKT-R02',
      jurisdiction: 'South Delhi, Delhi',
      collectionDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      timeWindow: '08:00 AM - 10:30 AM',
      wasteStreams: ['wet', 'dry'],
      version: 1,
      scheduledPickupsPerMonth: 26,
      isVerifiedSchedule: true,
      sourceUrl: 'https://mcdonline.nic.in',
      effectiveDate: '2026-01-15',
      lastVerifiedAt: '2026-11-20T09:15:00Z'
    },
    {
      scheduleId: 'sched_mum_gn_v0',
      wardId: 'MUM-GN05',
      wardName: 'Dadar East Ward G/N-05',
      routeCode: 'DDR-R01',
      jurisdiction: 'Mumbai, Maharashtra',
      collectionDays: ['Unverified'],
      timeWindow: 'Unverified — confirm with ward SWM office',
      wasteStreams: ['mixed'],
      version: 0,
      scheduledPickupsPerMonth: 26,
      isVerifiedSchedule: false,
      sourceUrl: null,
      effectiveDate: null,
      lastVerifiedAt: null
    }
  ];
}

function createSeededClusters() {
  return [
    {
      clusterId: 'DEL-S12:SKT-R02:2026-11-30:wet',
      wardId: 'DEL-S12',
      wardName: 'Saket Ward S-12',
      routeCode: 'SKT-R02',
      jurisdiction: 'South Delhi, Delhi',
      missedDate: '2026-11-30',
      wasteStream: 'wet',
      observationCount: 4,
      recordCategory: 'community_observation_cluster',
      resolutionStatus: RESOLUTION_STATUS.RESOLVED_COLLECTED,
      latestNotes: 'Morning auto-tipper skipped Block J lane; cleared at 03:15 PM.',
      authorityResponseHistory: [
        {
          responseId: 'resp_seed_1',
          status: RESOLUTION_STATUS.RECOVERY_DISPATCHED,
          note: 'Backup tipper vehicle dispatched from Saket depot.',
          actorRole: 'sanitation_officer',
          timestamp: '2026-11-30T07:30:00Z'
        },
        {
          responseId: 'resp_seed_2',
          status: RESOLUTION_STATUS.RESOLVED_COLLECTED,
          note: 'Route SKT-R02 wet waste cleared and logged.',
          actorRole: 'sanitation_officer',
          timestamp: '2026-11-30T09:45:00Z'
        }
      ],
      createdAt: '2026-11-30T05:30:00Z',
      updatedAt: '2026-11-30T09:45:00Z'
    }
  ];
}

export class WasteCollectionReliabilityService {
  constructor({ seed = true } = {}) {
    this.schedules = seed ? createSeededSchedules() : [];
    this.clusters = seed ? createSeededClusters() : [];
    this.auditLog = [];
  }

  publishScheduleVersion({
    wardId,
    wardName,
    routeCode,
    jurisdiction,
    collectionDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    timeWindow,
    wasteStreams = ['wet', 'dry'],
    scheduledPickupsPerMonth = 26,
    sourceUrl,
    effectiveDate,
    actor
  }) {
    const auth = authorizeSanitationActor(actor, jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized schedule update: ${auth.reason}`);
    }
    if (!wardId || !wardName || !routeCode || !timeWindow) {
      throw new Error('wardId, wardName, routeCode, and timeWindow are required.');
    }
    if (hasForbiddenWastePII({ wardId, wardName, routeCode, timeWindow, jurisdiction })) {
      throw new Error('Rejected: schedule contains forbidden PII.');
    }
    const safeUrl = safeHttpUrl(sourceUrl);
    if (!safeUrl) {
      throw new Error('Invalid sourceUrl: official schedule versions require a valid http/https URL.');
    }

    const existingVersions = this.schedules.filter(
      (s) => s.wardId === wardId && s.routeCode === routeCode
    );
    const nextVersion = existingVersions.reduce((max, s) => Math.max(max, s.version || 0), 0) + 1;
    const nowIso = new Date().toISOString();

    const schedule = {
      scheduleId: `sched_${wardId}_${routeCode}_v${nextVersion}`,
      wardId,
      wardName,
      routeCode,
      jurisdiction: jurisdiction || 'Unverified',
      collectionDays,
      timeWindow,
      wasteStreams,
      version: nextVersion,
      scheduledPickupsPerMonth: Number(scheduledPickupsPerMonth) || 26,
      isVerifiedSchedule: true,
      sourceUrl: safeUrl,
      effectiveDate: effectiveDate || nowIso.slice(0, 10),
      lastVerifiedAt: nowIso
    };

    this.schedules.unshift(schedule);
    this.auditLog.unshift({
      auditId: `wca_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'schedule_version_published',
      wardId,
      routeCode,
      version: nextVersion,
      jurisdiction: schedule.jurisdiction,
      actorRole: actor.role,
      timestamp: nowIso
    });

    return { ...schedule };
  }

  reportMissedPickup({
    wardId,
    wardName = '',
    routeCode,
    jurisdiction = 'Unverified',
    missedDate,
    wasteStream = 'mixed',
    notes = ''
  }) {
    if (!wardId || !routeCode || !missedDate) {
      throw new Error('wardId, routeCode, and missedDate are required.');
    }
    if (!WASTE_STREAMS.includes(wasteStream)) {
      throw new Error('Invalid wasteStream.');
    }
    if (hasForbiddenWastePII({ wardId, routeCode, notes, jurisdiction })) {
      throw new Error('Rejected: observation must not contain Aadhaar, PAN, phone, email, OTP, or biometrics.');
    }

    const clusterId = `${wardId}:${routeCode}:${missedDate}:${wasteStream}`;
    const existing = this.clusters.find((c) => c.clusterId === clusterId);
    const nowIso = new Date().toISOString();

    if (existing) {
      existing.observationCount += 1;
      if (notes) existing.latestNotes = String(notes).slice(0, 200);
      existing.updatedAt = nowIso;
      return { clustered: true, cluster: { ...existing } };
    }

    const sched = this.schedules.find((s) => s.wardId === wardId && s.routeCode === routeCode);
    const cluster = {
      clusterId,
      wardId,
      wardName: wardName || sched?.wardName || wardId,
      routeCode,
      jurisdiction: sched?.jurisdiction || jurisdiction,
      missedDate,
      wasteStream,
      observationCount: 1,
      recordCategory: 'community_observation_cluster',
      resolutionStatus: RESOLUTION_STATUS.REPORTED,
      latestNotes: String(notes || 'Missed scheduled household collection observed.').slice(0, 200),
      authorityResponseHistory: [],
      createdAt: nowIso,
      updatedAt: nowIso
    };

    this.clusters.unshift(cluster);
    return { clustered: false, cluster: { ...cluster } };
  }

  respondToCluster({ clusterId, status, note, actor }) {
    const cluster = this.clusters.find((c) => c.clusterId === clusterId);
    if (!cluster) {
      throw new Error('Missed-pickup cluster not found.');
    }
    const auth = authorizeSanitationActor(actor, cluster.jurisdiction);
    if (!auth.allowed) {
      throw new Error(`Unauthorized authority response: ${auth.reason}`);
    }
    if (!Object.values(RESOLUTION_STATUS).includes(status)) {
      throw new Error('Invalid resolution status.');
    }
    if (hasForbiddenWastePII(note)) {
      throw new Error('Rejected: response note must not contain PII.');
    }

    const nowIso = new Date().toISOString();
    const entry = {
      responseId: `resp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      status,
      note: String(note || '').slice(0, 200),
      actorRole: actor.role,
      timestamp: nowIso
    };

    cluster.resolutionStatus = status;
    cluster.authorityResponseHistory.push(entry);
    cluster.updatedAt = nowIso;

    this.auditLog.unshift({
      auditId: `wca_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'missed_pickup_response_recorded',
      clusterId,
      status,
      jurisdiction: cluster.jurisdiction,
      actorRole: actor.role,
      timestamp: nowIso
    });

    return { ...cluster };
  }

  getWardReliabilityMetrics(wardId = null) {
    const targetSchedules = wardId
      ? this.schedules.filter((s) => s.wardId === wardId)
      : this.schedules;

    // Deduplicate to latest version per (wardId, routeCode)
    const latestByRoute = new Map();
    for (const s of targetSchedules) {
      const key = `${s.wardId}:${s.routeCode}`;
      const prev = latestByRoute.get(key);
      if (!prev || (s.version || 0) > (prev.version || 0)) {
        latestByRoute.set(key, s);
      }
    }

    return Array.from(latestByRoute.values()).map((sched) => {
      const routeClusters = this.clusters.filter(
        (c) => c.wardId === sched.wardId && c.routeCode === sched.routeCode
      );
      const missedCount = routeClusters.length;
      const resolvedCount = routeClusters.filter(
        (c) => c.resolutionStatus === RESOLUTION_STATUS.RESOLVED_COLLECTED
      ).length;
      const baseline = Math.max(1, sched.scheduledPickupsPerMonth || 26);
      const onTimeReliabilityPercent = Math.max(
        0,
        Math.round(((baseline - missedCount) / baseline) * 100)
      );
      const resolutionRatePercent = missedCount === 0
        ? 100
        : Math.round((resolvedCount / missedCount) * 100);

      return {
        wardId: sched.wardId,
        wardName: sched.wardName,
        routeCode: sched.routeCode,
        scheduleVersion: sched.version,
        isVerifiedSchedule: sched.isVerifiedSchedule,
        scheduledPickupsPerMonth: baseline,
        missedClusterCount: missedCount,
        resolvedClusterCount: resolvedCount,
        onTimeReliabilityPercent,
        resolutionRatePercent
      };
    });
  }

  listDashboardData({ wardId = 'all' } = {}) {
    const schedules = wardId === 'all'
      ? this.schedules
      : this.schedules.filter((s) => s.wardId === wardId);
    const clusters = wardId === 'all'
      ? this.clusters
      : this.clusters.filter((c) => c.wardId === wardId);
    const metrics = this.getWardReliabilityMetrics(wardId === 'all' ? null : wardId);

    return {
      schedules: schedules.map((s) => ({ ...s })),
      clusters: clusters.map((c) => ({ ...c })),
      metrics
    };
  }

  getAuditLog() {
    return [...this.auditLog];
  }
}

export const wasteCollectionReliabilityService = new WasteCollectionReliabilityService({ seed: true });
