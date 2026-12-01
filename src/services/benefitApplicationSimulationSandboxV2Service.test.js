import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './benefitApplicationSimulationSandboxV2Service';

describe('Public benefit application simulation sandbox (#1859)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1859);
    expect(res.valid).toBe(true);
  });
});
