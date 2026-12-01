/**
 * Accessible Document OCR Correction Workflow (#1866)
 */
export function flagOcrFieldsForReview(fields = [], threshold = 0.85) {
  return fields.filter((f) => Number(f.confidence) < threshold);
}
