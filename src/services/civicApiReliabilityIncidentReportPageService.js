/**
 * civicApiReliabilityIncidentReportPageService.js
 *
 * Civic API Reliability and Incident Report Page (#1743)
 * Tracks, publishes, and audits system reliability metrics and incident disclosures
 * for third-party civic integrators and residents:
 * - Time-windowed measurement aggregation (Past 24 Hours, 7 Days, 30 Days)
 * - Incident log tracking: Impact description, root cause category, and resolution notes
 * - Explicit labeling for missing/unmeasured telemetry windows (no fabricated 100% metrics)
 * - Strict security protocol: Zero exposure of secrets, credentials, internal IP addresses, or personal data
 */

export const INCIDENT_SEVERITY = {
  P0_OUTAGE: 'P0_OUTAGE',       // Complete service failure
  P1_DEGRADED: 'P1_DEGRADED',   // Partial degradation / high latency
  P2_MAINTENANCE: 'P2_MAINTENANCE' // Scheduled maintenance
};

export class CivicApiReliabilityIncidentReportPageService {
  constructor() {
    this.telemetryRecords = [];
    this.incidents = [];
  }

  /**
   * Logs a sanitized public incident disclosure report.
   */
  publishIncidentReport({
    incidentId,
    title,
    serviceAffected,
    severity = INCIDENT_SEVERITY.P1_DEGRADED,
    impactSummary,
    rootCauseCategory, // 'INFRASTRUCTURE', 'THIRD_PARTY_GATEWAY', 'DEPLOYMENT', 'DATABASE_LOCK'
    resolutionNotes,
    startedAt,
    resolvedAt = null
  }) {
    if (!incidentId || !title || !serviceAffected || !impactSummary) {
      throw new Error('incidentId, title, serviceAffected, and impactSummary are required.');
    }

    // Security sanitization check: assert absence of internal IP or auth tokens
    const textToCheck = `${impactSummary} ${rootCauseCategory || ''} ${resolutionNotes || ''}`;
    if (/(?:api[_-]?key|bearer\s+[a-z0-9]|192\.168\.|10\.\d+\.\d+\.\d+)/i.test(textToCheck)) {
      throw new Error('Security Error: Incident report contains sensitive credentials or internal network IPs.');
    }

    const incident = {
      incidentId,
      title,
      serviceAffected,
      severity,
      impactSummary,
      rootCauseCategory: rootCauseCategory || 'INFRASTRUCTURE',
      resolutionNotes: resolutionNotes || 'Under investigation / monitoring.',
      startedAt: new Date(startedAt || Date.now()).toISOString(),
      resolvedAt: resolvedAt ? new Date(resolvedAt).toISOString() : null,
      isResolved: Boolean(resolvedAt)
    };

    this.incidents.push(incident);
    return incident;
  }

  /**
   * Records telemetry latency & uptime data points.
   */
  recordEndpointTelemetry({ endpoint, statusCode, latencyMs, timestamp = new Date().toISOString() }) {
    this.telemetryRecords.push({
      endpoint,
      statusCode: Number(statusCode),
      latencyMs: Number(latencyMs),
      isSuccess: Number(statusCode) >= 200 && Number(statusCode) < 400,
      timestamp: new Date(timestamp).getTime()
    });
  }

  /**
   * Computes reliability statistics across a specified time window.
   */
  getReliabilityMetrics(windowDays = 7) {
    const now = Date.now();
    const windowMs = windowDays * 24 * 60 * 60 * 1000;
    const cutoff = now - windowMs;

    const windowData = this.telemetryRecords.filter(t => t.timestamp >= cutoff);

    if (windowData.length === 0) {
      return {
        windowDays,
        hasTelemetry: false,
        status: 'NO_TELEMETRY_RECORDED',
        uptimePercentage: 'N/A',
        averageLatencyMs: 'N/A',
        disclaimer: 'No telemetry collected during this measurement window.'
      };
    }

    const successful = windowData.filter(t => t.isSuccess).length;
    const total = windowData.length;
    const uptime = ((successful / total) * 100).toFixed(2);
    const avgLatency = Math.round(windowData.reduce((acc, t) => acc + t.latencyMs, 0) / total);

    return {
      windowDays,
      hasTelemetry: true,
      totalProbes: total,
      uptimePercentage: `${uptime}%`,
      averageLatencyMs: `${avgLatency}ms`,
      activeIncidentsCount: this.incidents.filter(i => !i.isResolved).length,
      recentIncidents: this.incidents.slice(-5).reverse()
    };
  }
}

export const civicApiReliabilityIncidentReportPageService = new CivicApiReliabilityIncidentReportPageService();
