import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './multiLanguageTerminologyGovernanceV2Service';

describe('Multi-language civic terminology governance (#1864)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1864);
    expect(res.valid).toBe(true);
  });
});
