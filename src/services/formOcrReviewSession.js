/**
 * Browser-side helpers for the government-form OCR review page (#2755).
 *
 * The review itself is a session of the merged core (formOcrCorrectionService.js): this
 * module only prepares its input and collects its output.
 *   - parseOcrResultText: reads an OCR result file in the core's structured input format
 *     ({ engine: { name, version }, fields: [{ key, text, confidence, script? }] }). Images,
 *     scans and embedded image data are refused; the core drops malformed items itself.
 *   - startReviewSession: OCR session, or the core's manual session when there is no usable
 *     OCR result (the manual-entry fallback).
 *   - collectSubmission: the reviewed values, acknowledgements and value-free analytics,
 *     read from the session for the API body. The session is wiped by the caller after a
 *     successful submit.
 *   - prefillFromPrevious: when staff asked for a correction, the applicant's previous values
 *     become the starting point; the fields staff named start in the low band so each one
 *     needs its own decision.
 * Nothing here writes to browser storage.
 */
import { createManualSession, createReviewSession } from './formOcrCorrectionService.js';
import { toCoreSchema } from '../data/formOcrGovernmentForms.js';

export const MAX_OCR_FILE_CHARS = 200000;
export const REVIEW_TTL_MS = 30 * 60 * 1000;
export const PREVIOUS_SUBMISSION_ENGINE = 'previous-submission';

function containsImageData(value, depth = 0) {
  if (depth > 6) return false;
  if (typeof value === 'string') return /^data:[^,]{0,80};base64,/i.test(value) || value.length > 5000;
  if (Array.isArray(value)) return value.some((v) => containsImageData(v, depth + 1));
  if (value && typeof value === 'object') return Object.values(value).some((v) => containsImageData(v, depth + 1));
  return false;
}

/** Returns { ok:true, ocr, formId } or { ok:false, code }. */
export function parseOcrResultText(text) {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, code: 'ocr_empty' };
  if (text.length > MAX_OCR_FILE_CHARS) return { ok: false, code: 'ocr_too_large' };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, code: 'ocr_not_structured' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, code: 'ocr_not_structured' };
  if (containsImageData(data)) return { ok: false, code: 'ocr_image_data' };
  const engine = data.engine;
  if (!engine || typeof engine.name !== 'string' || typeof engine.version !== 'string' || !Array.isArray(data.fields)) return { ok: false, code: 'ocr_not_structured' };
  return {
    ok: true,
    formId: typeof data.formId === 'string' ? data.formId : null,
    ocr: { engine: { name: engine.name, version: engine.version }, fields: data.fields },
  };
}

/** Core review session for a form: OCR when a result is given, manual entry otherwise. */
export function startReviewSession(form, ocr, { language = 'en', now } = {}) {
  const options = { config: { ttlMs: REVIEW_TTL_MS }, ...(now ? { now } : {}) };
  const schema = toCoreSchema(form, language);
  return ocr ? createReviewSession(schema, ocr, options) : createManualSession(schema, options);
}

/** Values, acknowledgements and value-free analytics for the API body. */
export function collectSubmission(session) {
  const view = session.view();
  const values = {};
  const acknowledged = [];
  for (const f of view.fields) {
    // reveal() returns the unmasked value; it is recorded in the session's own audit log.
    values[f.key] = session.reveal(f.key);
    for (const issue of f.issues) if (issue.acknowledged) acknowledged.push({ field: f.key, code: issue.code });
  }
  const stats = session.analytics();
  const usesEngine = view.mode === 'ocr' && view.engine.name !== PREVIOUS_SUBMISSION_ENGINE;
  const clean = (s) => String(s).replace(/[^A-Za-z0-9 ._-]/g, '-').slice(0, 40) || 'unknown';
  return {
    mode: usesEngine ? 'ocr' : 'manual',
    engine: usesEngine ? { name: clean(view.engine.name), version: clean(view.engine.version) } : null,
    values,
    acknowledged,
    ocrAnalytics: usesEngine ? { perField: stats.perField } : null,
  };
}

/** Previous values as a starting point for a requested correction (see header). */
export function prefillFromPrevious(form, values, actionFields = []) {
  const flagged = new Set(actionFields);
  const fields = [];
  for (const f of form.fields) {
    const text = values && typeof values[f.key] === 'string' ? values[f.key] : '';
    const masked = f.type === 'aadhaar' || f.retain === 'last4';
    if (!text || masked) continue; // masked numbers were never kept in full: typed again if needed
    fields.push({ key: f.key, text, confidence: flagged.has(f.key) ? 0 : 1 });
  }
  return { engine: { name: PREVIOUS_SUBMISSION_ENGINE, version: '1' }, fields };
}

/** Random id for idempotent resends (24 characters, letters and digits). */
export function newClientSubmissionId(getRandomValues = (a) => globalThis.crypto.getRandomValues(a)) {
  const bytes = getRandomValues(new Uint8Array(24));
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}
