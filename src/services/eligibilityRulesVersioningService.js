/**
 * Public-Service Eligibility Rules Versioning System Service
 * Issue #1670: Create a public-service eligibility rules versioning system
 *
 * Implements versioned rule sets with:
 * - Precise effective date ranges [effectiveFrom, effectiveTo]
 * - Overlap rejection preventing contradictory concurrent active rules
 * - Draft & preview support for future policy versions before official publication
 * - Statutory source citations, gazette references, and reviewer attribution
 * - Historical decision attribution linking evaluation results to exact active rule versions
 */

export class EligibilityRulesVersioningService {
  constructor() {
    this.ruleSets = new Map(); // serviceCode -> Array(RuleVersionRecord)
    this.decisionsHistory = new Map(); // decisionId -> DecisionRecord
  }

  /**
   * Registers a version of eligibility rules for a service
   */
  registerRuleVersion(serviceCode, versionPayload, actor) {
    if (!serviceCode || !versionPayload) {
      return { success: false, code: 'INVALID_INPUT', message: 'Service code and version payload required.' };
    }

    const { role, actorId } = actor || {};
    if (role !== 'POLICY_ADMIN' && role !== 'ADMIN') {
      return { success: false, code: 'UNAUTHORIZED', message: 'Only policy admins can publish rule versions.' };
    }

    const {
      versionNumber,
      effectiveFrom,
      effectiveTo,
      sourceUrl,
      gazetteReference,
      changeSummary,
      rules,
      status = 'DRAFT'
    } = versionPayload;

    if (!versionNumber || !effectiveFrom || !Array.isArray(rules) || rules.length === 0) {
      return { success: false, code: 'MISSING_FIELDS', message: 'versionNumber, effectiveFrom, and rules array are required.' };
    }

    const fromDate = new Date(effectiveFrom);
    const toDate = effectiveTo ? new Date(effectiveTo) : null;

    if (isNaN(fromDate.getTime()) || (toDate && isNaN(toDate.getTime()))) {
      return { success: false, code: 'INVALID_DATE', message: 'Dates must be valid ISO date strings.' };
    }

    if (toDate && toDate <= fromDate) {
      return { success: false, code: 'INVALID_PERIOD', message: 'effectiveTo must be strictly after effectiveFrom.' };
    }

    const code = String(serviceCode).trim().toUpperCase();
    if (!this.ruleSets.has(code)) {
      this.ruleSets.set(code, []);
    }
    const existingVersions = this.ruleSets.get(code);

    // Overlap check only applies to PUBLISHED versions
    if (status === 'PUBLISHED') {
      for (const ver of existingVersions) {
        if (ver.status !== 'PUBLISHED') continue;
        const vFrom = new Date(ver.effectiveFrom);
        const vTo = ver.effectiveTo ? new Date(ver.effectiveTo) : new Date('2999-12-31');
        const currentTo = toDate || new Date('2999-12-31');

        const hasOverlap = fromDate < vTo && currentTo > vFrom;
        if (hasOverlap) {
          return {
            success: false,
            code: 'OVERLAPPING_VERSION_PERIOD',
            message: `Effective period overlaps with published version '${ver.versionNumber}' (${ver.effectiveFrom} to ${ver.effectiveTo || 'indefinite'}).`
          };
        }
      }
    }

    const record = {
      serviceCode: code,
      versionNumber: String(versionNumber).trim(),
      effectiveFrom: fromDate.toISOString(),
      effectiveTo: toDate ? toDate.toISOString() : null,
      sourceUrl: sourceUrl || null,
      gazetteReference: gazetteReference || null,
      changeSummary: changeSummary || 'Initial rule definition',
      rules,
      status, // 'DRAFT' or 'PUBLISHED'
      createdBy: actorId,
      publishedAt: status === 'PUBLISHED' ? new Date().toISOString() : null,
      createdAt: new Date().toISOString()
    };

    existingVersions.push(record);

    return {
      success: true,
      serviceCode: code,
      versionNumber: record.versionNumber,
      status: record.status
    };
  }

  /**
   * Resolves the active rule set for a service at a specific point in time
   */
  getActiveRuleVersion(serviceCode, referenceDate = new Date()) {
    const code = String(serviceCode).trim().toUpperCase();
    const versions = this.ruleSets.get(code) || [];
    const refMs = new Date(referenceDate).getTime();

    for (const ver of versions) {
      if (ver.status !== 'PUBLISHED') continue;

      const fromMs = new Date(ver.effectiveFrom).getTime();
      const toMs = ver.effectiveTo ? new Date(ver.effectiveTo).getTime() : Infinity;

      if (refMs >= fromMs && refMs <= toMs) {
        return ver;
      }
    }

    return null;
  }

  /**
   * Previews a future rule version or draft
   */
  previewRuleVersion(serviceCode, versionNumber) {
    const code = String(serviceCode).trim().toUpperCase();
    const versions = this.ruleSets.get(code) || [];
    return versions.find(v => v.versionNumber === versionNumber) || null;
  }

  /**
   * Evaluates eligibility and records the decision tied to the exact rule version
   */
  evaluateWithVersionAttribution(serviceCode, applicantData, evaluationDate = new Date()) {
    const activeVersion = this.getActiveRuleVersion(serviceCode, evaluationDate);
    if (!activeVersion) {
      return {
        success: false,
        code: 'NO_ACTIVE_RULE_VERSION',
        message: 'No published eligibility rule version was active on the requested date.'
      };
    }

    const evaluationResults = [];
    let isEligible = true;

    for (const rule of activeVersion.rules) {
      const applicantVal = applicantData[rule.field];
      let passed = false;

      if (rule.operator === 'GTE') passed = Number(applicantVal) >= Number(rule.threshold);
      else if (rule.operator === 'LTE') passed = Number(applicantVal) <= Number(rule.threshold);
      else if (rule.operator === 'EQUALS') passed = String(applicantVal) === String(rule.threshold);

      if (!passed) isEligible = false;

      evaluationResults.push({
        ruleId: rule.ruleId,
        criterion: rule.label,
        passed,
        actualValue: applicantVal,
        requiredThreshold: rule.threshold
      });
    }

    const decisionId = `dec_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const decisionRecord = {
      decisionId,
      serviceCode,
      ruleVersionUsed: activeVersion.versionNumber,
      gazetteReference: activeVersion.gazetteReference,
      sourceUrl: activeVersion.sourceUrl,
      evaluationDate: new Date(evaluationDate).toISOString(),
      isEligible,
      criteriaResults: evaluationResults
    };

    this.decisionsHistory.set(decisionId, decisionRecord);

    return {
      success: true,
      decision: decisionRecord
    };
  }

  getHistoricalDecision(decisionId) {
    return this.decisionsHistory.get(decisionId) || null;
  }
}

export default EligibilityRulesVersioningService;
