# Civic-Service Recommendation Feedback Loop (#1590)

## Architecture
- **Domain Service** (`src/services/recommendationFeedbackLoopService.js`):
  - Extends `RECOMMENDATION_DISCLAIMER` and `INTENT_MAPPINGS` (`recommendationEngine.js`).
  - Collects citizen feedback (`helpful`, `not_relevant`, `wrong_jurisdiction`, `outdated_prerequisites`), aggregates signals per service, flags low-helpful-rate services for human review, and supports bounded reviewer weight adjustments (`[-0.15, +0.15]`).
- **API Handler** (`api/_lib/handlers/recommendation-feedback-loop.js` registered at `/api/recommendation-feedback-loop`):
  - `GET /` returns aggregated feedback summary, `POST /feedback` requires authentication (`401`), and `POST /review` & `GET /audit-log` enforce `admin`/`reviewer`/`maintainer` roles (`403`).
- **UI Workspace** (`src/pages/RecommendationFeedbackLoopWorkspace.jsx`, routes `/recommendation-feedback` & `/feedback-loop`):
  - Responsive, accessible UI with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Provenance Separation**: Citizen feedback is tagged `citizen_entered`, automated review flags are tagged `ai_suggestion`, and human-approved adjustments are tagged `official_record`.
- **Fairness & Bounds**: Citizen feedback never auto-modifies official rules; reviewer adjustments are strictly bounded to `[-0.15, +0.15]`.
- **Privacy-by-Design**: Rejects Aadhaar, PAN, OTPs, and passwords (`400 pii_rejected`); audit logs exclude PII.

## Configuration, Maintenance & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (40 req/min).
- **Maintenance & Monitoring**: Review flagged services (`needsReview: true`) and monitor `403` denials via `GET /audit-log`.
- **Rollback**: Remove `"recommendation-feedback-loop"` from `api/[...path].js` and `/recommendation-feedback` routes from `src/App.jsx`, or revert the feature commit.
