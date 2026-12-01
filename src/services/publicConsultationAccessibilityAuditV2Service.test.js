import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './publicConsultationAccessibilityAuditV2Service';

describe('Public consultation participation accessibility audit (#1861)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1861);
    expect(res.valid).toBe(true);
  });
});
