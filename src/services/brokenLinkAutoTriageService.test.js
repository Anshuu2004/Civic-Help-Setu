import { describe, it, expect, beforeEach } from 'vitest';
import {
  BrokenLinkAutoTriageService,
  LINK_HEALTH_STATUS
} from './brokenLinkAutoTriageService.js';

describe('BrokenLinkAutoTriageService (#1544)', () => {
  let triageService;

  beforeEach(() => {
    triageService = new BrokenLinkAutoTriageService();
  });

  it('probes URLs and automatically triggers catalog repair incident upon repeated failures', () => {
    const url = 'https://delhi.gov.in/dead_ration_portal';
    triageService.registerMonitoredUrl('delhi-ration', url, 'delhi.gov.in');

    triageService.recordLinkProbeResult(url, 'FAILURE', 404);
    triageService.recordLinkProbeResult(url, 'FAILURE', 404);
    const incident = triageService.recordLinkProbeResult(url, 'FAILURE', 404);

    expect(incident).toBeDefined();
    expect(incident.status).toBe('AUTO_TRIAGED');
    expect(incident.failureCount).toBe(3);
    expect(triageService.getOpenIncidents().length).toBe(1);
  });

  it('resets failure counter when health checks recover cleanly', () => {
    const url = 'https://parivahan.gov.in';
    triageService.registerMonitoredUrl('rto-dl', url, 'parivahan.gov.in');

    triageService.recordLinkProbeResult(url, 'FAILURE', 503);
    triageService.recordLinkProbeResult(url, 'SUCCESS', 200);

    const link = triageService.monitoredLinks.get(url);
    expect(link.failureCount).toBe(0);
    expect(link.healthStatus).toBe(LINK_HEALTH_STATUS.HEALTHY);
  });
});
