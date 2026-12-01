/**
 * Civic Scheme Rule-Change Impact Analyzer (#1875)
 *
 * Evaluates how proposed eligibility rule changes affect a synthetic cohort
 * of applicants (newly eligible, newly excluded, unchanged).
 */

export function analyzeRuleChangeImpact(oldRuleFn, newRuleFn, cohort = []) {
  let newlyEligible = 0;
  let newlyExcluded = 0;
  let unchanged = 0;

  for (const applicant of cohort) {
    const before = Boolean(oldRuleFn(applicant));
    const after = Boolean(newRuleFn(applicant));
    if (!before && after) newlyEligible += 1;
    else if (before && !after) newlyExcluded += 1;
    else unchanged += 1;
  }

  return { totalEvaluated: cohort.length, newlyEligible, newlyExcluded, unchanged };
}
