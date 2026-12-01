import { describe, it, expect } from 'vitest';
import { recordMilestoneEvidence } from './publicWorksMilestoneEvidenceService';

describe('Public Works Milestone Evidence Tracker (#1869)', () => {
  it('records verified milestone evidence', () => {
    const res = recordMilestoneEvidence('PW-01', 'Road Resurfacing Phase 1', 'Junior Engineer');
    expect(res.status).toBe('VERIFIED');
    expect(res.projectId).toBe('PW-01');
  });
});
