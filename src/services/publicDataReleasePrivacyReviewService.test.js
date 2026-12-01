import { describe, it, expect } from 'vitest';
import { PRIVACY_RISK_LEVELS, reviewDatasetForPublicRelease } from './publicDataReleasePrivacyReviewService';

describe('Public Data Release Privacy Risk Review (#1890)', () => {
  it('approves aggregated dataset with no PII columns and k >= 5', () => {
    const res = reviewDatasetForPublicRelease({
      datasetId: 'ward-service-counts',
      columns: ['wardCode', 'serviceCategory', 'totalApplications'],
      minCellCount: 12,
    });
    expect(res.approvedForRelease).toBe(true);
    expect(res.riskLevel).toBe(PRIVACY_RISK_LEVELS.LOW);
  });

  it('blocks dataset containing PII columns or small-cell re-identification risk', () => {
    const res = reviewDatasetForPublicRelease({
      datasetId: 'raw-applicants',
      columns: ['wardCode', 'applicantPhone', 'aadhaarHash'],
      minCellCount: 2,
    });
    expect(res.approvedForRelease).toBe(false);
    expect(res.riskLevel).toBe(PRIVACY_RISK_LEVELS.HIGH_BLOCKING);
    expect(res.flaggedPiiColumns).toEqual(['applicantPhone', 'aadhaarHash']);
    expect(res.smallCellRisk).toBe(true);
  });
});
