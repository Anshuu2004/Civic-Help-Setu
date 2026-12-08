import { describe, it, expect, beforeEach } from 'vitest';
import { SafeDocumentRedactionService } from './safeDocumentRedactionService';

describe('SafeDocumentRedactionService', () => {
  let service;

  beforeEach(() => {
    service = new SafeDocumentRedactionService();
  });

  it('initiates a redaction session preserving the original document descriptor', () => {
    const res = service.startRedactionSession(
      {
        fileName: 'aadhaar_card_scan.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 204800,
        pageCount: 1
      },
      'citizen_1'
    );

    expect(res.success).toBe(true);
    expect(res.sessionId).toBeDefined();
    expect(res.originalFileName).toBe('aadhaar_card_scan.pdf');
  });

  it('records bounding box coordinates for irreversible redaction', () => {
    const session = service.startRedactionSession({ fileName: 'bank_statement.pdf', pageCount: 2 });
    const reg = service.addRedactionRegion(session.sessionId, {
      page: 1,
      x: 100,
      y: 250,
      width: 180,
      height: 25,
      label: 'ACCOUNT_NUMBER_MASK'
    });

    expect(reg.success).toBe(true);
    expect(reg.regionId).toBeDefined();
    expect(reg.totalRegionsCount).toBe(1);
  });

  it('rejects invalid or zero-dimension coordinates', () => {
    const session = service.startRedactionSession({ fileName: 'doc.pdf' });
    const invalid = service.addRedactionRegion(session.sessionId, {
      x: 50,
      y: 50,
      width: 0,
      height: -10
    });

    expect(invalid.success).toBe(false);
    expect(invalid.code).toBe('INVALID_COORDINATES');
  });

  it('exports distinct redacted copy while preserving original unaltered', () => {
    const session = service.startRedactionSession({ fileName: 'pan_card.jpg', mimeType: 'image/jpeg' });
    service.addRedactionRegion(session.sessionId, {
      page: 1,
      x: 50,
      y: 120,
      width: 200,
      height: 40,
      label: 'PAN_NUMBER'
    });

    const exportRes = service.exportRedactedCopy(session.sessionId);
    expect(exportRes.success).toBe(true);
    expect(exportRes.exportCopy.fileName).toBe('redacted_pan_card.jpg');
    expect(exportRes.exportCopy.isIrreversible).toBe(true);
    expect(exportRes.exportCopy.appliedRegionsCount).toBe(1);
    expect(exportRes.originalFilePreserved.unaltered).toBe(true);
  });
});
