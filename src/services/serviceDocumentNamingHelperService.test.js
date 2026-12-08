import { describe, it, expect, beforeEach } from 'vitest';
import { ServiceDocumentNamingHelperService } from './serviceDocumentNamingHelperService.js';

describe('ServiceDocumentNamingHelperService (#1536)', () => {
  let helper;

  beforeEach(() => {
    helper = new ServiceDocumentNamingHelperService();
  });

  it('generates portal-compliant sanitized filenames', () => {
    const filename = helper.generateCompliantFilename('Ration-Card-UP', 'Electricity Bill', 'Sharma');
    expect(filename).toBe('ration_card_up_electricity_bill_sharma.pdf');
  });

  it('validates file extension and size constraints strictly', () => {
    const validFile = helper.validateFileForUpload({
      filename: 'income_proof.pdf',
      sizeBytes: 1.2 * 1024 * 1024 // 1.2 MB
    });
    expect(validFile.isValid).toBe(true);

    const oversizedFile = helper.validateFileForUpload({
      filename: 'pan_card.exe',
      sizeBytes: 5 * 1024 * 1024 // 5 MB
    });
    expect(oversizedFile.isValid).toBe(false);
    expect(oversizedFile.errors.length).toBe(2); // Bad extension and oversized
  });
});
