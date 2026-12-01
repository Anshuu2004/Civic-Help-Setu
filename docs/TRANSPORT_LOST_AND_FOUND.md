# Public Transport Lost-and-Found Claim Coordination Portal (#1410)

## Architecture
Extends Civic Help Setu's existing transit (`TRANSIT_MODES` from `publicTransportAccessPlannerService.js`), URL sanitization (`safeHttpUrl`), rate-limiting (`abuseGuard.js`), and serverless API router (`api/[...path].js`) patterns:

- **Domain Service**: `src/services/transportLostAndFoundService.js`
  - Uses category, transit mode, route, stop-corridor, and approximate time attributes.
  - Redacts phone numbers, emails, and exact seat/coach/GPS/house-number locations in all public views.
  - Enforces operator/depot/police-desk role and jurisdiction authorization for official depot records, match proposals (`matched_pending_proof`), and proof-of-ownership decisions (`verified_claim_approved`, `rejected`, `handed_over`).
- **API Handler**: `api/_lib/handlers/transport-lost-and-found.js` registered under `"transport-lost-and-found"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/TransportLostAndFoundWorkspace.jsx` mounted at `/transport-lost-and-found` and `/lost-and-found`.

## Data Provenance & Privacy-by-Design
- **Official vs. Citizen Distinction**: Official depot/operator records carry `sourceUrl`, `jurisdiction`, `effectiveDate`, and `lastVerifiedAt`. Citizen reports are labeled `Citizen Report (Redacted)`.
- **Zero-PII Policy**: Rejects Aadhaar, PAN, OTPs, passwords, and biometrics (`400 pii_rejected`); redacts contact details and exact locations before public display.
- **Auditability**: All official found-item logs, match proposals, and claim decisions are appended to `auditLog`.

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for operator endpoints.
- **Monitoring**: Monitor `400 pii_rejected`, `401/403` authorization failures, `429` rate-limit hits, and `claim_decision_recorded` audit events.
- **Rollback**: Remove `"transport-lost-and-found"` from `api/[...path].js` and `/transport-lost-and-found` / `/lost-and-found` from `src/App.jsx`.
