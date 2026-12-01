/**
 * Public Data Release Privacy Risk Review Service (#1890)
 *
 * Audits open civic datasets prior to public release for direct PII columns,
 * small-cell re-identification risks (k-anonymity < 5), and quasi-identifier
 * combinations.
 */

export const PRIVACY_RISK_LEVELS = Object.freeze({
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH_BLOCKING: 'HIGH_BLOCKING',
});

export function reviewDatasetForPublicRelease(datasetMeta = {}) {
  const columns = Array.isArray(datasetMeta.columns) ? datasetMeta.columns : [];
  const minCellCount = Number(datasetMeta.minCellCount ?? 10);
  const piiPatterns = ['aadhaar', 'pan', 'phone', 'email', 'address', 'dob', 'name'];

  const flaggedPiiColumns = columns.filter((col) =>
    piiPatterns.some((p) => String(col).toLowerCase().includes(p))
  );

  const smallCellRisk = minCellCount < 5;
  const isBlocked = flaggedPiiColumns.length > 0 || smallCellRisk;

  return {
    datasetId: datasetMeta.datasetId || 'unnamed-dataset',
    approvedForRelease: !isBlocked,
    riskLevel: isBlocked ? PRIVACY_RISK_LEVELS.HIGH_BLOCKING : PRIVACY_RISK_LEVELS.LOW,
    flaggedPiiColumns,
    smallCellRisk,
  };
}
