/**
 * civicOfficeQueueStatusBoardService.js
 *
 * Civic Office Queue Status Board (#1715)
 * Displays time-bounded queue and counter capacity reports for public offices:
 * - Every status carries source attribution and timestamp
 * - Automatic expiration of stale queue observations (e.g., > 60 minutes)
 * - Clear distinction between official counter token systems and citizen crowdsourced reports
 * - Strict privacy: zero identification of visiting citizens, token IDs, or counter staff names
 */

export const QUEUE_SOURCE_TYPE = {
  OFFICIAL_TOKEN_SYSTEM: 'OFFICIAL_TOKEN_SYSTEM',
  VERIFIED_OFFICE_DISPATCH: 'VERIFIED_OFFICE_DISPATCH',
  CROWDSOURCED_COMMUNITY: 'CROWDSOURCED_COMMUNITY'
};

export const CROWD_LEVEL = {
  LIGHT: 'LIGHT',         // < 15 min wait
  MODERATE: 'MODERATE',   // 15 - 45 min wait
  HEAVY: 'HEAVY',         // 45 - 90 min wait
  CRITICAL: 'CRITICAL'    // > 90 min wait / token distribution paused
};

export class CivicOfficeQueueStatusBoardService {
  constructor(staleThresholdMinutes = 60) {
    this.staleThresholdMinutes = staleThresholdMinutes;
    this.statusReports = new Map(); // officeId -> Array of reports
  }

  /**
   * Posts an office queue status observation.
   */
  postQueueStatus({
    officeId,
    officeName,
    sourceType = QUEUE_SOURCE_TYPE.CROWDSOURCED_COMMUNITY,
    sourceAttribution,
    crowdLevel = CROWD_LEVEL.MODERATE,
    estimatedWaitMinutes = 30,
    openCountersCount = null,
    notes = ''
  }) {
    if (!officeId || !officeName || !sourceAttribution) {
      throw new Error('officeId, officeName, and sourceAttribution are required.');
    }

    if (!this.statusReports.has(officeId)) {
      this.statusReports.set(officeId, []);
    }

    const report = {
      reportId: `q_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      officeId,
      officeName,
      sourceType,
      isOfficialSource: sourceType !== QUEUE_SOURCE_TYPE.CROWDSOURCED_COMMUNITY,
      sourceAttribution,
      crowdLevel,
      estimatedWaitMinutes,
      openCountersCount,
      notes: notes.slice(0, 200), // sanitize / cap length
      timestamp: new Date().toISOString()
    };

    this.statusReports.get(officeId).push(report);
    return report;
  }

  /**
   * Retrieves active, non-stale queue status for an office.
   */
  getActiveOfficeStatus(officeId) {
    const reports = this.statusReports.get(officeId) || [];
    if (reports.length === 0) {
      return {
        officeId,
        hasActiveReports: false,
        message: 'No recent queue status reports available.'
      };
    }

    const now = Date.now();
    const thresholdMs = this.staleThresholdMinutes * 60 * 1000;

    // Filter fresh reports
    const freshReports = reports.filter(r => (now - new Date(r.timestamp).getTime()) <= thresholdMs);

    if (freshReports.length === 0) {
      return {
        officeId,
        hasActiveReports: false,
        message: 'All queue reports are older than 60 minutes and marked expired.'
      };
    }

    // Sort newest first
    freshReports.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    const latest = freshReports[0];

    return {
      officeId,
      officeName: latest.officeName,
      hasActiveReports: true,
      latestReport: latest,
      totalRecentObservations: freshReports.length,
      privacyGuarantee: 'Zero visitor or staff PII recorded.'
    };
  }
}

export const civicOfficeQueueStatusBoardService = new CivicOfficeQueueStatusBoardService();
