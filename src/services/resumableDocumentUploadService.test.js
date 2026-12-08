import { describe, it, expect, beforeEach } from 'vitest';
import {
  ResumableDocumentUploadService,
  UPLOAD_STATUS
} from './resumableDocumentUploadService';

describe('ResumableDocumentUploadService', () => {
  let service;

  beforeEach(() => {
    service = new ResumableDocumentUploadService({
      chunkSize: 1024 // 1 KB chunks for test
    });
  });

  it('initializes upload session for valid PDF within size limits', () => {
    const res = service.initiateUpload(
      {
        fileName: 'domicile_certificate.pdf',
        fileSize: 2500, // ~2.5 KB -> 3 chunks
        mimeType: 'application/pdf'
      },
      'citizen_123'
    );

    expect(res.success).toBe(true);
    expect(res.uploadId).toBeDefined();
    expect(res.totalChunks).toBe(3);
    expect(res.status).toBe(UPLOAD_STATUS.INITIALIZED);
  });

  it('rejects unsupported file extensions or oversized files', () => {
    const invalidType = service.initiateUpload(
      { fileName: 'script.exe', fileSize: 1000, mimeType: 'application/x-msdownload' },
      'user_1'
    );
    expect(invalidType.success).toBe(false);
    expect(invalidType.code).toBe('UNSUPPORTED_TYPE');

    const tooLarge = service.initiateUpload(
      { fileName: 'huge.pdf', fileSize: 10 * 1024 * 1024, mimeType: 'application/pdf' },
      'user_1'
    );
    expect(tooLarge.success).toBe(false);
    expect(tooLarge.code).toBe('FILE_TOO_LARGE');
  });

  it('tracks progress and finishes when all chunks arrive', () => {
    const init = service.initiateUpload(
      { fileName: 'photo.jpg', fileSize: 2048, mimeType: 'image/jpeg' },
      'user_1'
    );
    const uploadId = init.uploadId;

    // Upload chunk 0
    const c0 = service.uploadChunk(uploadId, 0, 1024, 'user_1');
    expect(c0.progressPercentage).toBe(50);
    expect(c0.status).toBe(UPLOAD_STATUS.UPLOADING);

    // Upload chunk 1 (final)
    const c1 = service.uploadChunk(uploadId, 1, 1024, 'user_1');
    expect(c1.progressPercentage).toBe(100);
    expect(c1.status).toBe(UPLOAD_STATUS.COMPLETED);
  });

  it('provides missing chunk indices for seamless retry resumption', () => {
    const init = service.initiateUpload(
      { fileName: 'tax_receipt.pdf', fileSize: 3072, mimeType: 'application/pdf' },
      'user_1'
    );
    const uploadId = init.uploadId;

    // Only upload chunk 0 and chunk 2 (chunk 1 failed over network)
    service.uploadChunk(uploadId, 0, 1024, 'user_1');
    service.uploadChunk(uploadId, 2, 1024, 'user_1');

    const resumeState = service.getResumeState(uploadId, 'user_1');
    expect(resumeState.success).toBe(true);
    expect(resumeState.uploadedCount).toBe(2);
    expect(resumeState.missingChunkIndices).toEqual([1]);
    expect(resumeState.canResume).toBe(true);
  });
});
