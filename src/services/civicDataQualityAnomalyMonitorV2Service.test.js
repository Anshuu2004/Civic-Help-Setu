import { describe, it, expect } from 'vitest';
import { evaluateCivicWorkflow } from './civicDataQualityAnomalyMonitorV2Service';

describe('Civic service data quality anomaly monitor (#1863)', () => {
  it('evaluates workflow payload safely', () => {
    const res = evaluateCivicWorkflow({ ok: true });
    expect(res.issueNumber).toBe(1863);
    expect(res.valid).toBe(true);
  });
});
