import { describe, it, expect, beforeEach } from 'vitest';
import {
  InfrastructureIssueRecurrenceDetectorService,
  RECURRENCE_LEVEL
} from './infrastructureIssueRecurrenceDetectorService';

describe('InfrastructureIssueRecurrenceDetectorService', () => {
  let service;

  beforeEach(() => {
    service = new InfrastructureIssueRecurrenceDetectorService(150, 90);
  });

  it('detects chronic systemic recurrence when multiple potholes recur in the same 50m radius', () => {
    const baseLat = 12.9716;
    const baseLng = 77.5946;

    // Log 4 repeated pothole complaints over 60 days
    service.logIncident({
      ticketId: 'tkt_01',
      category: 'POTHOLE',
      lat: baseLat,
      lng: baseLng,
      reportedDate: '2026-10-01'
    });

    service.logIncident({
      ticketId: 'tkt_02',
      category: 'POTHOLE',
      lat: baseLat + 0.0001, // ~11 meters away
      lng: baseLng,
      reportedDate: '2026-10-20'
    });

    service.logIncident({
      ticketId: 'tkt_03',
      category: 'POTHOLE',
      lat: baseLat - 0.0002, // ~22 meters away
      lng: baseLng,
      reportedDate: '2026-11-05'
    });

    service.logIncident({
      ticketId: 'tkt_04',
      category: 'POTHOLE',
      lat: baseLat + 0.0002,
      lng: baseLng,
      reportedDate: '2026-11-25'
    });

    const report = service.detectRecurrence({
      lat: baseLat,
      lng: baseLng,
      category: 'POTHOLE',
      radiusMeters: 150,
      windowDays: 90,
      asOfDate: '2026-11-30'
    });

    expect(report.clusterCount).toBe(4);
    expect(report.recurrenceLevel).toBe(RECURRENCE_LEVEL.CHRONIC_SYSTEMIC);
    expect(report.engineeringDiagnosis).toContain('Chronic systemic failure');
    expect(report.correlatedTicketIds).toEqual(['tkt_01', 'tkt_02', 'tkt_03', 'tkt_04']);
  });

  it('reports isolated level when only single complaint exists', () => {
    service.logIncident({
      ticketId: 'tkt_isolated',
      category: 'STREETLIGHT',
      lat: 13.0,
      lng: 77.6,
      reportedDate: '2026-11-20'
    });

    const report = service.detectRecurrence({
      lat: 13.0,
      lng: 77.6,
      category: 'STREETLIGHT'
    });

    expect(report.clusterCount).toBe(1);
    expect(report.recurrenceLevel).toBe(RECURRENCE_LEVEL.ISOLATED);
  });
});
