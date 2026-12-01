import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './civicNotificationConsentLedgerV2Service';

describe('Civic notification consent and delivery ledger (#1865)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1865);
    expect(res.valid).toBe(true);
  });
});
