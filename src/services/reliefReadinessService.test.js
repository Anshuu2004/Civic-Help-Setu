import { describe, it, expect } from 'vitest';
import {
  CLAIMS,
  RULES,
  STATUS_TEXT,
  findRequirements,
  readiness,
  validateRule,
} from './reliefReadinessService.js';

const base = RULES.find((rule) => rule.jurisdiction === 'IN' && rule.claim === 'death');

describe('reliefReadinessService', () => {
  it('ships only valid, sourced rules for known claims', () => {
    expect(RULES.map(validateRule).filter(Boolean)).toEqual([]);
    expect(RULES.every((rule) => CLAIMS.some((claim) => claim.id === rule.claim))).toBe(true);
  });

  it('is current up to the last day and stale the day after', () => {
    expect(findRequirements('IN', 'death', '2026-03-31').status).toBe('current');
    const later = findRequirements('IN', 'death', '2026-04-01');
    expect(later.status).toBe('stale');
    expect(later.rules).toHaveLength(1);
    expect(findRequirements('IN', 'death', '2022-03-31').status).toBe('upcoming');
  });

  it('labels missing rules unknown', () => {
    expect(findRequirements('IN', 'house', '2025-01-01')).toEqual({ status: 'unknown', rules: [] });
    expect(findRequirements('OTHER', 'death', '2025-01-01').status).toBe('unknown');
    expect(STATUS_TEXT.unknown).toContain('does not mean');
  });

  it('shows both sides of a conflict but not of a duplicate', () => {
    const other = { ...base, version: 'amended', requirements: ['A different paper'] };
    const conflict = findRequirements('IN', 'death', '2025-01-01', [base, other]);
    expect(conflict.status).toBe('conflict');
    expect(readiness(conflict).total).toBe(2);
    expect(findRequirements('IN', 'death', '2025-01-01', [base, { ...base }]).status).toBe('current');
  });

  it('prefers a newer version while keeping the old one in the data', () => {
    const next = { ...base, version: '2026-31', effectiveFrom: '2026-04-01', effectiveTo: '2031-03-31' };
    expect(findRequirements('IN', 'death', '2026-11-30', [base, next]).rules[0].version).toBe('2026-31');
  });

  it('refuses invalid data', () => {
    for (const bad of [
      { ...base, source: null },
      { ...base, effectiveTo: 'soon' },
      { ...base, effectiveFrom: '2027-01-01' },
      { ...base, requirements: [] },
      { ...base, requirements: [' '] },
      { ...base, version: '' },
    ]) {
      expect(findRequirements('IN', 'death', '2025-01-01', [bad]).status).toBe('invalid');
    }
    expect(findRequirements('IN', 'death', 'today').status).toBe('invalid');
  });

  it('counts only ticked items that are listed', () => {
    const result = findRequirements('IN', 'landLoss', '2025-01-01');
    expect(readiness(result, [result.rules[0].requirements[0], 'something else'])).toMatchObject({
      done: 1,
      total: 2,
    });
  });
});
