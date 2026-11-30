import { describe, it, expect, beforeEach } from 'vitest';
import { SafeDocumentPreviewPrivacyService } from './safeDocumentPreviewPrivacyService';

describe('SafeDocumentPreviewPrivacyService', () => {
  let service;

  beforeEach(() => {
    service = new SafeDocumentPreviewPrivacyService();
  });

  it('generates safe preview with privacy notices and sandbox flags for PDF documents', () => {
    const res = service.generateSafePreview({
      fileName: 'caste_certificate.pdf',
      mimeType: 'application/pdf',
      fileSize: 1048576
    });

    expect(res.success).toBe(true);
    expect(res.preview.previewId).toBeDefined();
    expect(res.preview.privacyNotice).toContain('PRIVACY NOTICE');
    expect(res.preview.watermarkText).toBe('FOR VERIFICATION PREVIEW ONLY');
    expect(res.preview.sandboxFlags).not.toContain('allow-scripts');
  });

  it('rejects unsafe mime types like SVG or executables to prevent XSS attacks in previews', () => {
    const res = service.generateSafePreview({
      fileName: 'malicious.svg',
      mimeType: 'image/svg+xml'
    });

    expect(res.success).toBe(false);
    expect(res.code).toBe('UNSAFE_MIME_TYPE');
  });

  it('safely revokes and disposes of preview records', () => {
    const init = service.generateSafePreview({
      fileName: 'voter_slip.png',
      mimeType: 'image/png'
    });

    const revokeRes = service.revokePreview(init.preview.previewId);
    expect(revokeRes.success).toBe(true);
    expect(service.activePreviews.has(init.preview.previewId)).toBe(false);
  });
});
