import { describe, it, expect } from 'vitest';
import {
  FLAG_RISK_TIERS,
  FLAG_STATES,
  validateFeatureFlagDefinition,
  computeDeterministicBucket,
  evaluateFeatureFlag,
  transitionFeatureFlag,
  triggerKillSwitch,
} from './civicFeatureFlagSafetyAuditService';

const BASE_FLAG = {
  key: 'civic.offline_snapshot_v2',
  owner: 'platform-reliability',
  riskTier: FLAG_RISK_TIERS.HIGH,
  state: FLAG_STATES.CANARY,
  rolloutPercentage: 25,
  rollbackProcedure: 'Set state to KILLED and purge CDN edge cache.',
};

describe('Civic Feature Flag Safety & Audit Framework (#1905)', () => {
  it('validates compliant feature flag definitions', () => {
    const res = validateFeatureFlagDefinition(BASE_FLAG);
    expect(res.isValid).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it('rejects HIGH/CRITICAL flags missing rollbackProcedure', () => {
    const invalid = { ...BASE_FLAG, rollbackProcedure: '' };
    const res = validateFeatureFlagDefinition(invalid);
    expect(res.isValid).toBe(false);
    expect(res.errors.some((e) => e.includes('rollbackProcedure'))).toBe(true);
  });

  it('rejects invalid key formats, missing owner, and out-of-range rolloutPercentage', () => {
    const invalid = {
      key: 'INVALID KEY!',
      owner: '',
      riskTier: 'UNKNOWN',
      state: 'UNKNOWN',
      rolloutPercentage: 150,
    };
    const res = validateFeatureFlagDefinition(invalid);
    expect(res.isValid).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(4);
  });

  it('evaluates DISABLED, ENABLED, and KILLED states deterministically', () => {
    expect(evaluateFeatureFlag({ ...BASE_FLAG, state: FLAG_STATES.DISABLED }).enabled).toBe(false);
    expect(evaluateFeatureFlag({ ...BASE_FLAG, state: FLAG_STATES.ENABLED, rolloutPercentage: 100 }).enabled).toBe(true);

    const killed = evaluateFeatureFlag({ ...BASE_FLAG, state: FLAG_STATES.KILLED, rolloutPercentage: 0 });
    expect(killed.enabled).toBe(false);
    expect(killed.reason).toBe('KILL_SWITCH_ACTIVE');
  });

  it('evaluates CANARY flags deterministically using cohortSeed', () => {
    const bucket = computeDeterministicBucket(BASE_FLAG.key, 'ward-14');
    expect(bucket).toBeGreaterThanOrEqual(0);
    expect(bucket).toBeLessThan(100);

    const eval1 = evaluateFeatureFlag(BASE_FLAG, { cohortSeed: 'ward-14' });
    const eval2 = evaluateFeatureFlag(BASE_FLAG, { cohortSeed: 'ward-14' });
    expect(eval1.enabled).toBe(eval2.enabled);
    expect(eval1.bucket).toBe(eval2.bucket);
  });

  it('transitions flag state and records immutable audit entry', () => {
    const { flag, auditEntry } = transitionFeatureFlag(BASE_FLAG, FLAG_STATES.ENABLED, {
      actor: 'release-manager@civic.gov.in',
      reason: 'Canary metrics healthy for 48 hours',
    });

    expect(flag.state).toBe(FLAG_STATES.ENABLED);
    expect(flag.rolloutPercentage).toBe(100);
    expect(auditEntry.previousState).toBe(FLAG_STATES.CANARY);
    expect(auditEntry.nextState).toBe(FLAG_STATES.ENABLED);
    expect(auditEntry.auditId).toMatch(/^FF-AUD-/);
  });

  it('enforces actor and reason on state transitions', () => {
    expect(() => transitionFeatureFlag(BASE_FLAG, FLAG_STATES.ENABLED, {})).toThrow(
      /Audit actor and reason are required/
    );
  });

  it('triggers emergency kill switch immediately', () => {
    const { flag, auditEntry } = triggerKillSwitch(BASE_FLAG, 'oncall-sre', 'Elevated 5xx rate');
    expect(flag.state).toBe(FLAG_STATES.KILLED);
    expect(flag.rolloutPercentage).toBe(0);
    expect(auditEntry.reason).toContain('EMERGENCY_KILL_SWITCH');
  });
});
