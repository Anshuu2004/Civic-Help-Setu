import { describe, it, expect } from 'vitest';
import { computeServiceRecordDiff } from './civicServiceChangeDiffEngineService';

describe('Civic Service Change Notification Diff Engine (#1893)', () => {
  it('detects changes in feeAmount and requiredDocuments', () => {
    const prev = { id: 'svc-1', title: 'Passport', feeAmount: 1500, requiredDocuments: ['Aadhaar'] };
    const next = { id: 'svc-1', title: 'Passport', feeAmount: 1750, requiredDocuments: ['Aadhaar', 'PAN'] };
    const diff = computeServiceRecordDiff(prev, next);
    expect(diff.hasChanges).toBe(true);
    expect(diff.changeCount).toBe(2);
    expect(diff.changes.map((c) => c.field)).toEqual(['feeAmount', 'requiredDocuments']);
  });

  it('reports no changes when records are identical', () => {
    const rec = { id: 'svc-1', title: 'Passport', feeAmount: 1500 };
    const diff = computeServiceRecordDiff(rec, rec);
    expect(diff.hasChanges).toBe(false);
    expect(diff.changeCount).toBe(0);
  });
});
