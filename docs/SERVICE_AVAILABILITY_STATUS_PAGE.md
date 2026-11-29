# Civic Help Setu Service Availability Status Page (#1596)

## Architecture
- **Domain Service** (`src/services/serviceAvailabilityStatusPageService.js`):
  - Extends `FeatureAvailabilitySloService` (`featureAvailabilitySloService.js`) and `NOTICE_TIME_ZONE` (`serviceAvailabilityNoticeService.js`).
  - Computes per-component SLO availability and P95 latency, manages maintainer-published incidents, and stores citizen-reported outage signals separately.
- **API Handler** (`api/_lib/handlers/service-availability-status.js` registered at `/api/service-availability-status`):
  - Public `GET /` snapshot, authenticated `POST /citizen-signal` (`401` if unauthenticated), and maintainer/admin-only `POST /incidents`, `POST /incidents/resolve`, and `GET /audit-log` (`403` for non-maintainers).
- **UI Page** (`src/pages/ServiceAvailabilityStatusPage.jsx`, routes `/status` & `/service-status`):
  - Responsive, accessible status page with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Provenance Separation**: Official telemetry and maintainer incidents are tagged `official_record`; citizen-reported signals are tagged `citizen_entered` and never overwrite official component status.
- **Privacy-by-Design**: Aadhaar numbers, PAN, OTPs, passwords, and biometrics are rejected at both service and API layers (`400 pii_rejected`).
- **Limitations**: Browser `localStorage` persistence is used for client-side demos/offline mode; production multi-region deployments should back the API handler with a shared persistent store.

## Configuration, Monitoring & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (60 req/min) and IST (`Asia/Kolkata`) display timezone.
- **Maintenance & Monitoring**: Monitor `401`/`403` denials, `400 pii_rejected` rejections, and active incident resolution times via `GET /audit-log`.
- **Rollback**: Remove `"service-availability-status"` from `api/[...path].js` and `/status` routes from `src/App.jsx`, or revert the feature commit.

