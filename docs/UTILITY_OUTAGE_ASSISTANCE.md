# Civic Utility Outage Assistance Pathway (#1910)

## Architecture & Modular Integration
Extends Civic Help Setu's existing `UPPCL_DISCOMS` (`src/services/upElectricityOutageService.js`), `WATER_BOARD_AUTHORITIES` (`src/services/waterMeterDisputeService.js`), `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/utilityOutageAssistanceService.js`
  - Covers `electricity`, `water`, and `piped_gas` across state/ULB jurisdictions (`IN-DL`, `IN-UP`, `IN-KA`).
  - Separates `emergency_hazard` safety notices (`112`, `1912`, `1906`) from `routine_outage` portal ticketing.
  - Evaluates contact freshness (`evaluateContactFreshness`), flagging contacts older than 90 days as `stale`.
  - Queues community outage observations (`pending_human_review`) and enforces least-privilege review (`authorizeUtilityReviewer`) with audit logging.
- **API Handler**: `api/_lib/handlers/utility-outage-assistance.js` registered under `"utility-outage-assistance"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/UtilityOutageAssistanceWorkspace.jsx` mounted at `/utility-outage-assistance` and `/outage-assistance`.

## Data Handling, Limitations & Maintenance Ownership
- **Zero-PII Policy**: Rejects Aadhaar, PAN, phone numbers, emails, OTPs, passwords, and biometrics (`400 pii_rejected`); only corridor-level locations are accepted.
- **Rate Limiting & Auth**: `40` requests/minute via `abuseGuard.js`; review and contact re-verification endpoints require `CLERK_SECRET_KEY` authentication and matching jurisdiction.
- **Ownership & Rollback**: Utility Operations Maintainers monitor `400 pii_rejected`, `401/403` auth failures, stale contact counts, and audit log events. Rollback by removing `"utility-outage-assistance"` from `api/[...path].js` and `/utility-outage-assistance` / `/outage-assistance` from `src/App.jsx`.
