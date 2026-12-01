# Voter Roll Inclusion & Electoral Detail Correction Assistant (#1405)

## Architecture
Built using Civic Help Setu's `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), serverless API router (`api/[...path].js`), and lazy-loaded workspace pattern (`src/App.jsx`):

- **Domain Service**: `src/services/voterRollAssistantService.js`
  - Maps resident tasks (`new_inclusion`, `nri_inclusion`, `address_shift`, `detail_correction`, `epic_replacement`, `deletion_objection`) to official ECI forms (`Form 6`, `Form 6A`, `Form 7`, `Form 8`) with document checklists, `sourceUrl`, `effectiveDate`, `lastVerifiedAt`, and explicit `Guidance Only` disclaimers.
  - Publishes verified BLO/ERO lookup sources (`BLO_ERO_SOURCES`) and provides a privacy-preserving application reference tracker (`trackApplication`).
- **API Handler**: `api/_lib/handlers/voter-roll-assistant.js` registered under `"voter-roll-assistant"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/VoterRollAssistantWorkspace.jsx` mounted at `/voter-roll-assistant` and `/electoral-assistant`.

## Data Provenance & Privacy-by-Design
- **Guidance vs. Official Submission**: Clearly distinguishes Civic Help Setu guidance/local tracking from official submission on `https://voters.eci.gov.in`.
- **Zero-PII Policy**: Rejects Aadhaar, PAN, phone numbers, emails, OTPs, passwords, and biometrics (`400 pii_rejected`).

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for BLO/ERO source updates and audit logs.
- **Monitoring**: Track `400 pii_rejected`, `401/403` authorization failures, and `blo_source_updated` audit events.
- **Rollback**: Remove `"voter-roll-assistant"` from `api/[...path].js` and `/voter-roll-assistant` / `/electoral-assistant` from `src/App.jsx`.
