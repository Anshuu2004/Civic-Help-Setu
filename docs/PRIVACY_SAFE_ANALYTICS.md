# Privacy-Safe Analytics for Feature Usage (#1587)

## Architecture
- **Domain Service** (`src/services/privacySafeFeatureAnalyticsService.js`):
  - Extends `HighCardinalityTelemetryGuardService` (`highCardinalityTelemetryGuardService.js`).
  - Uses strict allowlists (`ALLOWLISTED_FEATURES`, `ALLOWLISTED_EVENTS`) with zero user IDs, IP addresses, or free-text fields.
  - Enforces opt-out (`optInAnalytics: false`) and k-anonymity suppression (`kAnonymityThreshold = 5` default).
- **API Handler** (`api/_lib/handlers/privacy-safe-analytics.js` registered at `/api/privacy-safe-analytics`):
  - `POST /event` validates allowlists and rejects PII (`400`); `GET /summary` and `POST /config` enforce authentication (`401`) and `admin`/`maintainer`/`analyst` roles (`403`).
- **UI Workspace** (`src/pages/PrivacySafeAnalyticsWorkspace.jsx`, routes `/feature-analytics` & `/privacy-analytics`):
  - Responsive, accessible UI with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Privacy-by-Design**: Any payload containing Aadhaar, PAN, email, phone, userId, IP, OTP, or password is rejected (`400 pii_rejected`).
- **K-Anonymity**: Buckets with fewer than `kAnonymityThreshold` events are suppressed from analyst summaries to prevent re-identification.
- **Limitations**: Aggregates coarse daily counters only; individual user journeys cannot be reconstructed.

## Configuration, Maintenance & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (60 req/min) and configurable `kAnonymityThreshold` (`1..100`).
- **Maintenance & Monitoring**: Monitor `400 pii_rejected` and `403` summary-access denials.
- **Rollback**: Remove `"privacy-safe-analytics"` from `api/[...path].js` and `/feature-analytics` routes from `src/App.jsx`, or revert the feature commit.
