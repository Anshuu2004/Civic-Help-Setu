/**
 * Civic Service Status Data Freshness SLA Service (#1899)
 *
 * Tracks and enforces data freshness SLAs for civic service status feeds,
 * flagging stale or breached records and surfacing verified source timestamps.
 */

export const FRESHNESS_TIERS = Object.freeze({
  CRITICAL_REALTIME: { maxAgeMinutes: 15, label: 'CRITICAL_REALTIME' },
  STANDARD_DAILY: { maxAgeMinutes: 1440, label: 'STANDARD_DAILY' },
  WEEKLY_DIRECTORY: { maxAgeMinutes: 10080, label: 'WEEKLY_DIRECTORY' },
});

export const SLA_STATUS = Object.freeze({
  COMPLIANT: 'COMPLIANT',
  WARNING: 'WARNING',
  BREACHED: 'BREACHED',
  UNKNOWN: 'UNKNOWN',
});

/**
 * Evaluates a single service status record against its freshness SLA tier.
 */
export function evaluateServiceFreshnessSla(record, now = new Date()) {
  if (!record || !record.serviceId) {
    throw new Error('Service record must include serviceId.');
  }

  const tier = FRESHNESS_TIERS[record.slaTier] || FRESHNESS_TIERS.STANDARD_DAILY;
  const lastVerifiedMs = Date.parse(record.lastVerifiedAt);

  if (Number.isNaN(lastVerifiedMs)) {
    return {
      serviceId: record.serviceId,
      slaTier: tier.label,
      status: SLA_STATUS.UNKNOWN,
      ageMinutes: null,
      maxAgeMinutes: tier.maxAgeMinutes,
    };
  }

  const ageMinutes = Math.max(0, Math.round((now.getTime() - lastVerifiedMs) / 60000));
  let status = SLA_STATUS.COMPLIANT;

  if (ageMinutes > tier.maxAgeMinutes) {
    status = SLA_STATUS.BREACHED;
  } else if (ageMinutes >= tier.maxAgeMinutes * 0.8) {
    status = SLA_STATUS.WARNING;
  }

  return {
    serviceId: record.serviceId,
    slaTier: tier.label,
    status,
    ageMinutes,
    maxAgeMinutes: tier.maxAgeMinutes,
  };
}

/**
 * Generates an aggregate freshness SLA compliance summary across all monitored services.
 */
export function auditFreshnessSlaBatch(records = [], now = new Date()) {
  if (!Array.isArray(records) || records.length === 0) {
    return { total: 0, compliant: 0, warning: 0, breached: 0, compliancePct: 100, results: [] };
  }

  const results = records.map((r) => evaluateServiceFreshnessSla(r, now));
  const compliant = results.filter((r) => r.status === SLA_STATUS.COMPLIANT).length;
  const warning = results.filter((r) => r.status === SLA_STATUS.WARNING).length;
  const breached = results.filter((r) => r.status === SLA_STATUS.BREACHED).length;
  const compliancePct = Number((((compliant + warning) / results.length) * 100).toFixed(2));

  return {
    total: results.length,
    compliant,
    warning,
    breached,
    compliancePct,
    results,
  };
}
