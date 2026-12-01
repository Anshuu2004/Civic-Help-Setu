# Public Bus Stop Accessibility & Amenity Audit (#1409)

## Architecture
Extends Civic Help Setu's existing `transitAccessibilityService.js`, `safeHttpUrl` (`safeContent.js`), rate limiter (`abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/transitAccessibilityService.js`
  - Preserves all existing exports (`ACCESSIBILITY_FEATURES`, `AMENITY_FEATURES`, `VERIFICATION_STATUSES`, `validateTransitStop`, `filterTransitStops`, `submitCorrectionReport`, `resolveCorrectionReport`, `exportTransitStopDossier`).
  - Adds `BUS_STOP_AUDIT_DIRECTORY` with provenance (`sourceUrl`, `jurisdiction`, `effectiveDate`, `lastInspectedAt`, `amenityProvenance`) and explicit `wheelchairCaveat` / `strollerCaveat`.
  - Enforces `validatePhotoPrivacyMetadata` (EXIF stripped + faces/license plates redacted), `hasForbiddenStopAuditPII`, and `authorizeBusStopModerator`.
- **API Handler**: `api/_lib/handlers/bus-stop-accessibility-audit.js` registered under `"bus-stop-accessibility-audit"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/BusStopAccessibilityAuditWorkspace.jsx` mounted at `/bus-stop-accessibility` and `/bus-stop-audit` as a non-map, screen-reader-friendly list directory.

## Data Provenance & Privacy-by-Design
- **Provenance Distinction**: Separates `official_gtfs_audit`, `community_moderated`, and `unverified` stops.
- **Photo Privacy**: Requires EXIF/GPS metadata stripping and bystander face/license-plate redaction before submission.
- **Zero-PII Policy**: Rejects Aadhaar, PAN, phone numbers, emails, OTPs, passwords, and biometrics.

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for moderation endpoints.
- **Monitoring**: Track `400 pii_rejected`, `400 photo_privacy_violation`, `401/403` authorization failures, and `stop_audit_accept` / `stop_audit_reject` audit events.
- **Rollback**: Remove `"bus-stop-accessibility-audit"` from `api/[...path].js` and `/bus-stop-accessibility` / `/bus-stop-audit` from `src/App.jsx`.
