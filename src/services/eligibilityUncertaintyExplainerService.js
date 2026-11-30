/**
 * Civic Service Eligibility Uncertainty Explainer Service
 * Issue #1679: Create a civic service eligibility uncertainty explainer
 *
 * Implements a nuanced eligibility reasoning tool that avoids false certainty:
 * - Distinguishes between CONFIRMED, UNKNOWN, and CONFLICTING criteria
 * - Explicitly links each criterion to official source documents & last-verified dates
 * - Allows citizens to update or correct incomplete facts interactively
 * - Explicitly disclaims official approval (informational advisory only)
 */

export const CRITERION_CERTAINTY = {
  CONFIRMED_MET: 'CONFIRMED_MET',
  CONFIRMED_FAILED: 'CONFIRMED_FAILED',
  UNKNOWN_MISSING_DATA: 'UNKNOWN_MISSING_DATA',
  CONFLICTING_EVIDENCE: 'CONFLICTING_EVIDENCE'
};

export class EligibilityUncertaintyExplainerService {
  /**
   * Evaluates criteria against applicant profile, explicitly highlighting areas of doubt
   */
  explainUncertainty(criteriaRules, applicantProfile = {}) {
    if (!Array.isArray(criteriaRules) || criteriaRules.length === 0) {
      return { success: false, code: 'NO_RULES', message: 'No criteria rules provided for evaluation.' };
    }

    const evaluatedCriteria = [];
    let confirmedPassCount = 0;
    let confirmedFailCount = 0;
    let unknownCount = 0;
    let conflictCount = 0;

    for (const rule of criteriaRules) {
      const {
        ruleId,
        label,
        field,
        officialSourceUrl,
        lastVerifiedDate,
        validator,
        conflictingSources
      } = rule;

      const applicantValue = applicantProfile[field];
      let certainty = CRITERION_CERTAINTY.CONFIRMED_MET;
      let explanation = '';
      let correctionPrompt = null;

      if (conflictingSources && conflictingSources.length > 0) {
        certainty = CRITERION_CERTAINTY.CONFLICTING_EVIDENCE;
        conflictCount++;
        explanation = `Conflicting guidelines exist between ${conflictingSources.join(' and ')}. Final discretion rests with the scrutiny officer.`;
        correctionPrompt = 'Review local district circulars or obtain Tehsildar pre-verification.';
      } else if (applicantValue === undefined || applicantValue === null || String(applicantValue).trim() === '') {
        certainty = CRITERION_CERTAINTY.UNKNOWN_MISSING_DATA;
        unknownCount++;
        explanation = `Information for '${label}' has not been provided.`;
        correctionPrompt = `Please enter your ${label} to verify this statutory condition.`;
      } else {
        const check = validator(applicantValue, applicantProfile);
        if (check.passed) {
          certainty = CRITERION_CERTAINTY.CONFIRMED_MET;
          confirmedPassCount++;
          explanation = check.reason || 'Requirement verified as satisfied based on provided inputs.';
        } else {
          certainty = CRITERION_CERTAINTY.CONFIRMED_FAILED;
          confirmedFailCount++;
          explanation = check.reason || 'Value does not satisfy the statutory threshold.';
          correctionPrompt = check.remediation || 'Consider exploring alternative scheme categories.';
        }
      }

      evaluatedCriteria.push({
        ruleId,
        label,
        certainty,
        explanation,
        correctionPrompt,
        officialSourceUrl: officialSourceUrl || 'Official Gazette',
        lastVerifiedDate: lastVerifiedDate || new Date().toISOString().slice(0, 10)
      });
    }

    let overallOutcome = 'UNCERTAIN';
    if (confirmedFailCount > 0) {
      overallOutcome = 'LIKELY_INELIGIBLE';
    } else if (unknownCount === 0 && conflictCount === 0 && confirmedPassCount === criteriaRules.length) {
      overallOutcome = 'LIKELY_ELIGIBLE';
    } else {
      overallOutcome = 'CONDITIONAL_OR_UNCERTAIN';
    }

    return {
      success: true,
      overallOutcome,
      summary: {
        totalRules: criteriaRules.length,
        confirmedPassCount,
        confirmedFailCount,
        unknownCount,
        conflictCount
      },
      evaluatedCriteria,
      statutoryDisclaimer:
        'DISCLAIMER: This assessment is an automated informational guide. It does NOT constitute official government approval or guarantee of benefits. The designated competent authority conducts independent scrutiny upon formal application.'
    };
  }
}

export default EligibilityUncertaintyExplainerService;
