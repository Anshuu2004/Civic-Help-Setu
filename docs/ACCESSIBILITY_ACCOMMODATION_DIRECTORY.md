# Civic Service Accessibility Accommodation Directory (#1908)

## Architecture & Modular Integration
Extends Civic Help Setu's existing `CivicOfficeAccessibilityDirectoryService` (`src/services/civicOfficeAccessibilityDirectoryService.js`), `CIVIC_OFFICES` (`src/data/locationOffices.js`), `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/civicOfficeAccessibilityDirectoryService.js`
  - Preserves existing `CivicOfficeAccessibilityDirectoryService` exports while adding `AccessibilityAccommodationDirectoryStore`, `ACCOMMODATION_STATUS` (`verified`, `not_available`, `unknown`), `evaluateEvidenceFreshness` (flags evidence > 180 days as `stale`), `hasForbiddenAccommodationData`, and `authorizeAccommodationReviewer`.
- **API Handler**: `api/_lib/handlers/accessibility-accommodation.js` registered under `"accessibility-accommodation"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/AccessibilityAccommodationDirectoryWorkspace.jsx` mounted at `/accessibility-accommodation` and `/accommodation-directory`.

## Data Handling, Limitations & Privacy-by-Design
- **Zero Personal Disability Data**: `hasForbiddenAccommodationData` rejects personal medical diagnoses, disability percentages, UDID numbers, Aadhaar, PAN, phone numbers, emails, OTPs, and biometrics (`400 forbidden_personal_or_disability_data`).
- **Verified vs. Unknown**: Missing or unaudited accommodation channels are explicitly labeled `Unknown` rather than assumed available.
- **Human Review & Stale Evidence**: Citizen corrections enter `pending_human_review` and require least-privilege reviewer authorization (`accessibility_reviewer`, `office_admin`, `operator`, `admin`) + matching jurisdiction; evidence older than 180 days is flagged `Stale Evidence`.

## Configuration, Monitoring & Maintenance Ownership
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for review and audit-log endpoints.
- **Monitoring & Ownership**: Civic Accessibility Maintainers monitor `400 forbidden_personal_or_disability_data`, `401/403` auth failures, stale evidence counts, and `accommodation_correction_approve` / `reject` audit events.
- **Rollback**: Remove `"accessibility-accommodation"` from `api/[...path].js` and `/accessibility-accommodation` / `/accommodation-directory` from `src/App.jsx`.
