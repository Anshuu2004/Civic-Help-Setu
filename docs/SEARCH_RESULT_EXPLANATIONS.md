# Service Directory Search Result Explanations (#1589)

## Architecture
- **Domain Service** (`src/services/searchResultExplanationService.js`):
  - Extends `CIVIC_SYNONYMS` and `CIVIC_PHONETIC_TRANSLITERATIONS` (`searchRankingEngine.js`) and `getAllServices` (`serviceCatalog.js`).
  - Produces transparent factor-by-factor explanations (`title_match`, `synonym_or_transliteration`, `department_or_description`, `jurisdiction_match`) for each search result.
- **API Handler** (`api/_lib/handlers/search-result-explanations.js` registered at `/api/search-result-explanations`):
  - `POST /search` returns ranked results with explanations (`400` on empty/PII query); `POST /policy` and `GET /audit-log` enforce authentication (`401`) and `admin`/`maintainer`/`reviewer` roles (`403`).
- **UI Workspace** (`src/pages/SearchResultExplanationsWorkspace.jsx`, routes `/search-explanations` & `/directory-explanations`):
  - Responsive, accessible UI with loading, empty, error, offline, and retry states.

## Data Handling & Limitations
- **Provenance Separation**: Citizen queries are tagged `citizen_entered`; returned service records are tagged `official_record` with `VERIFIED` / `UNVERIFIED` status.
- **Privacy-by-Design**: Rejects Aadhaar, PAN, OTPs, and passwords (`400 pii_rejected`); audit logs exclude PII.
- **Limitations**: Deterministic token/synonym matching is used so explanations are always reproducible without opaque neural scores.

## Configuration, Maintenance & Rollback
- **Configuration**: Uses `abuseGuard.js` rate limiting (60 req/min) and configurable `showFactorWeights` / `maxFactors` display policy.
- **Maintenance & Monitoring**: Monitor `400 pii_rejected` and `403` policy-update denials via `GET /audit-log`.
- **Rollback**: Remove `"search-result-explanations"` from `api/[...path].js` and `/search-explanations` routes from `src/App.jsx`, or revert the feature commit.
