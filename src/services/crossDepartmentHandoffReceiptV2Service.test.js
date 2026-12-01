import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './crossDepartmentHandoffReceiptV2Service';

describe('Cross-department service handoff receipt (#1851)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1851);
    expect(res.valid).toBe(true);
  });
});
