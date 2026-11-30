# Disaster relief document readiness

Route: `/relief-readiness`

## What is sourced

Conditions for death, disability, farm land loss and artisan claims are taken from the SDRF/NDRF
norms as reproduced in the Puducherry Gazette (G.O. Ms. No. 19, 19 October 2023). The norms state the
period 2022-23 to 2025-26, so they are marked out of date from 1 April 2026. A newer rule has not
been verified. House damage and all other states are shown as unknown.

These are conditions stated in the norms, not a full application checklist. Offices may ask for more.

## Changing a rule

Add a new object to `RULES` with its own `version`, `effectiveFrom`, `effectiveTo`, `checkedOn` and
`source`. Do not edit or delete older versions. Two active versions with different requirements are
reported as a conflict, and a malformed entry is reported as invalid.

## Data handling

No uploads, no personal fields and no storage. Ticks live in page memory and reset when the place or
claim changes.
