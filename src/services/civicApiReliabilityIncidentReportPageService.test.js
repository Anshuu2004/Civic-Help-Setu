import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicApiReliabilityIncidentReportPageService,
  INCIDENT_SEVERITY
} from './civicApiReliabilityIncidentReportPageService';

describe('CivicApiReliabilityIncidentReportPageService', () => {
  let service;

  beforeEach(() => {
    service = new CivicApiReliabilityIncidentReportPageService();
  });

  it('computes windowed reliability metrics and registers sanitized incident disclosures', () => {
    // Record telemetry
    service.recordEndpointTelemetry({ endpoint: '/api/v1/schemes', statusCode: 200, latencyMs: 85 });
    service.recordEndpointTelemetry({ endpoint: '/api/v1/schemes', statusCode: 200, latencyMs: 95 });
    service.recordEndpointTelemetry({ endpoint: '/api/v1/schemes', statusCode: 500, latencyMs: 250 });

    const metrics = service.getReliabilityMetrics(7);
    expect(metrics.hasTelemetry).toBe(true);
    expect(metrics.totalProbes).toBe(3);
    expect(metrics.uptimePercentage).toBe('66.67%');

    // Publish incident
    const inc = service.publishIncidentReport({
      incidentId: 'inc_2026_11_gateway_timeout',
      title: 'State Payment Gateway Intermittent Timeout',
      serviceAffected: 'Application Fee Payments',
      severity: INCIDENT_SEVERITY.P1_DEGRADED,
      impactSummary: 'Transaction confirmations delayed by up to 10 minutes.',
      rootCauseCategory: 'THIRD_PARTY_GATEWAY',
      resolutionNotes: 'Upstream gateway pool auto-scaled; queue cleared.',
      startedAt: '2026-11-28T10:00:00Z',
      resolvedAt: '2026-11-28T10:45:00Z'
    });

    expect(inc.isResolved).toBe(true);
    expect(inc.rootCauseCategory).toBe('THIRD_PARTY_GATEWAY');
  });

  it('rejects incident disclosures containing internal IP addresses or API keys', () => {
    expect(() => {
      service.publishIncidentReport({
        incidentId: 'inc_leak_test',
        title: 'DB issue',
        serviceAffected: 'Core',
        impactSummary: 'Failed connecting to database at 192.168.1.104 with api_key=secret123'
      });
    }).toThrow(/Incident report contains sensitive credentials or internal network IPs/);
  });

  it('correctly labels unmeasured telemetry windows', () => {
    const emptyMetrics = service.getReliabilityMetrics(30);
    expect(emptyMetrics.hasTelemetry).toBe(false);
    expect(emptyMetrics.uptimePercentage).toBe('N/A');
    expect(emptyMetrics.status).toBe('NO_TELEMETRY_RECORDED');
  });
});
