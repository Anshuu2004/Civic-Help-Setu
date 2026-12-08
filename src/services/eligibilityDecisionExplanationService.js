/**
 * Eligibility Decision Explanation Panel Service
 * Issue #1553: Add an eligibility decision explanation panel
 *
 * Provides granular, criterion-by-criterion explainability for civic
 * service eligibility evaluations, making clear which official statutory rule
 * passed or failed and what documentation can resolve disqualifications.
 */

export const RULE_EVAL_STATUS = {
  SATISFIED: 'SATISFIED',
  UNSATISFIED: 'UNSATISFIED',
  INSUFFICIENT_INFORMATION: 'INSUFFICIENT_INFORMATION'
};

export class EligibilityDecisionExplanationService {
  /**
   * Evaluates citizen profile parameters against service criteria
   * and builds an explainable decision breakdown.
   */
  explainDecision(criteriaDefinitions, applicantProfile) {
    if (!Array.isArray(criteriaDefinitions) || criteriaDefinitions.length === 0) {
      return {
        success: false,
        code: 'INVALID_CRITERIA',
        message: 'No criteria definitions provided for evaluation.'
      };
    }

    const ruleBreakdown = [];
    let overallEligible = true;
    let hasMissingInfo = false;

    for (const rule of criteriaDefinitions) {
      const { ruleId, title, statutoryReference, officialSource, evaluator } = rule;
      const applicantValue = applicantProfile ? applicantProfile[rule.field] : undefined;

      let status = RULE_EVAL_STATUS.SATISFIED;
      let reason = '';
      let remediation = null;

      if (applicantValue === undefined || applicantValue === null) {
        status = RULE_EVAL_STATUS.INSUFFICIENT_INFORMATION;
        reason = `Information for '${title}' was not supplied in the profile.`;
        remediation = rule.remediationHint || 'Provide the requested parameter to evaluate this condition.';
        hasMissingInfo = true;
        overallEligible = false;
      } else {
        const evalResult = evaluator(applicantValue, applicantProfile);
        if (!evalResult.passed) {
          status = RULE_EVAL_STATUS.UNSATISFIED;
          reason = evalResult.reason || `Value did not meet criteria requirement.`;
          remediation = evalResult.remediation || rule.remediationHint || 'Review official scheme rules for exceptions.';
          overallEligible = false;
        } else {
          reason = evalResult.reason || `Criteria successfully met.`;
        }
      }

      ruleBreakdown.push({
        ruleId,
        title,
        status,
        reason,
        remediation,
        statutoryReference: statutoryReference || null,
        officialSource: officialSource || null
      });
    }

    const decisionSummary = overallEligible
      ? 'LIKELY_ELIGIBLE'
      : hasMissingInfo
      ? 'INCOMPLETE_DATA'
      : 'LIKELY_INELIGIBLE';

    return {
      success: true,
      decisionSummary,
      overallEligible,
      rulesEvaluatedCount: ruleBreakdown.length,
      rulesPassedCount: ruleBreakdown.filter(r => r.status === RULE_EVAL_STATUS.SATISFIED).length,
      ruleBreakdown,
      evaluatedAt: new Date().toISOString()
    };
  }
}

export default EligibilityDecisionExplanationService;
