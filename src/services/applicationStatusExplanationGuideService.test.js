import { describe, it, expect, beforeEach } from 'vitest';
import { ApplicationStatusExplanationGuideService } from './applicationStatusExplanationGuideService.js';

describe('ApplicationStatusExplanationGuideService (#1535)', () => {
  let guide;

  beforeEach(() => {
    guide = new ApplicationStatusExplanationGuideService();
  });

  it('translates bureaucratic objection status into actionable plain language instructions', () => {
    const explanation = guide.explainStatus('DEFICIENCY_MEMO_ISSUED');
    expect(explanation.isActionRequired).toBe(true);
    expect(explanation.plainLanguageMeaning).toContain('incomplete document');
    expect(explanation.nextStepForCitizen).toContain('upload the requested rectified document');
  });

  it('handles field verification status explanations gracefully', () => {
    const fv = guide.explainStatus('FIELD_VERIFICATION_SCHEDULED');
    expect(fv.plainLanguageMeaning).toContain('Patwari');
    expect(fv.isActionRequired).toBe(true);
  });
});
