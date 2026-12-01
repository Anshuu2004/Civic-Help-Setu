import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicOfficeQueueStatusBoardService,
  QUEUE_SOURCE_TYPE,
  CROWD_LEVEL
} from './civicOfficeQueueStatusBoardService';

describe('CivicOfficeQueueStatusBoardService', () => {
  let service;

  beforeEach(() => {
    service = new CivicOfficeQueueStatusBoardService(60);
  });

  it('posts status report, recognizes official sources, and displays fresh queue estimates', () => {
    const report = service.postQueueStatus({
      officeId: 'sub-registrar-jayanagar',
      officeName: 'Sub-Registrar Office Jayanagar',
      sourceType: QUEUE_SOURCE_TYPE.OFFICIAL_TOKEN_SYSTEM,
      sourceAttribution: 'Department of Stamps & Registration Token API',
      crowdLevel: CROWD_LEVEL.MODERATE,
      estimatedWaitMinutes: 35,
      openCountersCount: 4
    });

    expect(report.isOfficialSource).toBe(true);
    expect(report.estimatedWaitMinutes).toBe(35);

    const active = service.getActiveOfficeStatus('sub-registrar-jayanagar');
    expect(active.hasActiveReports).toBe(true);
    expect(active.latestReport.officeName).toBe('Sub-Registrar Office Jayanagar');
    expect(active.latestReport.crowdLevel).toBe(CROWD_LEVEL.MODERATE);
  });

  it('expires stale queue reports older than the configured threshold', () => {
    // Post old report
    const oldTimestamp = new Date(Date.now() - 75 * 60 * 1000).toISOString();
    service.postQueueStatus({
      officeId: 'aadhaar-center-mg-road',
      officeName: 'Aadhaar Seva Kendra MG Road',
      sourceType: QUEUE_SOURCE_TYPE.CROWDSOURCED_COMMUNITY,
      sourceAttribution: 'Visiting Resident',
      crowdLevel: CROWD_LEVEL.LIGHT
    });

    // Manually backdate timestamp for test verification
    const reports = service.statusReports.get('aadhaar-center-mg-road');
    reports[0].timestamp = oldTimestamp;

    const active = service.getActiveOfficeStatus('aadhaar-center-mg-road');
    expect(active.hasActiveReports).toBe(false);
    expect(active.message).toContain('marked expired');
  });
});
