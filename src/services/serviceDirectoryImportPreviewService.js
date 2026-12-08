import crypto from 'node:crypto';

export class ServiceDirectoryImportPreviewService {
  constructor() {
    this.importSessions = new Map();
  }

  generatePreviewReport(incomingRecords = []) {
    const sessionId = `IMP-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const report = {
      sessionId,
      totalRecords: incomingRecords.length,
      validRecordsCount: 0,
      invalidRecordsCount: 0,
      validationErrors: [],
      recordsPreview: []
    };

    for (let i = 0; i < incomingRecords.length; i++) {
      const rec = incomingRecords[i];
      const errors = [];

      if (!rec.title || typeof rec.title !== 'string' || rec.title.trim().length === 0) {
        errors.push('Mandatory field "title" is missing or empty.');
      }

      if (!rec.department) {
        errors.push('Mandatory field "department" is missing.');
      }

      if (rec.statutoryDays !== undefined && (typeof rec.statutoryDays !== 'number' || rec.statutoryDays <= 0)) {
        errors.push('"statutoryDays" must be a positive integer.');
      }

      if (!rec.officialSourceUrl) {
        errors.push('"officialSourceUrl" is mandatory for provenance audit.');
      }

      // Check privacy compliance
      if (rec.requiredDocuments && Array.isArray(rec.requiredDocuments)) {
        if (rec.requiredDocuments.some(d => /aadhaar card original|biometric scan/i.test(d))) {
          errors.push('Unsafe document requirement flagged: original biometric collection prohibited.');
        }
      }

      const isValid = errors.length === 0;
      if (isValid) {
        report.validRecordsCount++;
      } else {
        report.invalidRecordsCount++;
        report.validationErrors.push({
          rowNumber: i + 1,
          recordTitle: rec.title || 'Untitled',
          errors
        });
      }

      report.recordsPreview.push({
        rowNumber: i + 1,
        title: rec.title || 'Untitled',
        department: rec.department || 'Unknown',
        isValid,
        errors
      });
    }

    this.importSessions.set(sessionId, report);
    return report;
  }

  getImportSession(sessionId) {
    return this.importSessions.get(sessionId) || null;
  }
}
