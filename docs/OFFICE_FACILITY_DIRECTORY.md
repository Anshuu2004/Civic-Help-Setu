# Office accessibility and facility directory

Route: `/office-directory`

## What it does

Search offices by name, city or PIN code, narrow by state and tick the facilities you need.
Each card lists every facility as available, not available or not known.

## Data and sources

- Records come from `CIVIC_OFFICES` in `src/data/locationOffices.js`, including the reviewer,
  review date and source link in `auditMetadata`.
- Only an explicit `true` satisfies a filter. `null` or a missing value is shown as not known.
- Records older than 180 days, or undated, carry a prompt to confirm by phone. The age rule is
  shared with the accessibility needs planner.

## Privacy and operation

Filters can reveal a disability, so they are held in page state only. Nothing is stored or sent.
No configuration or network access is needed.
