import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './civicServiceDependencyResolverV2Service';

describe('Civic service dependency resolver (#1849)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1849);
    expect(res.valid).toBe(true);
  });
});
