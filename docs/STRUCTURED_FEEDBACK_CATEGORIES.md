# Structured Civic-Service Feedback Categories (#1548)

## Overview
Provides structured, actionable feedback categories for Civic Help Setu service entries while keeping official service metadata (`officialUrl`, `lastVerified`) clearly separated from user-submitted reports (`isOfficialClaim: false`).

## Architecture
- **Service (`src/services/structuredFeedbackCategoriesService.js`)**:
  - Defines `FEEDBACK_CATEGORIES` (`outdated_official_link`, `incorrect_fee_or_timeline`, `missing_document_guidance`, `accessibility_or_language_barrier`, `counter_or_portal_downtime`, `positive_verification`).
  - `submitStructuredFeedback` validates category, summary length (`5–300` chars), zero-PII (`hasForbiddenPII`), and HTTP/HTTPS `observedUrl` (`safeHttpUrl`).
  - `migrateLegacyFeedbackRecord` safely upgrades legacy unstructured feedback records.
  - `moderateStructuredFeedback` enforces `admin`/`maintainer`/`moderator` authorization and records `STRUCTURED_FEEDBACK_AUDIT_KEY`.
- **API (`api/_lib/handlers/structured-feedback.js`)**:
  - Registered at `/api/structured-feedback` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /audit-log`, `POST /submit`, `POST /moderate`.
- **UI (`src/pages/StructuredFeedbackWorkspace.jsx`)**:
  - Routed at `/structured-feedback` and `/feedback-categories` in `src/App.jsx`.

## Data Handling & Limitations
- Rejects emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- Persists feedback and audit logs in `localStorage` (browser) or in-memory (serverless/SSR).
