import { describe, it, expect, beforeEach } from 'vitest';
import { ServiceDirectoryImportPreviewService } from './serviceDirectoryImportPreviewService.js';

describe('ServiceDirectoryImportPreviewService (#1525)', () => {
  let importer;

  beforeEach(() => {
    importer = new ServiceDirectoryImportPreviewService();
  });

  it('validates batch service imports and generates detailed preview reports', () => {
    const rawBatch = [
      {
        title: 'Caste Certificate Issuance',
        department: 'Revenue',
        statutoryDays: 14,
        officialSourceUrl: 'https://revenue.delhi.gov.in',
        requiredDocuments: ['Ration card', 'Self declaration']
      },
      {
        title: '', // Missing title
        department: 'Transport',
        statutoryDays: -5 // Invalid days
      }
    ];

    const report = importer.generatePreviewReport(rawBatch);

    expect(report.sessionId).toMatch(/^IMP-[A-F0-9]{12}$/);
    expect(report.totalRecords).toBe(2);
    expect(report.validRecordsCount).toBe(1);
    expect(report.invalidRecordsCount).toBe(1);
    expect(report.validationErrors[0].errors.length).toBeGreaterThan(0);
  });
});
