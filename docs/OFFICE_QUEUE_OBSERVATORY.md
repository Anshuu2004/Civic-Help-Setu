# Government Office Queue & Token Wait-Time Observatory (#1411)

## Architecture
The observatory extends Civic Help Setu's existing queue status service and verified office directory (`CIVIC_OFFICES`) without creating a parallel subsystem:

- **Domain Service**: `src/services/civicOfficeQueueStatusBoardService.js`
  - Preserves `#1715` exports (`QUEUE_SOURCE_TYPE`, `CROWD_LEVEL`, `CivicOfficeQueueStatusBoardService`, `postQueueStatus`, `getActiveOfficeStatus`) while adding freshness/confidence scoring, stale report expiration (`staleThresholdMinutes = 60`), service-counter filtering, token availability, counter interruption tracking, manual fallbacks, PII rejection (`hasForbiddenQueuePII`), role/jurisdiction authorization (`authorizeQueueOperator`), and operator audit logging (`getQueueAuditLog`).
- **API Handler**: `api/_lib/handlers/office-queue-observatory.js` registered under `"office-queue-observatory"` in `api/[...path].js`.
  - `GET /api/office-queue-observatory`
  - `GET /api/office-queue-observatory/status?officeId=...`
  - `GET /api/office-queue-observatory/audit-log` (authenticated operator/officer/admin)
  - `POST /api/office-queue-observatory/observe` (opt-in anonymized citizen observation)
  - `POST /api/office-queue-observatory/operator-update` (authenticated + jurisdiction-scoped official update with `http/https` `sourceUrl`)
- **UI Workspace**: `src/pages/OfficeQueueObservatoryWorkspace.jsx` mounted at `/office-queue-observatory` and `/queue-observatory`.

## Data Provenance & Privacy-by-Design
- **No Scraping**: Never scrapes restricted or authenticated government portals; relies strictly on opt-in citizen observations and authorized operator dispatches.
- **Official vs. Community Separation**: Official records display `sourceUrl`, `effectiveDate`, `lastVerifiedAt`, and `jurisdiction`. Community observations are explicitly labeled `Community Observation` and never assert official authority.
- **Zero-PII Policy**: Client and server validation reject Aadhaar, PAN, phone numbers, email addresses, OTPs, passwords, biometrics, and personal token IDs.

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for operator endpoints.
- **Monitoring**: Track `400 pii_rejected`, `401/403` authorization failures, `429` rate-limit hits, and operator audit log entries (`operator_queue_update`).
- **Rollback**: Remove the `"office-queue-observatory"` entry from `api/[...path].js` and the `/office-queue-observatory` / `/queue-observatory` routes from `src/App.jsx`; existing `CivicOfficeQueueStatusBoardService` consumers remain unaffected.
