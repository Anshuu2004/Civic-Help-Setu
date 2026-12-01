import { describe, it, expect } from 'vitest';
import {
  INCIDENT_SEVERITIES,
  INCIDENT_STATUS,
  sanitizePublicAdvisoryText,
  createCivicIncident,
  publishIncidentUpdate,
  generateBlamelessPostmortem,
} from './civicIncidentCommunicationPostmortemService';

describe('Civic Incident Communication & Postmortem Workflow (#1904)', () => {
  it('sanitizes IPv4 addresses and emails from public advisories', () => {
    const raw = 'Database node 10.0.4.25 unreachable; contact admin@civic.gov.in for details.';
    const clean = sanitizePublicAdvisoryText(raw);
    expect(clean).toContain('[REDACTED-IP]');
    expect(clean).toContain('[REDACTED-EMAIL]');
    expect(clean).not.toContain('10.0.4.25');
    expect(clean).not.toContain('admin@civic.gov.in');
  });

  it('creates a civic incident with initial INVESTIGATING timeline entry', () => {
    const inc = createCivicIncident({
      title: 'Ration Portal Timeout',
      affectedService: 'Ration Card Verification',
      severity: INCIDENT_SEVERITIES.SEV2_MAJOR,
      startedAt: '2026-03-15T10:00:00.000Z',
    });

    expect(inc.incidentId).toMatch(/^INC-/);
    expect(inc.status).toBe(INCIDENT_STATUS.INVESTIGATING);
    expect(inc.timeline.length).toBe(1);
    expect(inc.resolvedAt).toBeNull();
  });

  it('throws on missing title/service or invalid severity', () => {
    expect(() => createCivicIncident({})).toThrow(/title and affectedService are required/);
    expect(() =>
      createCivicIncident({
        title: 'Outage',
        affectedService: 'Portal',
        severity: 'SEV99',
      })
    ).toThrow(/Invalid severity/);
  });

  it('publishes status updates and sets resolvedAt when RESOLVED', () => {
    const inc = createCivicIncident({
      title: 'Ration Portal Timeout',
      affectedService: 'Ration Card Verification',
      severity: INCIDENT_SEVERITIES.SEV2_MAJOR,
      startedAt: '2026-03-15T10:00:00.000Z',
    });

    const identified = publishIncidentUpdate(
      inc,
      INCIDENT_STATUS.IDENTIFIED,
      'Upstream gateway latency identified; routing traffic to backup.'
    );
    expect(identified.status).toBe(INCIDENT_STATUS.IDENTIFIED);
    expect(identified.timeline.length).toBe(2);

    const resolved = publishIncidentUpdate(
      identified,
      INCIDENT_STATUS.RESOLVED,
      'Service restored and response times normalized.'
    );
    expect(resolved.status).toBe(INCIDENT_STATUS.RESOLVED);
    expect(resolved.resolvedAt).toBeTruthy();
    expect(resolved.timeline.length).toBe(3);
  });

  it('generates a blameless postmortem for resolved incidents', () => {
    const inc = createCivicIncident({
      title: 'Ration Portal Timeout',
      affectedService: 'Ration Card Verification',
      severity: INCIDENT_SEVERITIES.SEV1_CRITICAL,
      startedAt: '2026-03-15T10:00:00.000Z',
    });
    const resolved = publishIncidentUpdate(
      inc,
      INCIDENT_STATUS.RESOLVED,
      'Failover completed and service is healthy.'
    );

    const pm = generateBlamelessPostmortem(resolved, {
      rootCause: 'Connection pool exhaustion on primary read replica 10.2.1.4.',
      citizenImpactSummary: 'Citizens experienced 504 timeouts for 20 minutes.',
      actionItems: [
        { description: 'Increase connection pool limit and add circuit breaker', ownerRole: 'SRE' },
      ],
    });

    expect(pm.postmortemId).toBe(`PM-${resolved.incidentId}`);
    expect(pm.rootCause).toContain('[REDACTED-IP]');
    expect(pm.actionItems.length).toBe(1);
    expect(pm.actionItems[0].status).toBe('OPEN');
  });

  it('blocks postmortem generation for unresolved incidents', () => {
    const inc = createCivicIncident({
      title: 'Ration Portal Timeout',
      affectedService: 'Ration Card Verification',
      severity: INCIDENT_SEVERITIES.SEV2_MAJOR,
    });
    expect(() =>
      generateBlamelessPostmortem(inc, { rootCause: 'Unknown', actionItems: ['Fix'] })
    ).toThrow(/RESOLVED incident/);
  });
});
