/**
 * Civic Service Eligibility Rule Test Harness (#1889)
 *
 * Runs deterministic boundary and edge-case test suites against civic
 * eligibility rule evaluators before rule versions are published.
 */

export function runEligibilityRuleHarness(ruleFn, testCases = []) {
  if (typeof ruleFn !== 'function') {
    throw new Error('ruleFn must be a function.');
  }

  const failures = [];
  for (const tc of testCases) {
    const actual = Boolean(ruleFn(tc.input));
    if (actual !== Boolean(tc.expectedEligible)) {
      failures.push({
        caseId: tc.id || 'unnamed',
        expected: Boolean(tc.expectedEligible),
        actual,
      });
    }
  }

  return {
    totalCases: testCases.length,
    passed: testCases.length - failures.length,
    failed: failures.length,
    allPassed: failures.length === 0,
    failures,
  };
}
