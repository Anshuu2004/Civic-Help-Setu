import { describe, it, expect, beforeEach } from 'vitest';
import { CivicServiceDataQualityRemediationQueueService, ANOMALY_SEVERITY, REMEDIATION_STATUS } from './civicServiceDataQualityRemediationQueueService';

describe('CivicServiceDataQualityRemediationQueueService', () => {
  let service;

  beforeEach(() => {
    service = new CivicServiceDataQualityRemediationQueueService();
  });

  it('detects missing secure URL and empty requirements in defective service record', () => {
    const defectiveRecord = {
      id: 'old-scheme-xyz',
      title: 'Old Scheme XYZ',
      officialPortalUrl: 'http://insecure-portal.nic.in',
      lastVerifiedDate: '2023-01-01',
      requiredDocuments: []
    };

    const anomalies = service.inspectServiceRecord(defectiveRecord);
    expect(anomalies.some(a => a.type === 'INSECURE_PORTAL_URL')).toBe(true);
    expect(anomalies.some(a => a.type === 'STALE_VERIFICATION')).toBe(true);
    expect(anomalies.some(a => a.type === 'EMPTY_REQUIREMENTS')).toBe(true);
  });

  it('enqueues, assigns, and resolves an anomaly ticket through the lifecycle', () => {
    const ticket = service.enqueueAnomaly({
      serviceId: 'pm-kisan-portal',
      serviceTitle: 'PM Kisan Portal',
      anomalyType: 'BROKEN_LINK_404',
      severity: ANOMALY_SEVERITY.CRITICAL,
      description: 'Official portal link returns HTTP 404.'
    });

    expect(ticket.status).toBe(REMEDIATION_STATUS.OPEN);

    // Assign to maintainer
    service.assignTicket(ticket.ticketId, 'maintainer_shreya');
    expect(ticket.status).toBe(REMEDIATION_STATUS.IN_REVIEW);
    expect(ticket.assignedReviewer).toBe('maintainer_shreya');

    // Resolve
    service.resolveTicket(ticket.ticketId, {
      reviewerId: 'maintainer_shreya',
      resolutionNotes: 'Updated portal URL to the active HTTPS endpoint.'
    });

    expect(ticket.status).toBe(REMEDIATION_STATUS.RESOLVED);
    expect(ticket.resolutionNotes).toContain('active HTTPS endpoint');
  });
});
