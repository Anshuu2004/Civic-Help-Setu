import { describe, it, expect } from 'vitest';
import { issueHandoffReceipt } from './crossDepartmentHandoffReceiptService';

describe('Cross-Department Service Handoff Receipt (#1870)', () => {
  it('issues a handoff receipt with departments and token', () => {
    const r = issueHandoffReceipt('Revenue', 'Municipal', 'REF-2026-01');
    expect(r.receiptId).toMatch(/^RCPT-/);
    expect(r.fromDept).toBe('Revenue');
    expect(r.toDept).toBe('Municipal');
  });
});
