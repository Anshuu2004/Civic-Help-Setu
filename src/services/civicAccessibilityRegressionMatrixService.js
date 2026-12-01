/**
 * Civic Accessibility Regression Test Matrix Service (#1902)
 *
 * Evaluates civic UI routes and components against WCAG 2.1 AA regression
 * criteria across keyboard navigation, screen reader semantics, contrast,
 * and mobile viewport responsiveness.
 */

export const WCAG_CRITERIA = Object.freeze({
  KEYBOARD_NAVIGATION: 'KEYBOARD_NAVIGATION',
  SCREEN_READER_LABELS: 'SCREEN_READER_LABELS',
  COLOR_CONTRAST_AA: 'COLOR_CONTRAST_AA',
  RESPONSIVE_NO_OVERFLOW: 'RESPONSIVE_NO_OVERFLOW',
  FOCUS_VISIBLE: 'FOCUS_VISIBLE',
});

export const MATRIX_STATUS = Object.freeze({
  PASS: 'PASS',
  FAIL: 'FAIL',
  BLOCKED: 'BLOCKED',
});

/**
 * Evaluates a single route's accessibility check results against WCAG AA requirements.
 */
export function evaluateRouteAccessibility(routeEntry) {
  if (!routeEntry || !routeEntry.route) {
    throw new Error('Route entry must include a valid route path.');
  }

  const checks = routeEntry.checks || {};
  const failedCriteria = [];

  for (const criterion of Object.keys(WCAG_CRITERIA)) {
    if (checks[criterion] !== true) {
      failedCriteria.push(criterion);
    }
  }

  return {
    route: routeEntry.route,
    componentName: routeEntry.componentName || 'UnknownComponent',
    status: failedCriteria.length === 0 ? MATRIX_STATUS.PASS : MATRIX_STATUS.FAIL,
    passedCount: Object.keys(WCAG_CRITERIA).length - failedCriteria.length,
    totalCriteria: Object.keys(WCAG_CRITERIA).length,
    failedCriteria,
  };
}

/**
 * Generates an aggregated accessibility regression matrix report across all tested routes.
 */
export function buildAccessibilityRegressionMatrix(routeEntries = []) {
  if (!Array.isArray(routeEntries) || routeEntries.length === 0) {
    return {
      totalRoutes: 0,
      passedRoutes: 0,
      failedRoutes: 0,
      compliancePct: 100,
      releaseBlocked: false,
      results: [],
    };
  }

  const results = routeEntries.map(evaluateRouteAccessibility);
  const passedRoutes = results.filter((r) => r.status === MATRIX_STATUS.PASS).length;
  const failedRoutes = results.length - passedRoutes;
  const compliancePct = Number(((passedRoutes / results.length) * 100).toFixed(2));

  return {
    totalRoutes: results.length,
    passedRoutes,
    failedRoutes,
    compliancePct,
    releaseBlocked: failedRoutes > 0,
    results,
  };
}
