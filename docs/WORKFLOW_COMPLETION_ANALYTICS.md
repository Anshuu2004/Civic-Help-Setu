# Civic Service Workflow Completion Analytics for Maintainers (#1915)

## Architecture & Modular Integration
Extends Civic Help Setu's existing `privacySafeFeatureAnalyticsService.js` (`#1587`), `HighCardinalityTelemetryGuardService`, rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/privacySafeFeatureAnalyticsService.js`
  - Preserves all existing `#1587` exports while adding `ALLOWLISTED_WORKFLOW_STEPS`, `hasProhibitedTrackingPayload`, `authorizeAnalyticsMaintainer`, and `WorkflowCompletionAnalyticsService`.
  - Records only daily aggregate step counts (`entered`, `completed`, `abandoned`) for allowlisted workflows/steps, respects `optInAnalytics: false`, suppresses cohorts smaller than `minCohortThreshold` (default `10`), and automatically purges daily buckets older than `retentionDays` (default `30`).
- **API Handler**: `api/_lib/handlers/workflow-completion-analytics.js` registered under `"workflow-completion-analytics"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/WorkflowCompletionAnalyticsWorkspace.jsx` mounted at `/workflow-completion-analytics` and `/maintainer-analytics`.

## Data Handling, Limitations & Maintenance Ownership
- **No Identifiers or Session Replay**: `hasProhibitedTrackingPayload` rejects `sessionId`, `sessionReplay`, `domSnapshot`, `mouseEvents`, `keystrokes`, `userId`, `deviceId`, `ip`, `cookie`, `aadhaar`, `pan`, `email`, `phone`, `otp`, and `password` (`400 prohibited_tracking_or_identifier`).
- **Least-Privilege Access**: Aggregate summaries and policy updates require `CLERK_SECRET_KEY` authentication (`maintainer`, `analyst`, `admin`), with policy changes audited in `auditLog`.
- **Ownership & Rollback**: Platform Maintainers monitor `suppressedCount`, `400 prohibited_tracking_or_identifier`, and `workflow_analytics_policy_updated` audit events. Rollback by removing `"workflow-completion-analytics"` from `api/[...path].js` and `/workflow-completion-analytics` / `/maintainer-analytics` from `src/App.jsx`.
