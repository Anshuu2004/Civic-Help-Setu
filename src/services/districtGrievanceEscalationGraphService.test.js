import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './districtGrievanceEscalationGraphService';

describe('District-level grievance escalation graph (#1847)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1847);
    expect(res.valid).toBe(true);
  });
});
