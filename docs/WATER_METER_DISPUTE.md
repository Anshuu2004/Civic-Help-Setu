# Municipal Water-Bill Meter Reading Dispute Workspace (#1407)

## Architecture
Extends Civic Help Setu's existing water tariff rules (`PMC_TARIFF`, `DJB_TARIFF`, `BWSSB_TARIFF` from `src/services/waterBillTariff.js`), `safeHttpUrl` (`src/utils/safeContent.js`), rate limiter (`api/_lib/abuseGuard.js`), and serverless API router (`api/[...path].js`):

- **Domain Service**: `src/services/waterMeterDisputeService.js`
  - Preserves chronological timestamped meter readings (`addReading`), compares billing periods (`compareBillingPeriods`) to flag anomalous spikes or estimated bills without asserting fraud, redacts consumer/account IDs and house addresses (`redactAccountAndAddress`), and exports authority-specific complaint packets (`generateDisputeComplaintPacket`).
- **API Handler**: `api/_lib/handlers/water-meter-dispute.js` registered under `"water-meter-dispute"` in `api/[...path].js`.
- **UI Workspace**: `src/pages/WaterMeterDisputeWorkspace.jsx` mounted at `/water-meter-dispute` and `/water-bill-dispute`.

## Data Provenance & Privacy-by-Design
- **Official Tariff Provenance**: Water board authorities include `sourceUrl`, `jurisdiction`, `effectiveDate`, and `lastVerifiedDate`; unknown municipal boards are marked `Unverified`.
- **Zero-PII & Redaction**: Rejects Aadhaar, PAN, OTPs, passwords, and biometrics (`400 pii_rejected`); redacts consumer account numbers and house addresses in public/shared views.

## Configuration, Deployment, Monitoring & Rollback
- **Rate Limiting**: `40` requests/minute per client IP via `api/_lib/abuseGuard.js`.
- **Authentication**: Uses `CLERK_SECRET_KEY` via `@clerk/clerk-sdk-node` for inspector/billing-officer review endpoints.
- **Monitoring**: Track `400 pii_rejected`, `401/403` authorization failures, and `water_dispute_reviewed` audit events.
- **Rollback**: Remove `"water-meter-dispute"` from `api/[...path].js` and `/water-meter-dispute` / `/water-bill-dispute` from `src/App.jsx`.
