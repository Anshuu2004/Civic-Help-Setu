/**
 * Emergency Service Disruption Coordination Board Service
 * Issue #1683: Build an emergency service disruption coordination board
 *
 * Implements a lightweight, low-bandwidth emergency bulletin & coordination board:
 * - Broadcasts disaster/weather disruptions (Floods, Heatwaves, Power Grid Outages)
 * - Geographic zoning (District, Tehsil, Ward)
 * - Official agency sourcing & verification timestamps
 * - Clear marking and automated expiry for outdated bulletins
 * - Moderator controls to edit, correct misinformation, or withdraw notices with full audit trails
 * - Compact, low-bandwidth payload structure for emergency 2G mobile networks
 */

export const EMERGENCY_SEVERITY = {
  CRITICAL_DISASTER: 'CRITICAL_DISASTER',
  MAJOR_DISRUPTION: 'MAJOR_DISRUPTION',
  ADVISORY_NOTICE: 'ADVISORY_NOTICE'
};

export const NOTICE_STATUS = {
  ACTIVE: 'ACTIVE',
  AMENDED: 'AMENDED',
  EXPIRED: 'EXPIRED',
  WITHDRAWN: 'WITHDRAWN'
};

export class EmergencyDisruptionBoardService {
  constructor() {
    this.notices = new Map(); // noticeId -> NoticeRecord
  }

  /**
   * Publishes an emergency disruption notice
   */
  publishNotice(payload, actor) {
    const { role, actorId } = actor || {};
    if (!['DISASTER_MODERATOR', 'ADMIN', 'CIVIL_DEFENSE'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Only authorized civil defense/disaster moderators can post notices.' };
    }

    const {
      title,
      affectedRegion,
      severity = EMERGENCY_SEVERITY.MAJOR_DISRUPTION,
      officialSourceAgency,
      officialSourceUrl,
      guidanceDetails,
      safeAlternatives,
      expiresAt
    } = payload || {};

    if (!title || !affectedRegion || !officialSourceAgency) {
      return { success: false, code: 'INVALID_INPUT', message: 'Title, affectedRegion, and officialSourceAgency are required.' };
    }

    const now = new Date();
    const noticeId = `emg_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const expiry = expiresAt || new Date(now.getTime() + 48 * 60 * 60 * 1000).toISOString(); // Default 48h

    const record = {
      noticeId,
      title: String(title).trim(),
      affectedRegion: String(affectedRegion).trim(),
      severity,
      officialSourceAgency: String(officialSourceAgency).trim(),
      officialSourceUrl: officialSourceUrl || null,
      guidanceDetails: String(guidanceDetails || '').trim(),
      safeAlternatives: Array.isArray(safeAlternatives) ? safeAlternatives : [],
      status: NOTICE_STATUS.ACTIVE,
      publishedAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: expiry,
      publishedBy: actorId,
      auditHistory: [
        {
          action: 'NOTICE_PUBLISHED',
          actor: actorId,
          timestamp: now.toISOString()
        }
      ]
    };

    this.notices.set(noticeId, record);

    return {
      success: true,
      noticeId,
      status: record.status,
      expiresAt: record.expiresAt
    };
  }

  /**
   * Corrects or amends an existing notice (e.g. correcting misinformation or road closures)
   */
  amendNotice(noticeId, updates, actor) {
    const notice = this.notices.get(noticeId);
    if (!notice) {
      return { success: false, code: 'NOT_FOUND', message: 'Notice not found.' };
    }

    const { role, actorId } = actor || {};
    if (!['DISASTER_MODERATOR', 'ADMIN', 'CIVIL_DEFENSE'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED' };
    }

    const now = new Date().toISOString();
    if (updates.title) notice.title = updates.title.trim();
    if (updates.guidanceDetails) notice.guidanceDetails = updates.guidanceDetails.trim();
    if (updates.safeAlternatives) notice.safeAlternatives = updates.safeAlternatives;
    if (updates.expiresAt) notice.expiresAt = updates.expiresAt;

    notice.status = NOTICE_STATUS.AMENDED;
    notice.updatedAt = now;
    notice.auditHistory.push({
      action: 'NOTICE_AMENDED',
      actor: actorId,
      correctionReason: updates.correctionReason || 'Official bulletin update.',
      timestamp: now
    });

    return { success: true, noticeId, status: notice.status };
  }

  /**
   * Withdraws a notice if a rumor was debunked or situation resolved
   */
  withdrawNotice(noticeId, withdrawalReason, actor) {
    const notice = this.notices.get(noticeId);
    if (!notice) return { success: false, code: 'NOT_FOUND' };

    const { role, actorId } = actor || {};
    if (!['DISASTER_MODERATOR', 'ADMIN', 'CIVIL_DEFENSE'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED' };
    }

    const now = new Date().toISOString();
    notice.status = NOTICE_STATUS.WITHDRAWN;
    notice.updatedAt = now;
    notice.auditHistory.push({
      action: 'NOTICE_WITHDRAWN',
      actor: actorId,
      reason: withdrawalReason || 'Situation neutralized or retracted.',
      timestamp: now
    });

    return { success: true, noticeId, status: notice.status };
  }

  /**
   * Returns active emergency notices formatted for lightweight mobile views
   */
  getBoardFeed(referenceDate = new Date()) {
    const refMs = referenceDate.getTime();
    const active = [];

    for (const notice of this.notices.values()) {
      const expMs = new Date(notice.expiresAt).getTime();
      if (refMs >= expMs && notice.status !== NOTICE_STATUS.WITHDRAWN) {
        notice.status = NOTICE_STATUS.EXPIRED;
      }

      if ([NOTICE_STATUS.ACTIVE, NOTICE_STATUS.AMENDED].includes(notice.status)) {
        active.push({
          noticeId: notice.noticeId,
          title: notice.title,
          affectedRegion: notice.affectedRegion,
          severity: notice.severity,
          source: notice.officialSourceAgency,
          url: notice.officialSourceUrl,
          guidance: notice.guidanceDetails,
          alternatives: notice.safeAlternatives,
          publishedAt: notice.publishedAt,
          status: notice.status
        });
      }
    }

    return active;
  }
}

export default EmergencyDisruptionBoardService;
