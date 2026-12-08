# Geospatial jurisdiction resolver with boundary version history (#2834)

Module: `src/services/geospatialJurisdictionResolverService.js`. Tests: `src/services/geospatialJurisdictionResolverService.test.js`.

The module resolves a reported location to a ward and department using versioned polygons and an uncertainty buffer, supports user correction through human review, and keeps every boundary version so an old decision can be checked against the boundary that applied at the time. Results are advisory. Only a location that is clearly inside one polygon and farther from its edge than the buffer is `confident`; everything else asks a person to confirm.

It is a pure in-process library. It adds no UI, storage or network call and changes no existing code. The existing `administrativeJurisdictionResolverService` and `jurisdictionBoundary*` services are untouched; wiring is a follow-up.

## Architecture
- `createJurisdictionRegistry()` holds the append-only boundary history, the correction queue, the audit chain and the resolver.
- `normalizePolygon`, `pointInPolygon` and `distanceToPolygonEdgeM` are exported geometry helpers.
- `resolveWithFallback(actor, query, primary, fallback)` retries the primary registry and falls back to a last-known-good registry if it fails unexpectedly. Invalid input and permission errors are never hidden by the fallback.

## Data model
Boundary version (schema `jurisdiction-boundary/1`): `boundaryId`, `version` (assigned, 1, 2, ...), `wardId`, `wardName`, `department`, `polygon` (rings of `[lng, lat]`, outer ring first, then holes), `effectiveFrom`, `effectiveTo` (set when a newer version is published), `source` (who published it and from which document, free text), `publishedBy`, `publishedAt`, `rollbackOf`.

Resolution result: `status` (`confident|ambiguous|overlap|no_match|unavailable`), `candidates[]` (boundary id and version, ward, department, `inside`, `edgeDistanceM`, `withinBuffer`), `bufferM`, `registryRevision`, `evaluatedAt`, `needsHumanConfirmation`, `explanation`, `advisory: true`, `autoActionTaken: false`.

## How a location is resolved
1. Take the boundary versions in force at `at` (default now). A version is in force when `effectiveFrom <= at < effectiveTo`.
2. The buffer is `max(accuracyM, 15 m)`, capped at 5000 m. `accuracyM` is the reported GPS accuracy.
3. For each version, a bounding box test is followed by point-in-polygon (ray casting, holes respected, edge points inside) and the distance to the nearest edge in metres, using a local projection around the point.
4. A version is a candidate if the point is inside it or within the buffer of its edge.
5. Status: one candidate, inside, farther from the edge than the buffer -> `confident`. Inside more than one polygon -> `overlap` (a data fault). Anything else with candidates -> `ambiguous`. No candidates -> `no_match`. No boundary data in force -> `unavailable`, with `route: manual_triage`.

Each candidate carries its boundary version, so a stored decision can be re-run with the same `at` and compared.

## Version history and rollback
Publishing a version closes the previous one at the new `effectiveFrom`. Versions must move forward in time. Nothing is edited in place. A rollback publishes a NEW version that copies an older one (`rollbackOf` records which), with a written reason. Every publish and rollback is an audit event with the version, ward and vertex count.

Validation rejects: unclosed or too-short rings, non-finite or out-of-range coordinates, zero-area rings, self-crossing rings, rings wider than 180 degrees of longitude (antimeridian), more than 20 000 vertices, bad identifiers and a missing source description.

## Human oversight, correction and appeal
A citizen can submit a correction naming the ward they believe is right, with a reason. An officer who is not the submitter accepts or rejects it with a rationale. An accepted correction becomes an override for that case reference (`overrideFor(caseRef)`); callers should prefer it to the automatic result. A correction never edits a polygon. A wrong polygon is a data fault fixed by a `boundary_admin` publishing a new version. Rejected corrections can be re-submitted with more detail, and the rejection rationale is part of the record.

User-facing text: `explanation` is plain language and names the options when the result is ambiguous.

## Roles
| Role | Can |
| --- | --- |
| `service` | resolve |
| `citizen` | resolve, submit a correction |
| `officer` | resolve, review corrections (not their own) |
| `boundary_admin` | publish, roll back, snapshot, purge reviewed corrections |
| `auditor` | export the audit history |

Denied calls are written to the audit chain.

## Threat model
- **Location privacy.** Coordinates are used for the calculation and not stored. Audit events hold only a cell rounded to 0.01 degrees (about 1 km). Long digit runs in correction reasons are masked. Callers must not log request bodies themselves.
- **Boundary tampering.** Only `boundary_admin` can publish; history is append-only; the audit chain is hash-linked and `verifyChain()` detects edits. The digest is a non-cryptographic checksum. A deployment should keep the chain in append-only storage and sign snapshots.
- **Bad data.** Polygon validation rejects malformed geometry; overlapping wards are reported as `overlap` instead of silently picking one.
- **Abuse of corrections.** Corrections need review by a second person and never change boundaries; reasons are length-limited.
- **Snapshot substitution.** Imports are verified against a digest and every polygon is re-validated.

## Failure and fallback
| Situation | Behaviour |
| --- | --- |
| No boundary in force for the date | `unavailable`, manual triage. |
| Primary registry throws | Retry, then last-known-good registry, result marked `degraded`. |
| Bad snapshot | Rejected, audited, live data untouched. |
| Wrong boundary published | Roll back by publishing the old version again. |

## Retention and deletion
Boundary versions are public reference data and are kept for the audit period the operator sets. Reviewed corrections can be deleted with `purgeReviewedCorrections(actor, maxAgeDays)`; pending ones are kept. No coordinates are held, so there is nothing else to delete.

## Accessibility
The module returns text and codes. A UI should show the explanation as text, list candidate wards as a keyboard-reachable list and give the correction form the same prominence as the result. No UI is part of this change.

## Evaluation and limits
Tests compare outcomes with hand-checked synthetic rectangles, a hole, a concave shape, shared borders, redraws and a 400-ward grid. They do not measure accuracy on real boundary data. Limits: straight-line edges in lng/lat (no geodesic edges), no antimeridian polygons, no accuracy model beyond the reported `accuracyM`, and no real boundaries are shipped; a municipality must load its own with a stated source.

## Operational runbook
1. Load: a `boundary_admin` publishes each ward with a source and effective date. Export a snapshot after each change.
2. Monitor: the share of `ambiguous`, `overlap` and `unavailable` results, and the correction acceptance rate. A rise in `overlap` means a bad publish; roll back.
3. Incident: if resolution looks wrong, import the last good snapshot or roll the affected boundary back, then re-run affected cases with `at` set to the report time.
4. Rollback of the module: it is unused by existing pages; stop calling it.

## Not covered here
A boundary data store, an import pipeline from official GIS files, signed append-only audit storage, the map and correction UI with accessibility checks, wiring to the complaint flow, and real boundary data.
