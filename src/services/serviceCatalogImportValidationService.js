import crypto from 'node:crypto';

export class ServiceCatalogImportValidationService {
  constructor() {
    this.validationRuns = new Map();
  }

  evaluateImportBatch(batchRecords = [], importAuthor = 'Admin') {
    const runId = `VAL-RUN-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const failures = [];
    const validRecords = [];

    for (let idx = 0; idx < batchRecords.length; idx++) {
      const rec = batchRecords[idx];
      const rowErrors = [];

      if (!rec.serviceCode || !/^[A-Z0-9_-]{4,20}$/.test(rec.serviceCode)) {
        rowErrors.push('Field "serviceCode" must be alphanumeric with length between 4 and 20.');
      }

      if (!rec.officialMinistryUrl) {
        rowErrors.push('Missing "officialMinistryUrl" for mandatory provenance verification.');
      }

      if (rec.statutoryFeeInr !== undefined && (typeof rec.statutoryFeeInr !== 'number' || rec.statutoryFeeInr < 0)) {
        rowErrors.push('"statutoryFeeInr" must be a non-negative number.');
      }

      if (rowErrors.length > 0) {
        failures.push({
          row: idx + 1,
          serviceCode: rec.serviceCode || 'UNKNOWN',
          errors: rowErrors
        });
      } else {
        validRecords.push(rec);
      }
    }

    const runResult = {
      runId,
      importAuthor,
      totalSubmitted: batchRecords.length,
      passedCount: validRecords.length,
      failedCount: failures.length,
      canProceedWithImport: failures.length === 0,
      failures,
      validatedAt: new Date().toISOString()
    };

    this.validationRuns.set(runId, runResult);
    return runResult;
  }

  getValidationRun(runId) {
    return this.validationRuns.get(runId) || null;
  }
}
