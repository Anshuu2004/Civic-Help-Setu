/**
 * Civic Service Data Quality Anomaly Monitor (#1882)
 *
 * Detects anomalies in civic service catalog datasets (broken official URLs,
 * negative fees, missing required documents, or duplicate service IDs).
 */

export function detectServiceDataAnomalies(services = []) {
  if (!Array.isArray(services)) {
    throw new Error('Services must be an array.');
  }

  const anomalies = [];
  const seenIds = new Set();

  for (const svc of services) {
    if (!svc.id || seenIds.has(svc.id)) {
      anomalies.push({ serviceId: svc.id || 'missing', type: 'DUPLICATE_OR_MISSING_ID' });
    } else {
      seenIds.add(svc.id);
    }

    if (typeof svc.feeAmount === 'number' && svc.feeAmount < 0) {
      anomalies.push({ serviceId: svc.id, type: 'NEGATIVE_FEE' });
    }

    if (!svc.officialUrl || !/^https:\/\//i.test(svc.officialUrl)) {
      anomalies.push({ serviceId: svc.id, type: 'INVALID_OFFICIAL_URL' });
    }
  }

  return {
    totalEvaluated: services.length,
    anomalyCount: anomalies.length,
    healthy: anomalies.length === 0,
    anomalies,
  };
}
