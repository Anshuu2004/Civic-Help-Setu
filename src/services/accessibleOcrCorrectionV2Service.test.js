import { describe, it, expect } from 'vitest';
import { flagOcrFieldsForReview } from './accessibleOcrCorrectionV2Service';

describe('Accessible Document OCR Correction Workflow (#1866)', () => {
  it('flags fields below confidence threshold', () => {
    const res = flagOcrFieldsForReview([
      { field: 'name', confidence: 0.7 },
      { field: 'state', confidence: 0.95 },
    ]);
    expect(res.length).toBe(1);
    expect(res[0].field).toBe('name');
  });
});
