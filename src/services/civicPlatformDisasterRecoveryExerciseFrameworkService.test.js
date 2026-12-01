import { describe, it, expect, beforeEach } from 'vitest';
import {
  CivicPlatformDisasterRecoveryExerciseFrameworkService,
  DRILL_STATUS
} from './civicPlatformDisasterRecoveryExerciseFrameworkService';

describe('CivicPlatformDisasterRecoveryExerciseFrameworkService', () => {
  let service;

  beforeEach(() => {
    service = new CivicPlatformDisasterRecoveryExerciseFrameworkService();
  });

  it('runs drill and completes with success when measured RTO and RPO are within SLA thresholds', () => {
    service.registerDrillScenario({
      drillId: 'drill-db-failover-q4',
      scenarioTitle: 'PostgreSQL Multi-Region Failover to Mumbai Region',
      targetSystemComponent: 'Citizen Document Database',
      runbookRef: 'RUNBOOK_DR_DB_04',
      designatedLeadEngineer: 'Senior SRE',
      targetRtoMinutes: 45,
      targetRpoSeconds: 60
    });

    service.startDrill('drill-db-failover-q4', '2026-11-20T10:00:00.000Z');

    // Restoration completed in 25 minutes with 10 seconds replication lag
    const drill = service.completeDrill('drill-db-failover-q4', {
      restoredTimestamp: '2026-11-20T10:25:00.000Z',
      simulatedDataLossSeconds: 10,
      restorationNotes: 'Secondary standby promoted and health checks passed.'
    });

    expect(drill.status).toBe(DRILL_STATUS.COMPLETED_SUCCESS);
    expect(drill.measuredRtoMinutes).toBe(25);
    expect(drill.measuredRpoSeconds).toBe(10);
    expect(drill.followUpActionItems.length).toBe(0);
  });

  it('flags SLA failure and generates corrective follow-up tasks when RTO target is exceeded', () => {
    service.registerDrillScenario({
      drillId: 'drill-storage-restore',
      scenarioTitle: 'Object Storage Backup S3 Cold Restore',
      targetSystemComponent: 'Citizen Application Attachments Bucket',
      runbookRef: 'RUNBOOK_DR_OBJ_01',
      targetRtoMinutes: 30
    });

    service.startDrill('drill-storage-restore', '2026-11-20T12:00:00.000Z');

    // Restoration took 75 minutes
    const drill = service.completeDrill('drill-storage-restore', {
      restoredTimestamp: '2026-11-20T13:15:00.000Z',
      simulatedDataLossSeconds: 15
    });

    expect(drill.status).toBe(DRILL_STATUS.FAILED_SLA_BREACH);
    expect(drill.measuredRtoMinutes).toBe(75);
    expect(drill.followUpActionItems.length).toBeGreaterThanOrEqual(1);
    expect(drill.followUpActionItems[0]).toContain('RTO Breached');
  });
});
