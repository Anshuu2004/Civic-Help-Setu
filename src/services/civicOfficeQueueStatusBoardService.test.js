import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicOfficeQueueStatusBoardService,
  QUEUE_SOURCE_TYPE,
  CROWD_LEVEL,
  COUNTER_INTERRUPTION,
  authorizeQueueOperator,
  hasForbiddenQueuePII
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
    expect(active.manualFallback).toBeDefined();
  });

  it('rejects PII/sensitive credentials and enforces operator jurisdiction authorization', () => {
    expect(hasForbiddenQueuePII('My Aadhaar is 1234 5678 9012')).toBe(true);
    expect(hasForbiddenQueuePII('Counter 2 moving fast')).toBe(false);

    expect(() =>
      service.postQueueStatus({
        officeId: 'delhi-south-collectorate',
        officeName: 'District Magistrate Office - South Delhi',
        sourceAttribution: 'Resident',
        notes: 'Call me at 9876543210'
      })
    ).toThrow(/forbidden PII/);

    expect(authorizeQueueOperator(null, 'South Delhi').allowed).toBe(false);
    expect(authorizeQueueOperator({ userId: 'u1', role: 'citizen', jurisdiction: 'South Delhi' }, 'South Delhi').allowed).toBe(false);
    expect(authorizeQueueOperator({ userId: 'u2', role: 'operator', jurisdiction: 'North Delhi' }, 'South Delhi, Delhi').allowed).toBe(false);
    expect(authorizeQueueOperator({ userId: 'u2', role: 'operator', jurisdiction: 'South Delhi' }, 'South Delhi, Delhi').allowed).toBe(true);
  });

  it('filters by serviceCounter, distinguishes official vs community records, and audits operator updates', () => {
    service.postQueueStatus({
      officeId: 'delhi-south-collectorate',
      officeName: 'District Magistrate Office - South Delhi',
      state: 'Delhi',
      district: 'South Delhi',
      jurisdiction: 'South Delhi, Delhi',
      serviceCounter: 'certificates',
      sourceType: QUEUE_SOURCE_TYPE.OFFICIAL_TOKEN_SYSTEM,
      sourceAttribution: 'DM Office Desk',
      sourceUrl: 'https://edistrict.delhigovt.nic.in',
      estimatedWaitMinutes: 20,
      tokensRemaining: 42,
      counterInterruption: COUNTER_INTERRUPTION.NONE,
      actor: { userId: 'op1', role: 'operator', jurisdiction: 'South Delhi' }
    });

    service.postQueueStatus({
      officeId: 'rto-east',
      officeName: 'RTO East',
      state: 'Delhi',
      district: 'East Delhi',
      serviceCounter: 'driving_license',
      sourceType: QUEUE_SOURCE_TYPE.CROWDSOURCED_COMMUNITY,
      sourceAttribution: 'Visiting Resident',
      estimatedWaitMinutes: 45
    });

    const certEntries = service.listObservatoryEntries({ serviceCounter: 'certificates' });
    expect(certEntries).toHaveLength(1);
    expect(certEntries[0].isOfficialSource).toBe(true);
    expect(certEntries[0].confidence).toBe('high');
    expect(certEntries[0].tokensRemaining).toBe(42);

    const communityEntries = service.listObservatoryEntries({ sourceFilter: 'community' });
    expect(communityEntries).toHaveLength(1);
    expect(communityEntries[0].isOfficialSource).toBe(false);

    expect(service.getQueueAuditLog()).toHaveLength(1);
  });
});
