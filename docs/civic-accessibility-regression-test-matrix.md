# Civic Accessibility Regression Test Matrix (#1902)

## Overview
Provides a deterministic WCAG 2.1 AA regression matrix evaluator for civic UI routes, gating releases when keyboard navigation, screen reader labels, contrast, or responsive layout checks fail.

## Verification
Run `npx vitest run src/services/civicAccessibilityRegressionMatrixService.test.js`.
