import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './civicSchemeRuleChangeImpactAnalyzerV2Service';

describe('Civic scheme rule-change impact analyzer (#1856)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1856);
    expect(res.valid).toBe(true);
  });
});
