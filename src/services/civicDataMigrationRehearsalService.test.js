import { describe, it, expect } from 'vitest';
import {
  MIGRATION_STATUS,
  validateMigrationPlan,
  rehearseMigration,
  executeMigrationRollback,
} from './civicDataMigrationRehearsalService';

const SAMPLE_PLAN = {
  migrationId: 'MIG-2026-001',
  targetVersion: '2.0.0',
  up: (rec) => ({
    ...rec,
    schemaVersion: '2.0.0',
    jurisdictionCode: rec.stateCode,
  }),
  down: (rec) => {
    const copy = { ...rec };
    delete copy.schemaVersion;
    delete copy.jurisdictionCode;
    return copy;
  },
};

describe('Civic Data Migration Rehearsal & Rollback Toolkit (#1900)', () => {
  it('validates migration plan structure', () => {
    expect(validateMigrationPlan(SAMPLE_PLAN).isValid).toBe(true);
    expect(validateMigrationPlan({}).isValid).toBe(false);
  });

  it('passes rehearsal when up() and down() preserve round-trip fidelity', () => {
    const samples = [
      { id: 'svc-1', stateCode: 'DL', title: 'Ration Card' },
      { id: 'svc-2', stateCode: 'MH', title: 'Birth Certificate' },
    ];
    const report = rehearseMigration(SAMPLE_PLAN, samples);
    expect(report.status).toBe(MIGRATION_STATUS.REHEARSED_PASS);
    expect(report.recordsTested).toBe(2);
    expect(report.errorCount).toBe(0);
  });

  it('fails rehearsal when rollback does not restore original record', () => {
    const lossyPlan = {
      migrationId: 'MIG-LOSSY',
      targetVersion: '2.0.0',
      up: (rec) => ({ ...rec, extra: true }),
      down: (rec) => rec, // forgets to remove extra
    };
    const report = rehearseMigration(lossyPlan, [{ id: 'svc-1' }]);
    expect(report.status).toBe(MIGRATION_STATUS.REHEARSED_FAIL);
    expect(report.errorCount).toBe(1);
  });

  it('executes rollback and restores records cleanly', () => {
    const migrated = [{ id: 'svc-1', stateCode: 'DL', schemaVersion: '2.0.0', jurisdictionCode: 'DL' }];
    const res = executeMigrationRollback(SAMPLE_PLAN, migrated);
    expect(res.status).toBe(MIGRATION_STATUS.ROLLED_BACK);
    expect(res.restoredCount).toBe(1);
    expect(res.restoredRecords[0].schemaVersion).toBeUndefined();
  });
});
