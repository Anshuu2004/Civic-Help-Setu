/**
 * Civic Data Migration Rehearsal & Rollback Toolkit (#1900)
 *
 * Provides dry-run schema migration rehearsal, pre-flight invariant checks,
 * deterministic forward/backward record transformation, and instant rollback
 * verification for civic service datasets.
 */

export const MIGRATION_STATUS = Object.freeze({
  REHEARSED_PASS: 'REHEARSED_PASS',
  REHEARSED_FAIL: 'REHEARSED_FAIL',
  ROLLED_BACK: 'ROLLED_BACK',
});

/**
 * Validates that a migration plan includes forward, rollback, and schema version metadata.
 */
export function validateMigrationPlan(plan) {
  const errors = [];
  if (!plan || typeof plan !== 'object') {
    return { isValid: false, errors: ['Migration plan must be an object.'] };
  }
  if (!plan.migrationId) errors.push('migrationId is required.');
  if (!plan.targetVersion) errors.push('targetVersion is required.');
  if (typeof plan.up !== 'function') errors.push('up(record) transform function is required.');
  if (typeof plan.down !== 'function') errors.push('down(record) rollback function is required.');
  return { isValid: errors.length === 0, errors };
}

/**
 * Executes a dry-run migration rehearsal on a synthetic dataset and verifies
 * that applying up() followed by down() preserves record identity and invariants.
 */
export function rehearseMigration(plan, sampleRecords = []) {
  const validation = validateMigrationPlan(plan);
  if (!validation.isValid) {
    throw new Error(`Invalid migration plan: ${validation.errors.join('; ')}`);
  }

  if (!Array.isArray(sampleRecords) || sampleRecords.length === 0) {
    throw new Error('At least one sample record is required for migration rehearsal.');
  }

  const migratedRecords = [];
  const rolledBackRecords = [];
  const errors = [];

  for (let i = 0; i < sampleRecords.length; i += 1) {
    const original = sampleRecords[i];
    try {
      const upgraded = plan.up({ ...original });
      migratedRecords.push(upgraded);
      const reverted = plan.down({ ...upgraded });
      rolledBackRecords.push(reverted);

      if (JSON.stringify(original) !== JSON.stringify(reverted)) {
        errors.push(`Record at index ${i} failed round-trip rollback fidelity.`);
      }
    } catch (err) {
      errors.push(`Record at index ${i} threw error: ${err.message}`);
    }
  }

  return {
    migrationId: plan.migrationId,
    targetVersion: plan.targetVersion,
    status: errors.length === 0 ? MIGRATION_STATUS.REHEARSED_PASS : MIGRATION_STATUS.REHEARSED_FAIL,
    recordsTested: sampleRecords.length,
    errorCount: errors.length,
    errors,
    migratedPreview: migratedRecords.slice(0, 3),
  };
}

/**
 * Executes a rollback across migrated records using the plan's down() handler.
 */
export function executeMigrationRollback(plan, migratedRecords = []) {
  const validation = validateMigrationPlan(plan);
  if (!validation.isValid) {
    throw new Error(`Invalid migration plan: ${validation.errors.join('; ')}`);
  }

  const restored = migratedRecords.map((rec) => plan.down({ ...rec }));
  return {
    migrationId: plan.migrationId,
    status: MIGRATION_STATUS.ROLLED_BACK,
    restoredCount: restored.length,
    restoredRecords: restored,
    rolledBackAt: new Date().toISOString(),
  };
}
