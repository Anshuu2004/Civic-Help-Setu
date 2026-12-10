# Tree-health and dangerous-branch citizen reporting (#2727)

Status: core module. `src/services/treeHealthReportingService.js` is a pure, dependency-free library
with tests. Since #2747 it is used by the tree health reporting page, API and store: see
[tree-health-reporting-workflow.md](tree-health-reporting-workflow.md). Last verified: 2026-12-09.

## What is and is not included

Included: report schema and validation, masking attestation, a replaceable classification contract that
returns a probability distribution, an uncertainty display and abstain logic, a seasonal gate and
per-season validation report, tree registry matching, weather-alert rules, urgency tiers, geotag
correction with reviewer approval, an arborist review queue, assessment with a second approval for
protected or unregistered trees, a traceable decision record, a hash-chained audit log, retention helpers
and a message catalog.

Not included in this module: an image segmentation or classification model, a camera pipeline, storage,
HTTP routes, authentication, notification delivery, UI. Storage, routes, authentication, in-app notices
and the UI are in the #2747 layer.

## Data flow

```
client masks faces and plates, sends hash + attestation + exposure + optional tree code
  -> validateReport            strict schema, forbidden-content scan, location coarsened to 4 decimals
  -> inferFn (replaceable)     { modelVersion, probs over six classes }
  -> summarizeUncertainty      entropy, margin, 10-point probability band, abstain flag
  -> seasonalAssessability     canopy_stress suggestion withheld for deciduous or unknown trees in leaf-off months
  -> matchTree                 tree code (within 60 m) or nearest registry tree, ambiguity reported
  -> activeAlerts              weather alerts for the tree's ward at the capture time
  -> computeUrgency            deterministic tier; only recommendation: field_inspection
  -> case store                merge repeat reports, distinct-reporter counting
  -> arborist review (queue)   confirm, correct the class, or dismiss
  -> assess (arborist)         no_action, monitor, prune or remove, recorded as a HUMAN decision
  -> secondApproval            a different supervisor, required for removal of protected or unregistered trees
```

Model output and rules are separate. The model proposes a class with an uncertainty summary. Urgency,
tiers and SLAs come from `computeUrgency` using the class, declared exposure, active weather alerts and
distinct reporters.

## Model output cannot authorise removal

- The only recommendation the rules emit is `field_inspection`; every urgency result carries
  `removalAuthorized: false`.
- Assessment (`assess`) needs a human with the `assess` permission (arborist or supervisor), an existing
  arborist review of the case, and for removal a written reason. The model has no path to it.
- Removal of a protected or unregistered tree is recorded as `pending_second_approval` until a different
  supervisor approves (`four_eyes_required`). A declined approval returns the case to `reviewed`.
- An assessment is a record. `executedByThisModule` is always false: nothing here carries out works, and
  local permit rules are for people to check.

## Uncertainty display

`summarizeUncertainty` gives the top three classes with probabilities, the margin between the first and
second, the normalised entropy and a 10-point band (calibrated when calibration steps exist), for example
"between 80 and 90 percent likely". It abstains, suggesting no class, when entropy is above 0.8, the margin
is under 0.15, the (calibrated) confidence is under 0.5, or there is no calibration. The message then says
the assistant is not sure and an arborist will look. An unsure model still sets a provisional priority from
its raw top class so a possible hazard is not buried in the queue; the case is flagged `provisional`.

## Seasonal validation

`seasonalAssessability` uses jurisdiction-supplied `leafOffMonths` and each species' `canopy` type. A
deciduous or unknown tree in a leaf-off month gets no canopy-stress suggestion, with the reason recorded.
`seasonalValidation` evaluates classification by season label, flags seasons below a minimum accuracy,
reports canopy-stress precision per season and withholds numbers for small groups. The tests run it on
seeded synthetic data and prove the harness, not any real model.

## Geotag correction

A reporter can propose a corrected pin within 150 m of the case location (at most 3 pending). A reviewer,
arborist or supervisor accepts or rejects it. Accepting re-matches the tree registry, recomputes urgency
and keeps the previous location in history. Everything is audited.

## Weather and registry

Alerts are supplied by the caller: `{ id, type, severity, startsAt, endsAt, wards }`, active from the start
time up to but not including the end time. Severity multiplies urgency (advisory, watch, warning). No alert
feed is bundled and no weather data is invented. The tree registry (`id`, position, `species`, `ward`,
`protected`) is also caller supplied.

## Traceability

Every case holds a step trace (created, urgency with factors and alert ids, review, assessment, second
approval, geotag changes) with model and rule versions. `trace(id)` returns the steps, the matching audit
event types and whether the audit chain verifies.

## Privacy

No face, plate, biometric or personal data is accepted: closed schema, a forbidden-content scan in reports,
audit data and queue items, hash plus attestation instead of pixels, and the model receives only the hash.
Locations are coarsened to 4 decimals. Nothing goes on a blockchain; anchor `audit.head()` if needed. The
message catalog warns reporters to keep a safe distance from damaged trees and power lines.

## Threat model (summary)

| Threat | Mitigation here | Left to deployment |
| --- | --- | --- |
| Model drives tree removal | no removal path from the model, human-only assessment, second approval | permit process, training |
| Missed hazard when the model is unsure | abstain with provisional priority, review queue, escalation reminder | staffing |
| Misreading dormant trees as stressed | seasonal gate and per-season validation | real seasonal evaluation |
| Brigading or spam | distinct-reporter counting, capped repeat bump, human review | rate limits |
| Wrong location | geotag correction with approval, tree match ambiguity reported | map UI |
| Audit tampering | hash chain, trace shows chain status | external anchoring |

## Failure and fallback

Model timeout, error, malformed output or none configured: the case is created with `manual_fallback`, the
declared issue is carried as context and a review item says why. An abstaining model and a suppressed
seasonal suggestion also go to an arborist.

## Retention

Configurable schedule with legal hold, safe default (retain) for unknown classes and tombstones. Placeholder
defaults: unreviewed or dismissed reports 30 days, assessed cases and audit events 1825 days. They need
local legal review.

## Accessibility and language

English message catalog with a locale hook, English fallback and `missingKeys`. Messages are ASCII, plain
and state that results are not decisions. The multilingual, mobile and screen-reader UI is not part of this
module.

## Limits

In memory, single process, capped at 100000 cases. Thresholds, tiers, SLAs and weights are placeholders. The
module does not know which species are protected in any jurisdiction: the registry says so.

## Rollout and rollback

Feature flag, unused by default. Shadow mode first (suggestions logged, arborists review everything), then a
pilot ward, then wider use. Rollback is turning the flag off; the module holds no persistent state.

## Remaining work before production

Done in #2747: persistence, authentication, a multilingual accessible UI (English and Hindi), in-app
status notices, the demo tree register and manually entered weather alerts.

Still open: an evaluated segmentation and classification model with seasonal validation on real data,
upload and masking pipeline, a real tree registry and weather feed, notification delivery outside the
app, and arboricultural, legal and data-protection review.
