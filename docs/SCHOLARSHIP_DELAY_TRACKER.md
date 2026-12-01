# Scholarship Disbursement Delay and Appeal Tracker (#1402)

## Architecture
Extends Civic Help Setu's existing `SCHOLARSHIP_DIRECTORY` (`src/data/scholarshipDirectoryData.js`), `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/scholarshipDelayTrackerService.js`
  - Distinguishes 5 disbursement stages (`application_submitted`, `institute_verified`, `nodal_approved_sanctioned`, `pfms_bank_credit_pending`, `bank_credited`) with published SLAs.
  - Calculates `elapsedDays` and `overdueDays` (`evaluateStageDelay`), labels user-entered statuses `unverified_user_entered`, and generates nodal escalation drafts (`prepareEscalationDraft`).
- **API Handler**: `api/_lib/handlers/scholarship-delay-tracker.js` registered under `"scholarship-delay-tracker"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/ScholarshipDelayTrackerWorkspace.jsx` mounted at `/scholarship-delay-tracker` and `/scholarship-appeal`.

## Data Provenance & Privacy-by-Design
- **Official Schemes vs. User Entries**: Official scheme metadata carries `portalUrl`, `sourceUrl`, `jurisdiction`, and `effectiveDate`; applicant-entered stage records are explicitly labeled `Unverified (User-Entered)`.
- **Zero-PII Policy**: Rejects Aadhaar, PAN, IFSC/bank account numbers, phone numbers, emails, OTPs, passwords, and biometrics (`400 pii_rejected`).

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for SLA updates and audit logs.
- **Monitoring**: Track `400 pii_rejected`, `401/403` authorization failures, and `scholarship_sla_updated` audit events.
- **Rollback**: Remove `"scholarship-delay-tracker"` from `api/[...path].js` and `/scholarship-delay-tracker` / `/scholarship-appeal` from `src/App.jsx`.
