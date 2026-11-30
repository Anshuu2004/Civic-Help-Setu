# Language coverage by journey

Route: `/language-coverage`

## Measurement

Keys in `src/locales/en.json` are grouped into resident journeys; any section not assigned to a
journey is listed under "Other interface text". A key counts as translated when the language file
has non-empty text for it.

## Review metadata

`REVIEWS` in `languageCoverageService.js` holds `{ language, section, reviewer, reviewedOn, source }`.
It is empty today, so every section shows "not reviewed". A review is marked outdated only when a
source change date is supplied and is later than the review. The repository does not record those
dates yet.

## Data handling and permissions

Read-only view of files in the repository. No personal data, storage or network requests, so there
are no roles. CSV cells starting with a formula character are prefixed with a quote.
