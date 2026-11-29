import { sanitizePlainText } from '../utils/safeContent.js';

export const DOCUMENT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_UPLOAD_TYPES = Object.freeze(['application/pdf', 'image/jpeg', 'image/png']);

const slug = (value) => sanitizePlainText(value, { max: 80, multiline: false })
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-zA-Z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '')
  .toLowerCase();

/** Build a deterministic, privacy-safe filename. Never include user identifiers. */
export function suggestDocumentFilename(serviceName, documentName, originalName) {
  const extension = String(originalName || '').match(/\.([a-zA-Z0-9]{1,8})$/)?.[1]?.toLowerCase();
  if (!extension || !['pdf', 'jpg', 'jpeg', 'png'].includes(extension)) {
    return { ok: false, error: 'Use a PDF, JPG or PNG file.' };
  }
  const service = slug(serviceName);
  const document = slug(documentName);
  if (!service || !document) return { ok: false, error: 'Choose a service and document first.' };
  return { ok: true, filename: `${service}_${document}.${extension}` };
}

/** Validate local file selection before offering a renamed download. */
export function validateDocumentUpload(file) {
  if (!file || typeof file.name !== 'string') return { ok: false, error: 'Choose a file.' };
  if (file.size <= 0) return { ok: false, error: 'This file is empty.' };
  if (file.size > DOCUMENT_UPLOAD_MAX_BYTES) return { ok: false, error: 'Files must be 10 MB or smaller.' };
  const extension = file.name.match(/\.([a-zA-Z0-9]{1,8})$/)?.[1]?.toLowerCase();
  const typeAllowed = DOCUMENT_UPLOAD_TYPES.includes(file.type);
  const extensionAllowed = ['pdf', 'jpg', 'jpeg', 'png'].includes(extension);
  if (!extensionAllowed || (file.type && !typeAllowed)) return { ok: false, error: 'Use a PDF, JPG or PNG file.' };
  return { ok: true };
}
