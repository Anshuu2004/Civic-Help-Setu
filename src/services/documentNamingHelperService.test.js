import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_UPLOAD_MAX_BYTES,
  suggestDocumentFilename,
  validateDocumentUpload,
} from './documentNamingHelperService.js';

describe('document naming helper', () => {
  it('builds safe names from service and document type without retaining original identifiers', () => {
    expect(suggestDocumentFilename('Birth Certificate', 'Proof of address', 'my-aadhaar-123456789012.pdf'))
      .toEqual({ ok: true, filename: 'birth_certificate_proof_of_address.pdf' });
  });

  it('rejects unsupported, empty, and oversized files', () => {
    expect(validateDocumentUpload({ name: 'scan.exe', size: 1, type: 'application/octet-stream' }).ok).toBe(false);
    expect(validateDocumentUpload({ name: 'scan.pdf', size: 0, type: 'application/pdf' }).ok).toBe(false);
    expect(validateDocumentUpload({ name: 'scan.pdf', size: DOCUMENT_UPLOAD_MAX_BYTES + 1, type: 'application/pdf' }).ok).toBe(false);
  });

  it('accepts supported files and rejects unsafe filename inputs', () => {
    expect(validateDocumentUpload({ name: 'scan.pdf', size: 12, type: 'application/pdf' })).toEqual({ ok: true });
    expect(suggestDocumentFilename('', 'Address proof', 'scan.pdf').ok).toBe(false);
    expect(suggestDocumentFilename('Service', 'Address proof', 'scan.exe').ok).toBe(false);
  });
});
