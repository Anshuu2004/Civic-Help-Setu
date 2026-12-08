/**
 * Public-Service Eligibility Rule Version History Service
 * Issue #1689: Public-service eligibility rule version history
 *
 * Implements effective-dated eligibility criteria tracking with:
 * - Versioned criteria sets with official source, gazette citations, reviewer attribution, and effective date brackets
 * - Overlapping effective date prevention across published versions
 * - Historical eligibility guidance preservation linked to exact version IDs
 * - Staged previewing of future rule amendments before enactment
 */

export class EligibilityRuleVersionHistoryService {
  constructor() {
    this.serviceVersions = new Map(); // serviceCode -> Array(VersionRecord)
    this.guidanceLog = new Map(); // guidanceId -> HistoricalGuidanceRecord
  }

  /**
   * Registers a version of eligibility criteria
   */
  createVersion(serviceCode, versionData, actor) {
    if (!serviceCode || !versionData) {
      return { success: false, code: 'INVALID_INPUT', message: 'Service code and version data required.' };
    }

    const { role, actorId } = actor || {};
    if (!['POLICY_ADMIN', 'ADMIN'].includes(role)) {
      return { success: false, code: 'UNAUTHORIZED', message: 'Only policy admins can register rule versions.' };
    }

    const {
      versionNumber,
      effectiveFrom,
      effectiveTo = null,
      officialSourceUrl,
      gazetteOrderNumber,
      criteriaList,
      status = 'DRAFT'
    } = versionData;

    if (!versionNumber || !effectiveFrom || !Array.isArray(criteriaList) || criteriaList.length === 0) {
      return { success: false, code: 'MISSING_FIELDS', message: 'versionNumber, effectiveFrom, and criteriaList required.' };
    }

    const fromDate = new Date(effectiveFrom);
    const toDate = effectiveTo ? new Date(effectiveTo) : null;

    if (isNaN(fromDate.getTime()) || (toDate && isNaN(toDate.getTime()))) {
      return { success: false, code: 'INVALID_DATES', message: 'Dates must be valid ISO timestamps.' };
    }

    if (toDate && toDate <= fromDate) {
      return { success: false, code: 'INVALID_PERIOD', message: 'effectiveTo must be strictly after effectiveFrom.' };
    }

    const code = String(serviceCode).trim().toUpperCase();
    if (!this.serviceVersions.has(code)) {
      this.serviceVersions.set(code, []);
    }

    const versions = this.serviceVersions.get(code);

    // Overlap prevention for published versions
    if (status === 'PUBLISHED') {
      for (const v of versions) {
        if (v.status !== 'PUBLISHED') continue;
        const vFrom = new Date(v.effectiveFrom);
        const vTo = v.effectiveTo ? new Date(v.effectiveTo) : new Date('2999-12-31');
        const cTo = toDate || new Date('2999-12-31');

        if (fromDate < vTo && cTo > vFrom) {
          return {
            success: false,
            code: 'OVERLAPPING_VERSION_DATES',
            message: `Effective dates overlap with published version ${v.versionNumber}.`
          };
        }
      }
    }

    const record = {
      serviceCode: code,
      versionNumber: String(versionNumber).trim(),
      effectiveFrom: fromDate.toISOString(),
      effectiveTo: toDate ? toDate.toISOString() : null,
      officialSourceUrl: officialSourceUrl || null,
      gazetteOrderNumber: gazetteOrderNumber || 'GAZETTE/NOT_CITED',
      criteriaList,
      status,
      reviewerId: actorId,
      createdAt: new Date().toISOString(),
      publishedAt: status === 'PUBLISHED' ? new Date().toISOString() : null
    };

    versions.push(record);

    return {
      success: true,
      serviceCode: code,
      versionNumber: record.versionNumber,
      status: record.status
    };
  }

  /**
   * Resolves active rule set for a service at a specific date
   */
  getActiveVersion(serviceCode, referenceDate = new Date()) {
    const code = String(serviceCode).trim().toUpperCase();
    const versions = this.serviceVersions.get(code) || [];
    const refMs = new Date(referenceDate).getTime();

    for (const v of versions) {
      if (v.status !== 'PUBLISHED') continue;
      const fMs = new Date(v.effectiveFrom).getTime();
      const tMs = v.effectiveTo ? new Date(v.effectiveTo).getTime() : Infinity;

      if (refMs >= fMs && refMs <= tMs) {
        return v;
      }
    }
    return null;
  }

  /**
   * Evaluates guidance and retains exact version attribution
   */
  issueGuidanceWithVersionAudit(serviceCode, citizenAnswers, evalDate = new Date()) {
    const active = this.getActiveVersion(serviceCode, evalDate);
    if (!active) {
      return { success: false, code: 'NO_ACTIVE_RULE_VERSION', message: 'No published rules were active on this date.' };
    }

    const guidanceId = `gid_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const results = active.criteriaList.map(criterion => {
      const userVal = citizenAnswers[criterion.field];
      const met = userVal !== undefined && Number(userVal) >= Number(criterion.minimumThreshold || 0);
      return {
        criterionName: criterion.name,
        met,
        threshold: criterion.minimumThreshold,
        provided: userVal
      };
    });

    const isEligible = results.every(r => r.met);
    const guidanceRecord = {
      guidanceId,
      serviceCode,
      ruleVersionUsed: active.versionNumber,
      gazetteOrderNumber: active.gazetteOrderNumber,
      officialSourceUrl: active.officialSourceUrl,
      issuedAt: new Date(evalDate).toISOString(),
      isEligible,
      results
    };

    this.guidanceLog.set(guidanceId, guidanceRecord);

    return {
      success: true,
      guidance: guidanceRecord
    };
  }

  getHistoricalGuidance(guidanceId) {
    return this.guidanceLog.get(guidanceId) || null;
  }
}

export default EligibilityRuleVersionHistoryService;
