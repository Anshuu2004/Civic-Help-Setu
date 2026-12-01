import { describe, it, expect } from 'vitest';
import {
  identifyLowConfidenceFields,
  applyAccessibleOcrCorrection,
} from './accessibleOcrCorrectionWorkflowService';

describe('Accessible Document OCR Correction Workflow (#1885)', () => {
  it('identifies low-confidence OCR fields with screen-reader prompts', () => {
    const flagged = identifyLowConfidenceFields([
      { fieldName: 'district', extractedValue: 'Sonpat', confidence: 0.62 },
      { fieldName: 'state', extractedValue: 'Haryana', confidence: 0.98 },
    ]);
    expect(flagged.length).toBe(1);
    expect(flagged[0].fieldName).toBe('district');
    expect(flagged[0].ariaPrompt).toContain('62%');
  });

  it('applies accessible correction and sets confidence to 1.0', () => {
    const res = applyAccessibleOcrCorrection(
      { fieldName: 'district', extractedValue: 'Sonpat' },
      'Sonepat',
      'citizen'
    );
    expect(res.correctedValue).toBe('Sonepat');
    expect(res.confidence).toBe(1.0);
  });
});
