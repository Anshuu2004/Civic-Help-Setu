# Public-asset damage reports for benches, bus stops and shelters (#2729)

Module: `src/services/publicAssetDamageService.js`. Tests: `src/services/publicAssetDamageService.test.js`.

A pure, dependency-free core for the workflow around a citizen photo report: validate and minimise the report, take an optional model suggestion, match to an asset registry, detect and merge duplicates, route by ownership and urgency, and keep a lifecycle history with staff validation. It has no storage, network access or UI of its own. Since #2749 the app uses it through `src/services/publicAssetDamageWorkflow.js`; see `docs/public-asset-damage-workflow.md` for the form, API, storage and staff dashboard.

## Scope and honesty
- No image model is included. A replaceable `infer` function can supply `{ assetClass, classConfidence, defects[{ code, confidence }], modelVersion }`. Its output is advisory.
- Image handling is limited to a deterministic quality check on metadata. Face and number-plate redaction must happen upstream; this module only refuses to let staff view media not marked `redacted`.
- Thresholds, owner routes and retention values are placeholders for tests. All fixtures are synthetic.

## Data flow
```
form/API (#2749)       -> validateReport -> interpretSuggestion (optional infer)
   -> matchToRegistry -> findDuplicates -> routeReport (rules)
   -> transitionReport(triage)  -> staff queue (createReviewQueue) -> validated -> assigned -> in_repair -> resolved -> closed
```

## Data model
Report: opaque `reportId`, salted `reporterHash` (no contact details), location rounded to about 1 m, `locationAccuracyM`, `capturedAt`, citizen-chosen class and defects, free-text length only, media hash plus redaction status and quality result, `suggestion`, `assetId`, `urgency`, `route`, `mergedFrom`, `evidenceHashes`, `history`.
Taxonomy: classes `bench`, `bus_stop`, `shelter`, `public_fixture` (added in #2749 for fixed street furniture such as drinking-water posts, railings and bollards); defects `broken_slat`, `missing_part`, `structural_damage`, `broken_glass`, `sharp_edge`, `loose_anchor`, `corrosion`, `graffiti`, `other`.

## Rules enforced in code
1. A suggestion never sets status, owner or urgency. Staff validate every report before assignment.
2. Defects below the confidence threshold are dropped; a low-confidence class keeps the citizen's class; a disagreement with the citizen is flagged.
3. If inference fails, the citizen's input is used and the report carries a flag.
4. Registry matching scores distance and class, widens the radius with GPS accuracy (capped), skips bad registry rows (counted), ignores decommissioned assets, and returns `ambiguous` rather than guessing when the top two are close, or `unregistered` when nothing is in range. Nothing is created automatically.
5. Duplicates need the same asset (or both unregistered and within a short radius), a time window and overlapping defects. Merge keeps both records, unions defects and evidence hashes, and needs a human reviewer.
6. Routing and urgency are fixed rules: hazard defects raise urgency, more so at shelters and bus stops, and near sensitive sites; graffiti only is low. Unknown owners go to a human triage queue.
7. Lifecycle transitions are a fixed table. Staff steps need a human reviewer or supervisor. `assigned` needs prior human validation. `resolved` needs an after-repair evidence hash. A citizen may only reopen a resolved report, never close it. Reject and reopen need a reason.
8. `toPublicView` omits reporter, media, free text and exact location.
9. Closing a report starts the media retention clock (`planMediaHandling`); only the hash is kept long term.

## Review, appeal and audit
`createReviewQueue` (human actors only, roles, written reason, correct/approve/reject, appeal resolved by a different person) and `createAuditLog` (hash chain, personal-looking keys dropped, free text never stored) are included. The default hash is non-cryptographic; pass `sign` for a real signature. Nothing here is meant for a blockchain; only non-identifying hashes may ever be published.

## Evaluation harness
`evaluatePredictions` gives precision, recall and F1 per class, overall, per subgroup and for the low-quality slice, counts abstentions as lost coverage, and withholds numbers for slices below minimum support. Tests use synthetic samples only; no real evaluation dataset or model exists here.

## Threat model
| Threat | Mitigation |
| --- | --- |
| Spam or fake reports | Validation, duplicate merge, staff validation before any assignment |
| Bystander faces or plates in photos | Staff cannot view media unless marked redacted; only a derivative is retained |
| Reporter identification | Salted hash only; no contact data or free text stored; public view hides it |
| Model error or bias | Advisory only, confidence thresholds, human validation, per-slice evaluation |
| Fraudulent closure | Citizens cannot close; resolution needs staff evidence hash |
| Tampered history | Hash-chained audit log |

## Failure and fallback
Inference down: citizen input used and flagged. No registry match: `unregistered` and human triage. Unknown owner: triage queue. Missing translation: English with a fallback flag.

## Privacy and retention
Minimised fields only. Suggested retention (needs local legal review): original media not kept after redaction, derivative deleted 30 days after close, audit events without content kept per local record rules.

## Accessibility and languages
`describeStatus` gives short plain-language status lines with a `status` role. This module ships English only; `registerStatusLocale` accepts complete catalogs only. #2749 registers a Hindi catalog and adds the mobile page.

## Limits
Matching uses straight-line distance and class only. Urgency rules are generic placeholders and need the owning bodies' input.

## Rollout and rollback
Additive. Roll out in shadow beside the manual intake, compare matches and routes, then enable behind a flag. Rollback is turning the flag off; no migration exists.

## Not covered here
Image upload and redaction, a trained and evaluated detection model with real data, notification delivery outside the app (email, SMS), translations beyond English and Hindi, a real asset registry, and legal review. The form, API, storage, staff dashboard and in-app notifications from #2749 are described in `docs/public-asset-damage-workflow.md`.
