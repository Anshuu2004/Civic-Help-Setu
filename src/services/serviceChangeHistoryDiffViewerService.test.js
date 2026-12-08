import { describe, it, expect, beforeEach } from 'vitest';
import { ServiceChangeHistoryDiffViewerService } from './serviceChangeHistoryDiffViewerService.js';

describe('ServiceChangeHistoryDiffViewerService (#1546)', () => {
  let diffService;

  beforeEach(() => {
    diffService = new ServiceChangeHistoryDiffViewerService();
  });

  it('computes field-level additions, modifications, and flags breaking changes', () => {
    const baseline = {
      title: 'UP Ration Card',
      statutoryFee: 25,
      processingDays: 15
    };

    const updated = {
      title: 'UP Ration Card (NFSA)',
      statutoryFee: 50, // Modified fee = breaking change
      processingDays: 15,
      onlinePortal: 'https://fcs.up.gov.in' // Added field
    };

    const diff = diffService.computeRevisionDiff('up-ration', baseline, updated, {
      author: 'Editor Ramesh',
      gazetteCitation: 'UP Food Dept Order 99'
    });

    expect(diff.diffId).toMatch(/^DIFF-[A-F0-9]{12}$/);
    expect(diff.changesCount).toBe(3);
    expect(diff.hasBreakingChanges).toBe(true);

    const feeChange = diff.fieldChanges.find(c => c.field === 'statutoryFee');
    expect(feeChange.oldValue).toBe(25);
    expect(feeChange.newValue).toBe(50);
    expect(feeChange.changeType).toBe('MODIFIED');
  });
});
