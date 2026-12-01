import { describe, it, expect } from 'vitest';
import { detectServiceDataAnomalies } from './civicDataQualityAnomalyMonitorService';

describe('Civic Service Data Quality Anomaly Monitor (#1882)', () => {
  it('passes healthy service catalog records', () => {
    const res = detectServiceDataAnomalies([
      { id: 'svc-1', feeAmount: 100, officialUrl: 'https://nfsa.gov.in' },
    ]);
    expect(res.healthy).toBe(true);
    expect(res.anomalyCount).toBe(0);
  });

  it('detects duplicate IDs, negative fees, and non-HTTPS URLs', () => {
    const res = detectServiceDataAnomalies([
      { id: 'svc-1', feeAmount: -50, officialUrl: 'http://insecure.example.com' },
      { id: 'svc-1', feeAmount: 0, officialUrl: 'https://nfsa.gov.in' },
    ]);
    expect(res.healthy).toBe(false);
    expect(res.anomalyCount).toBe(3);
  });
});
