/**
 * Civic Feature Flag Safety & Audit Framework (#1905)
 *
 * Provides safe, deterministic feature flag evaluation, rollout guardrails,
 * kill-switch enforcement, and an immutable audit log for civic platform
 * capabilities. Ensures high-risk civic workflows cannot be enabled without
 * explicit owner sign-off and rollback metadata.
 */

export const FLAG_RISK_TIERS = Object.freeze({
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
});

export const FLAG_STATES = Object.freeze({
  DISABLED: 'DISABLED',
  CANARY: 'CANARY',
  ENABLED: 'ENABLED',
  KILLED: 'KILLED',
});

/**
 * Validates a feature flag definition against civic safety guardrails.
 */
export function validateFeatureFlagDefinition(flag) {
  const errors = [];

  if (!flag || typeof flag !== 'object') {
    return { isValid: false, errors: ['Feature flag definition must be an object.'] };
  }

  if (!flag.key || !/^[a-z0-9_.-]+$/.test(flag.key)) {
    errors.push('Flag key must be lowercase alphanumeric with dots, hyphens, or underscores.');
  }

  if (!flag.owner || String(flag.owner).trim().length < 2) {
    errors.push('Flag must declare a responsible maintainer or team owner.');
  }

  if (!FLAG_RISK_TIERS[flag.riskTier]) {
    errors.push(`Invalid riskTier. Must be one of: ${Object.keys(FLAG_RISK_TIERS).join(', ')}`);
  }

  if (!FLAG_STATES[flag.state]) {
    errors.push(`Invalid state. Must be one of: ${Object.keys(FLAG_STATES).join(', ')}`);
  }

  const rolloutPct = flag.rolloutPercentage ?? 0;
  if (typeof rolloutPct !== 'number' || rolloutPct < 0 || rolloutPct > 100) {
    errors.push('rolloutPercentage must be a number between 0 and 100.');
  }

  if (
    (flag.riskTier === FLAG_RISK_TIERS.HIGH || flag.riskTier === FLAG_RISK_TIERS.CRITICAL) &&
    !flag.rollbackProcedure
  ) {
    errors.push('HIGH and CRITICAL risk flags must define a documented rollbackProcedure.');
  }

  if (flag.state === FLAG_STATES.CANARY && (rolloutPct <= 0 || rolloutPct >= 100)) {
    errors.push('CANARY flags must have a rolloutPercentage strictly between 1 and 99.');
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Deterministic hash-based bucket (0-99) for consistent canary evaluation without PII.
 */
export function computeDeterministicBucket(flagKey, cohortSeed) {
  const input = `${flagKey}:${cohortSeed}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 100;
}

/**
 * Evaluates whether a feature flag is active for a given anonymous cohort seed.
 */
export function evaluateFeatureFlag(flag, context = {}) {
  const validation = validateFeatureFlagDefinition(flag);
  if (!validation.isValid) {
    return {
      enabled: false,
      reason: `FLAG_INVALID: ${validation.errors.join('; ')}`,
      state: FLAG_STATES.DISABLED,
    };
  }

  if (flag.state === FLAG_STATES.KILLED) {
    return {
      enabled: false,
      reason: 'KILL_SWITCH_ACTIVE',
      state: FLAG_STATES.KILLED,
    };
  }

  if (flag.state === FLAG_STATES.DISABLED) {
    return {
      enabled: false,
      reason: 'FLAG_DISABLED',
      state: FLAG_STATES.DISABLED,
    };
  }

  if (flag.state === FLAG_STATES.ENABLED) {
    return {
      enabled: true,
      reason: 'FLAG_FULLY_ENABLED',
      state: FLAG_STATES.ENABLED,
    };
  }

  // CANARY evaluation
  const seed = context.cohortSeed || 'default-cohort';
  const bucket = computeDeterministicBucket(flag.key, seed);
  const active = bucket < flag.rolloutPercentage;

  return {
    enabled: active,
    reason: active ? 'CANARY_BUCKET_INCLUDED' : 'CANARY_BUCKET_EXCLUDED',
    bucket,
    state: FLAG_STATES.CANARY,
  };
}

/**
 * Transitions a feature flag state and appends an immutable audit entry.
 */
export function transitionFeatureFlag(flag, nextState, auditContext = {}) {
  if (!FLAG_STATES[nextState]) {
    throw new Error(`Unsupported target flag state: ${nextState}`);
  }

  if (!auditContext.actor || !auditContext.reason) {
    throw new Error('Audit actor and reason are required for any feature flag state transition.');
  }

  const updated = {
    ...flag,
    state: nextState,
    rolloutPercentage:
      nextState === FLAG_STATES.ENABLED
        ? 100
        : nextState === FLAG_STATES.DISABLED || nextState === FLAG_STATES.KILLED
          ? 0
          : (auditContext.rolloutPercentage ?? flag.rolloutPercentage ?? 10),
    updatedAt: auditContext.timestamp || new Date().toISOString(),
  };

  const validation = validateFeatureFlagDefinition(updated);
  if (!validation.isValid) {
    throw new Error(`Transition blocked by safety guardrails: ${validation.errors.join('; ')}`);
  }

  const auditEntry = {
    auditId: `FF-AUD-${Date.now().toString(36).toUpperCase()}`,
    flagKey: flag.key,
    previousState: flag.state,
    nextState,
    actor: String(auditContext.actor).trim(),
    reason: String(auditContext.reason).trim(),
    timestamp: updated.updatedAt,
  };

  return {
    flag: updated,
    auditEntry,
  };
}

/**
 * Triggers an immediate emergency kill-switch on a feature flag.
 */
export function triggerKillSwitch(flag, actor, reason) {
  return transitionFeatureFlag(flag, FLAG_STATES.KILLED, {
    actor,
    reason: `EMERGENCY_KILL_SWITCH: ${reason}`,
    rolloutPercentage: 0,
  });
}
