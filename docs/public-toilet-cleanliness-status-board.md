# Public Toilet Cleanliness and Essential Facility Status Board (#1107)

## Overview

The status board extends the existing public sanitation directory with
timestamped cleanliness and essential-facility observations. It separates
authority-confirmed facility data from moderated community reports, exposes the
last verification date and confidence/source status, and never collects or
publishes a visitor's location history.

Routes:

- `/public-toilets`
- `/toilet-directory`
- `/toilets`
- `/toilet-status-board`
- `/public-toilet-status-board`

## Acceptance criteria mapping

| Requirement | Implementation |
| --- | --- |
| Map/list search | Card grid, accessible table, and a dependency-free schematic map (`ToiletMapView.jsx`) with marker selection and a facility list. |
| Facility-type filters | Category filter in `ToiletFilters.jsx` plus state, fee, verification-source and amenity filters. |
| Accessible route details | `accessibilityRoute` on each facility; route summary/entrance/path shown on cards, map and detail modal. |
| Water, handwashing, lighting, accessible stall and maintenance fields | `features.runningWater`, `handwashingStation`, `lighting`, `accessibleStall`, `maintenanceCondition`, with filters and detail status. Supervisor cleaning logs update this snapshot, and moderated citizen feedback can record observation booleans (`observedWater`, `observedHandwashing`, `observedLighting`, `observedAccessibleStall`, `observedMaintenanceOk`). |
| Last verification and confidence/source status | `getVerificationStatus()` derives authority-confirmed / community-reported / needs-re-verification / unverified plus a confidence level and last verification date. |
| Moderated correction reports with no public reporter identity | `submitCorrectionReport()` and `moderateCorrectionReport()` store no identity, contact details, IP address or location history; the validation layer rejects those fields. |
| Duplicate facility merging and closure reporting | `findPotentialDuplicates()` and `mergeDuplicateFacilities()` retain a decommissioned auditable tombstone; `reportFacilityClosure()` queues a moderated closure that becomes a temporary closure only after reviewer approval. |
| No sensitive user location history | Only facility coordinates and facility-level route notes are stored. `maskPublicFacility()` strips reporter identity and per-user location/visit history. The map uses relative facility positions and never asks for browser geolocation. |

## Data separation

- **Authority-confirmed**: `verificationSource.sourceType = "authority_confirmed"` with a field/sensor audit date. Records older than 365 days are downgraded to `needs_reverification`.
- **Community observations**: approved feedback and correction reports are shown in a separate "Community Observations (Unverified)" area. They never inherit authority status.
- **Moderation**: corrections and closures are `pending` until a reviewer/admin decision. Reviews are recorded in the append-only audit ledger with the reviewer role, not a public reporter identity.
- **Duplicates**: the merged duplicate is retained with `status = "decommissioned"` and `mergedIntoId`; amenities and capacity are unioned/maxed into the primary record.

## Privacy and security notes

- Correction/closure payloads reject `reporterName`, `reporterEmail`, `reporterPhone`, `reporterId`, `reporterUserId`, `reporterIp`, `reporterIdentity`, `userLocationHistory` and `reporterLocationHistory`.
- The API validates the same rules server-side before durable persistence.
- The directory does not call `navigator.geolocation` and stores no per-user visit trail.
- Public projections strip private staff contacts, contractor notes, audit tokens and location history.

## Tests

```bash
npx vitest run src/data/publicToiletStatusBoard.test.js
npx vitest run src/services/publicToiletStatusBoard.test.js
npx vitest run src/pages/PublicToiletStatusBoard.test.jsx
npx vitest run api/_lib/handlers/public-toilets-status-board.test.js
```

Existing #758 regressions remain covered by:

```bash
npx vitest run src/data/publicToiletContract.test.js src/services/publicToiletStorage.test.js \
  src/services/publicToiletService.test.js src/pages/PublicToiletDirectory.test.jsx \
  api/_lib/handlers/public-toilets.test.js
```
