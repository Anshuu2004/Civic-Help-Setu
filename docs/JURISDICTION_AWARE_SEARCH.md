# Jurisdiction-Aware Service Search & Filtering (#1547)

## Overview
Provides transparent, jurisdiction-aware search and filtering across Civic Help Setu service entries using `INDIAN_STATES_AND_UTS` and `JURISDICTION_LEVELS` (`src/data/jurisdictions.js`), while preserving the invariant that services without jurisdiction metadata are classified as `unknown` (never assumed `national`).

## Architecture
- **Service (`src/services/jurisdictionSearchService.js`)**:
  - `normalizeServiceJurisdiction` normalizes structured `{ level, state, district }` and legacy string fields, defaulting missing values to `level: 'unknown'`.
  - `searchServicesByJurisdiction` ranks exact State/UT matches above National fallbacks, provides explainable `matchReason` labels, rejects PII in search queries (`hasForbiddenPII`), and retains official `officialUrl` and `lastVerified` context.
  - `updateServiceJurisdictionOverride` enforces `admin`/`maintainer` authorization (`401`/`403`) for jurisdiction metadata overrides.
- **API (`api/_lib/handlers/jurisdiction-search.js`)**:
  - Registered at `/api/jurisdiction-search` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `POST /override`.
- **UI (`src/pages/JurisdictionSearchWorkspace.jsx`)**:
  - Routed at `/jurisdiction-search` and `/services/jurisdiction` in `src/App.jsx`.

## Data Handling & Limitations
- Search queries reject emails, phone numbers, and 12-digit IDs (`pii_rejected`).
- Only non-PII State/level preferences are stored in `localStorage` (`JURISDICTION_PREF_KEY`).
