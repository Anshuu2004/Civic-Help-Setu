# Public Procurement Conflict and Tender Change Watchlist (#1413)

## Overview
Tracks original and revised government tender notices from `VERIFIED_GOVERNMENT_TENDERS` (`src/data/tenders.js`), computes factual diffs of changed clauses and closing dates, cites official corrigendum URLs, and notifies opaque-handle subscribers without unsupported allegations or automated bidder scoring.

## Architecture & Data Provenance
- **Service (`src/services/tenderChangeWatchlistService.js`)**:
  - `listTenderWatchlist` exposes versioned notice history (`factualDiffOnly: true`, `automatedBidderScoringDisabled: true`).
  - `subscribeToTenderWatchlist` uses non-PII opaque handles (`hasForbiddenPII` rejects emails, phone numbers, Aadhaar, passwords, OTPs).
  - `recordTenderCorrigendum` enforces `admin`/`maintainer` + jurisdiction authorization (`401`/`403`), validates HTTP/HTTPS `corrigendumSourceUrl` (`safeHttpUrl`), computes field diffs, dispatches deadline-change alerts, and logs to `TENDER_WATCHLIST_AUDIT_KEY`.
  - `reportTenderChangeObservation` marks observer submissions `isOfficialClaim: false`.
- **API (`api/_lib/handlers/tender-watchlist.js`)**:
  - Registered at `/api/tender-watchlist` in `api/[...path].js` (`40 req/min` rate limit).
  - Endpoints: `GET /`, `GET /alerts`, `GET /audit-log`, `POST /subscribe`, `POST /corrigendum`, `POST /observe`.
- **UI (`src/pages/TenderWatchlistWorkspace.jsx`)**:
  - Routed at `/tender-watchlist` and `/procurement-watchlist` in `src/App.jsx`.

## Deployment, Monitoring & Rollback
- Purely additive route and handler; rolling back is a single commit revert without schema migrations.
