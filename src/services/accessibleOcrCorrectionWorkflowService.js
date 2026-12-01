/**
 * Accessible Document OCR Correction Workflow (#1885)
 *
 * Enables screen-reader and keyboard-accessible human-in-the-loop correction
 * of low-confidence OCR fields without retaining raw document images.
 */

export const MIN_OCR_CONFIDENCE = 0.85;

export function identifyLowConfidenceFields(ocrFields = []) {
  if (!Array.isArray(ocrFields)) return [];
  return ocrFields
    .filter((f) => Number(f.confidence) < MIN_OCR_CONFIDENCE)
    .map((f) => ({
      fieldName: f.fieldName,
      extractedValue: f.extractedValue,
      confidence: Number(f.confidence),
      ariaPrompt: `Low confidence (${Math.round(f.confidence * 100)}%) for ${f.fieldName}. Please verify or edit.`,
    }));
}

export function applyAccessibleOcrCorrection(field, correctedValue, actor = 'citizen') {
  if (!field || !field.fieldName || !correctedValue) {
    throw new Error('fieldName and correctedValue are required.');
  }
  return {
    fieldName: field.fieldName,
    previousValue: field.extractedValue,
    correctedValue: String(correctedValue).trim(),
    correctedBy: actor,
    confidence: 1.0,
    correctedAt: new Date().toISOString(),
  };
}
