# Compare Service Requirements Across Jurisdictions (`#1960`)

## Overview
Allows residents to compare up to `4` (`MAX_COMPARED_JURISDICTIONS`) verified public service records side by side across states or districts, covering jurisdiction, fees, processing time, official source URLs, latest source/review dates, and document requirement alignment.

## Data Handling & Privacy
- **No Eligibility Inference**: `NO_ELIGIBILITY_DISCLAIMER` clarifies that the comparison summarizes verified public records only and does not determine individual eligibility.
- **Explicit Unknown Markers**: Missing fees, processing times, jurisdictions, or source dates are labeled `Unknown / not recorded in verified sources` instead of assuming requirements match across jurisdictions.
- **Exact-Wording Document Alignment**: Uses `compareRequirements` from `src/services/requirementComparisonService.js` so differently worded documents remain separate rows rather than being merged by guesswork.
- **Zero Personal Data**: Selection state lives only in component memory; no personal data or case details are stored in URLs or `localStorage`.

## Configuration & Limitations
- Routes: `/compare-jurisdictions` and `/jurisdiction-comparison`.
- Capped at `4` simultaneous records for readable responsive tables (`overflow-x-auto` on narrow screens).
- Archived, retired, or inactive records (`archived: true`, `retired: true`, `isActive: false`) are excluded from comparison.
