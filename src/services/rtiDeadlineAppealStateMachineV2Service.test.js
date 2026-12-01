import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './rtiDeadlineAppealStateMachineV2Service';

describe('RTI deadline and appeal state machine (#1848)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1848);
    expect(res.valid).toBe(true);
  });
});
