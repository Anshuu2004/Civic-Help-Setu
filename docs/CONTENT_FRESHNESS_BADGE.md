# Civic Guidance Content Freshness Badge (`#1946`)

## Overview
`ContentFreshnessBadge` displays a deterministic freshness status label alongside the last-reviewed date on service detail pages without silently updating review dates on page visits.

## Status Semantics
Evaluated by `evaluateContentFreshness(service, { now, policy })` in `src/services/contentFreshnessBadgeService.js` using `DEFAULT_FRESHNESS_POLICY` (`freshMaxDays: 30`, `agingMaxDays: 90`):

- **Recently reviewed** (`FRESH`): `ageDays <= freshMaxDays`.
- **Review due soon** (`DUE_SOON`): `freshMaxDays < ageDays <= agingMaxDays`.
- **Review overdue** (`OVERDUE_REVIEW`): `ageDays > agingMaxDays`. Explicitly indicates that the scheduled review window passed, **not** that the content is confirmed inaccurate.
- **Confirmed inaccuracy** (`CONFIRMED_INACCURATE`): `service.confirmedInaccurate === true` or `service.accuracyStatus === 'confirmed_inaccurate'`. Still displays the recorded `lastReviewedDate`.
- **Review date not recorded** (`MISSING_DATE`): No valid `lastReviewedAt`, `reviewDate`, or `officialSources[].lastVerified` date is present.

## Timezone & Boundary Handling
`parseUtcDateOnly` normalizes `YYYY-MM-DD` strings and ISO timestamps to UTC midnight (`Date.UTC`) so day-count boundaries are deterministic across client timezones.

## How Maintainers Update Review Metadata
1. Verify the service against its official government source(s).
2. Update `officialSources[].lastVerified` (or `lastReviewedAt` / `reviewDate`) in `src/data/services.js` using ISO `YYYY-MM-DD` format.
3. If an inaccuracy is confirmed before a fix is published, set `confirmedInaccurate: true` (or `accuracyStatus: 'confirmed_inaccurate'`) on the service record until corrected and re-verified.
4. Never auto-bump review dates on page loads or automated builds without a maintainer verification check.
