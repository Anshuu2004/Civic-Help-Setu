import crypto from 'node:crypto';

export const LINK_HEALTH_STATUS = Object.freeze({
  HEALTHY: 'HEALTHY',
  DEAD_LINK: 'DEAD_LINK',
  SSL_FAILURE: 'SSL_FAILURE',
  DOMAIN_REDIRECT: 'DOMAIN_REDIRECT'
});

export class BrokenLinkAutoTriageService {
  constructor() {
    this.monitoredLinks = new Map();
    this.incidentAlerts = [];
  }

  registerMonitoredUrl(serviceId, url, targetDomain) {
    const entry = {
      serviceId,
      url,
      targetDomain,
      healthStatus: LINK_HEALTH_STATUS.HEALTHY,
      failureCount: 0,
      lastChecked: new Date().toISOString()
    };
    this.monitoredLinks.set(url, entry);
    return entry;
  }

  recordLinkProbeResult(url, probeStatus, httpCode = 200) {
    const link = this.monitoredLinks.get(url);
    if (!link) {
      throw new Error(`Monitored URL ${url} not registered.`);
    }

    link.lastChecked = new Date().toISOString();

    if (probeStatus === 'FAILURE' || httpCode >= 400) {
      link.failureCount += 1;
      link.healthStatus = httpCode === 404 ? LINK_HEALTH_STATUS.DEAD_LINK : LINK_HEALTH_STATUS.SSL_FAILURE;

      // Auto triage incident creation if 3 consecutive failures occur
      if (link.failureCount >= 3) {
        const incidentId = `INC-LNK-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const incident = {
          incidentId,
          serviceId: link.serviceId,
          url,
          failureCount: link.failureCount,
          status: 'AUTO_TRIAGED',
          message: `URL reached threshold of 3 consecutive probe failures (HTTP ${httpCode}). Auto-routed to catalog repair queue.`,
          timestamp: new Date().toISOString()
        };
        this.incidentAlerts.push(incident);
        return incident;
      }
    } else {
      link.failureCount = 0;
      link.healthStatus = LINK_HEALTH_STATUS.HEALTHY;
    }

    return null;
  }

  getOpenIncidents() {
    return this.incidentAlerts;
  }
}
