import { describe, it, expect, beforeEach } from 'vitest';
import { ServiceCatalogImportValidationService } from './serviceCatalogImportValidationService.js';

describe('ServiceCatalogImportValidationService (#1545)', () => {
  let validator;

  beforeEach(() => {
    validator = new ServiceCatalogImportValidationService();
  });

  it('evaluates batch catalog imports and blocks deployment on validation errors', () => {
    const batch = [
      {
        serviceCode: 'MH_CASTE_01',
        officialMinistryUrl: 'https://aaplesarkar.mahaonline.gov.in',
        statutoryFeeInr: 30
      },
      {
        serviceCode: 'bad code', // spaces not allowed
        statutoryFeeInr: -10 // negative fee
      }
    ];

    const result = validator.evaluateImportBatch(batch);
    expect(result.runId).toMatch(/^VAL-RUN-[A-F0-9]{12}$/);
    expect(result.canProceedWithImport).toBe(false);
    expect(result.passedCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.failures[0].errors.length).toBe(3); // bad code, missing URL, negative fee
  });

  it('approves compliant batches cleanly', () => {
    const cleanBatch = [
      {
        serviceCode: 'DL_INCOME_01',
        officialMinistryUrl: 'https://edistrict.delhigovt.nic.in',
        statutoryFeeInr: 0
      }
    ];

    const result = validator.evaluateImportBatch(cleanBatch);
    expect(result.canProceedWithImport).toBe(true);
    expect(result.failedCount).toBe(0);
  });
});
