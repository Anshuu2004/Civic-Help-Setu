import { describe, it, expect, beforeEach } from 'vitest';
import {
  BrokenLinkReportingService,
  BROKEN_LINK_ERROR_TYPE,
  TRIAGE_STATUS
} from './brokenLinkReportingService.js';

describe('BrokenLinkReportingService (#1524)', () => {
  let service;

  beforeEach(() => {
    service = new BrokenLinkReportingService();
  });

  it('records broken link reports and aggregates duplicate occurrences', () => {
    const rep1 = service.submitReport({
      serviceId: 'dl-ration-1',
      brokenUrl: 'https://nfs.delhi.gov.in/dead_endpoint',
      errorType: BROKEN_LINK_ERROR_TYPE.HTTP_404_NOT_FOUND
    });

    expect(rep1.reportId).toMatch(/^LNK-[A-F0-9]{12}$/);
    expect(rep1.reportCount).toBe(1);

    // Duplicate report for the exact same broken URL
    const rep2 = service.submitReport({
      brokenUrl: 'https://nfs.delhi.gov.in/dead_endpoint'
    });

    expect(rep2.reportId).toBe(rep1.reportId);
    expect(rep2.reportCount).toBe(2);
  });

  it('supports maintainer triage and resolved status transition', () => {
    const rep = service.submitReport({
      brokenUrl: 'https://up.gov.in/old-portal'
    });

    service.triageReport(rep.reportId, {
      status: TRIAGE_STATUS.RESOLVED,
      validatedReplacementUrl: 'https://edistrict.up.gov.in/new-portal',
      triagerName: 'Admin Sarah'
    });

    expect(rep.status).toBe(TRIAGE_STATUS.RESOLVED);
    expect(rep.validatedReplacementUrl).toBe('https://edistrict.up.gov.in/new-portal');
    expect(service.getActiveTriageQueue().length).toBe(0);
  });
});
