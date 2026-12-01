# Household Waste Collection Missed-Pickup Reliability Tracker (#1408)

## Architecture
Built as a dedicated household collection schedule & missed-pickup workflow distinct from general open-dumping/litter enforcement (`solidWasteAuditService.js`), reusing Civic Help Setu's `safeHttpUrl` (`safeContent.js`), rate limiter (`abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/wasteCollectionReliabilityService.js`
  - **Schedule Versions**: `publishScheduleVersion` tracks versioned ward/route calendars with `sourceUrl`, `jurisdiction`, `effectiveDate`, and `lastVerifiedAt` (unverified routes are explicitly labeled `Unverified`).
  - **Duplicate Clustering**: `reportMissedPickup` groups duplicate resident reports on the same `(wardId, routeCode, missedDate, wasteStream)` into a single cluster.
  - **Authority Resolution**: `respondToCluster` records sanitation contractor/officer responses (`acknowledged`, `dispatched_recovery_van`, `resolved_collected`, `unverified_disputed`) in `authorityResponseHistory` and `auditLog`.
  - **Aggregate Metrics**: `getWardReliabilityMetrics` computes `onTimeReliabilityPercent` and `resolutionRatePercent`.
- **API Handler**: `api/_lib/handlers/waste-collection-reliability.js` registered under `"waste-collection-reliability"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/WasteCollectionReliabilityWorkspace.jsx` mounted at `/waste-collection-reliability` and `/missed-pickup-tracker`.

## Data Provenance & Privacy-by-Design
- **Verified Schedules vs. Community Clusters**: Official schedule versions carry municipal `sourceUrl`, `effectiveDate`, and `lastVerifiedAt`; resident observations are labeled `Community Cluster`.
- **Zero-PII Policy**: Rejects Aadhaar, PAN, phone numbers, emails, OTPs, passwords, and biometrics (`400 pii_rejected`).

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for schedule publishing and cluster resolution.
- **Monitoring**: Track `400 pii_rejected`, `401/403` authorization failures, cluster `observationCount` spikes, and `missed_pickup_response_recorded` audit events.
- **Rollback**: Remove `"waste-collection-reliability"` from `api/[...path].js` and `/waste-collection-reliability` / `/missed-pickup-tracker` from `src/App.jsx`.
