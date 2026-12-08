# Sort Directory Results by Review Date (`#1970`)

## Behavior
- **Sort Options**: `SORT_KEYS` (`src/utils/searchParams.js`) and `FilterToolbar` (`src/components/services/FilterToolbar.jsx`) support `verified-desc` (**Recently Verified (Newest first)**) and `verified-asc` (**Oldest Verified First**) alongside `relevance`, `popularity`, `speed-asc`, `name-asc`, `name-desc`, and `difficulty-asc`.
- **Review-Date Resolution**: `getServiceVerifiedTimestamp` (`src/services/searchRankingEngine.js`) inspects `lastReviewedAt`, `reviewDate`, `lastVerified`, and `officialSources[].lastVerified`, using the latest valid date.
- **Missing-Date Placement**: Records with missing or unparseable review dates are always ordered **last** in both `verified-desc` and `verified-asc` modes, with a visible `role="status"` notice (`Records without a review date are listed last.`).
- **Deterministic Tie-Breaking**: Records sharing the same review date (or both missing dates) are ordered alphabetically by `name`, then `id`.

## Privacy & Limitations
- Sort state (`?sort=verified-desc`) contains only allowlisted sort keys; invalid sort values fall back to `'relevance'`.
- Review-date sorting reflects recorded metadata and does not verify whether an external portal changed since its last review.
