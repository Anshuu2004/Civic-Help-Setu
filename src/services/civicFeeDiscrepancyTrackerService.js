/**
 * civicFeeDiscrepancyTrackerService.js
 *
 * Civic Fee Discrepancy Tracker (#1721)
 * Tracks, versions, and audits statutory government service charges across official portals:
 * - Records jurisdiction, effective date, gazette reference, and official source portal
 * - Detects fee conflicts (e.g. state portal listing Rs 50 vs local municipal counter charging Rs 150)
 * - Citizen crowdsourced discrepancy reporting with automated maintainer triage
 * - Full version history of statutory fee revisions
 */

export class CivicFeeDiscrepancyTrackerService {
  constructor() {
    this.feeSchedules = new Map(); // serviceId -> Array of versioned schedules
    this.discrepancyReports = [];
  }

  /**
   * Registers or updates a statutory fee schedule for a civic service.
   */
  registerFeeSchedule({
    serviceId,
    serviceName,
    jurisdiction,
    statutoryFeeInr,
    effectiveDate,
    gazetteRef,
    officialPortalUrl
  }) {
    if (!serviceId || statutoryFeeInr === undefined || !effectiveDate) {
      throw new Error('serviceId, statutoryFeeInr, and effectiveDate are required.');
    }

    if (!this.feeSchedules.has(serviceId)) {
      this.feeSchedules.set(serviceId, []);
    }

    const versions = this.feeSchedules.get(serviceId);
    const scheduleVersion = {
      versionId: `v_${versions.length + 1}`,
      serviceId,
      serviceName: serviceName || serviceId,
      jurisdiction: jurisdiction || 'Statewide',
      statutoryFeeInr: Number(statutoryFeeInr),
      effectiveDate,
      gazetteRef: gazetteRef || 'Notified Administrative Order',
      officialPortalUrl: officialPortalUrl || 'https://serviceplus.gov.in',
      recordedAt: new Date().toISOString()
    };

    versions.push(scheduleVersion);
    return scheduleVersion;
  }

  /**
   * Retrieves the current effective statutory fee.
   */
  getEffectiveFee(serviceId, asOfDate = new Date()) {
    const versions = this.feeSchedules.get(serviceId) || [];
    if (versions.length === 0) {
      throw new Error(`No fee schedule found for service '${serviceId}'.`);
    }

    const targetTime = new Date(asOfDate).getTime();
    const valid = versions
      .filter(v => new Date(v.effectiveDate).getTime() <= targetTime)
      .sort((a, b) => new Date(b.effectiveDate).getTime() - new Date(a.effectiveDate).getTime());

    if (valid.length === 0) {
      throw new Error(`No fee schedule active as of date ${asOfDate}.`);
    }

    return valid[0];
  }

  /**
   * Citizen reports an overcharge or discrepancy observed at counter/kiosk.
   */
  reportFeeDiscrepancy({
    serviceId,
    counterLocation,
    feeDemandedInr,
    receiptIssued = false,
    reporterNotes = ''
  }) {
    const effective = this.getEffectiveFee(serviceId);
    const demanded = Number(feeDemandedInr);
    const diff = demanded - effective.statutoryFeeInr;

    const reportId = `disc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const report = {
      reportId,
      serviceId,
      counterLocation: counterLocation || 'Local Counter',
      statutoryFeeInr: effective.statutoryFeeInr,
      feeDemandedInr: demanded,
      discrepancyAmountInr: diff,
      isOvercharge: diff > 0,
      receiptIssued: Boolean(receiptIssued),
      reporterNotes: reporterNotes.slice(0, 300),
      reportedAt: new Date().toISOString(),
      statutoryReference: {
        gazetteRef: effective.gazetteRef,
        officialPortalUrl: effective.officialPortalUrl
      }
    };

    this.discrepancyReports.push(report);
    return report;
  }

  /**
   * Retrieves discrepancy summary for an official service.
   */
  getDiscrepancySummary(serviceId) {
    const matching = this.discrepancyReports.filter(r => r.serviceId === serviceId);
    const overcharges = matching.filter(r => r.isOvercharge);

    return {
      serviceId,
      totalReports: matching.length,
      overchargeIncidentsCount: overcharges.length,
      averageExcessDemandedInr: overcharges.length > 0
        ? Math.round(overcharges.reduce((sum, r) => sum + r.discrepancyAmountInr, 0) / overcharges.length)
        : 0,
      reports: matching
    };
  }
}

export const civicFeeDiscrepancyTrackerService = new CivicFeeDiscrepancyTrackerService();
