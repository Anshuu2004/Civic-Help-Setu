import { describe, it, expect } from 'vitest';
import {
  WCAG_CRITERIA,
  MATRIX_STATUS,
  evaluateRouteAccessibility,
  buildAccessibilityRegressionMatrix,
} from './civicAccessibilityRegressionMatrixService';

const ALL_PASS_CHECKS = {
  [WCAG_CRITERIA.KEYBOARD_NAVIGATION]: true,
  [WCAG_CRITERIA.SCREEN_READER_LABELS]: true,
  [WCAG_CRITERIA.COLOR_CONTRAST_AA]: true,
  [WCAG_CRITERIA.RESPONSIVE_NO_OVERFLOW]: true,
  [WCAG_CRITERIA.FOCUS_VISIBLE]: true,
};

describe('Civic Accessibility Regression Test Matrix (#1902)', () => {
  it('passes a route when all WCAG criteria are satisfied', () => {
    const res = evaluateRouteAccessibility({
      route: '/nearby',
      componentName: 'NearbyOffices',
      checks: ALL_PASS_CHECKS,
    });
    expect(res.status).toBe(MATRIX_STATUS.PASS);
    expect(res.failedCriteria).toEqual([]);
    expect(res.passedCount).toBe(5);
  });

  it('fails a route and lists missing WCAG criteria', () => {
    const res = evaluateRouteAccessibility({
      route: '/grievance',
      componentName: 'GrievanceForm',
      checks: {
        ...ALL_PASS_CHECKS,
        [WCAG_CRITERIA.COLOR_CONTRAST_AA]: false,
      },
    });
    expect(res.status).toBe(MATRIX_STATUS.FAIL);
    expect(res.failedCriteria).toEqual([WCAG_CRITERIA.COLOR_CONTRAST_AA]);
  });

  it('builds aggregated regression matrix and blocks release on failures', () => {
    const matrix = buildAccessibilityRegressionMatrix([
      { route: '/', componentName: 'HomePage', checks: ALL_PASS_CHECKS },
      {
        route: '/nearby',
        componentName: 'NearbyOffices',
        checks: { ...ALL_PASS_CHECKS, [WCAG_CRITERIA.FOCUS_VISIBLE]: false },
      },
    ]);

    expect(matrix.totalRoutes).toBe(2);
    expect(matrix.passedRoutes).toBe(1);
    expect(matrix.failedRoutes).toBe(1);
    expect(matrix.compliancePct).toBe(50);
    expect(matrix.releaseBlocked).toBe(true);
  });

  it('handles empty route list gracefully', () => {
    const matrix = buildAccessibilityRegressionMatrix([]);
    expect(matrix.totalRoutes).toBe(0);
    expect(matrix.releaseBlocked).toBe(false);
  });
});
