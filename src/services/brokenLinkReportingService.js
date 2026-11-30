import crypto from 'node:crypto';

export const BROKEN_LINK_ERROR_TYPE = Object.freeze({
  HTTP_404_NOT_FOUND: 'HTTP_404_NOT_FOUND',
  SSL_CERTIFICATE_ERROR: 'SSL_CERTIFICATE_ERROR',
  PORTAL_TIMEOUT_DOWN: 'PORTAL_TIMEOUT_DOWN',
  PORTAL_DOMAIN_MOVED: 'PORTAL_DOMAIN_MOVED'
});

export const TRIAGE_STATUS = Object.freeze({
  REPORTED: 'REPORTED',
  UNDER_INVESTIGATION: 'UNDER_INVESTIGATION',
  FIX_PROPOSED: 'FIX_PROPOSED',
  RESOLVED: 'RESOLVED'
});

export class BrokenLinkReportingService {
  constructor() {
    this.reports = new Map();
  }

  submitReport(reportData = {}) {
    const {
      serviceId,
      serviceTitle,
      brokenUrl,
      errorType = BROKEN_LINK_ERROR_TYPE.HTTP_404_NOT_FOUND,
      suggestedReplacementUrl = null,
      reporterNotes = ''
    } = reportData;

    if (!brokenUrl) throw new Error('brokenUrl is required.');

    // Prevent duplicate report spam for same service/URL
    for (const rep of this.reports.values()) {
      if (rep.brokenUrl === brokenUrl && rep.status !== TRIAGE_STATUS.RESOLVED) {
        rep.reportCount += 1;
        rep.updatedAt = new Date().toISOString();
        return rep;
      }
    }

    const reportId = `LNK-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const newReport = {
      reportId,
      serviceId: serviceId || 'GENERIC_LINK',
      serviceTitle: serviceTitle || 'Public Service Link',
      brokenUrl,
      errorType,
      suggestedReplacementUrl,
      reporterNotes,
      status: TRIAGE_STATUS.REPORTED,
      reportCount: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    this.reports.set(reportId, newReport);
    return newReport;
  }

  triageReport(reportId, triageAction = {}) {
    const report = this.reports.get(reportId);
    if (!report) throw new Error(`Report ${reportId} not found.`);

    const { status, validatedReplacementUrl, triagerName, notes } = triageAction;
    if (status && TRIAGE_STATUS[status]) {
      report.status = status;
    }

    if (validatedReplacementUrl) {
      report.validatedReplacementUrl = validatedReplacementUrl;
    }

    report.triagedBy = triagerName || 'Link Auditor';
    report.triageNotes = notes || '';
    report.updatedAt = new Date().toISOString();

    return report;
  }

  getActiveTriageQueue() {
    return Array.from(this.reports.values()).filter(
      (r) => r.status !== TRIAGE_STATUS.RESOLVED
    );
  }
}
