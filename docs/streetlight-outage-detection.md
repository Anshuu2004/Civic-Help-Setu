# Streetlight outage detection with night-image enhancement (#2724)

Status: core module. `src/services/streetlightOutageService.js` is a pure, dependency-free library
with tests. Since #2744 its rules are used by a persistent reporting workflow with an API route and a page
(`/streetlight-outage-reports`); see [streetlight-outage-reporting-workflow.md](streetlight-outage-reporting-workflow.md).
That workflow takes reports without photos, so the night-frame preprocessing, inference contract and
calibration described below are still not called by any route. Last verified: 2026-12-09.

## What is and is not included

Included: report schema and validation, masking attestation, deterministic night-frame preprocessing
(exposure normalisation, glare blob detection, flat and noisy frame flags), a replaceable inference
contract with fallback, isotonic calibration, intentionally-dark zones, pole inventory matching,
geospatial grouping, outage-age rules with critical locations, an operator confirmation queue with manual
override and appeal, a hash-chained audit log, analytics with small-cell suppression, retention helpers,
a message catalog and an evaluation harness.

Not included in this module: a camera or upload pipeline, OpenCV itself, any trained model or weights, real
face and plate masking, persistence, HTTP routes, notification delivery, UI. The reporting workflow (#2744)
adds Firestore persistence, the HTTP routes, in-app status notifications and the UI around this module;
SMS, e-mail or push delivery is still not built.

## Data flow

```
client masks faces and plates, sends hash + attestation + pole code (optional)
  -> validateReport            strict schema, forbidden-content scan, location coarsened to 4 decimals
  -> analyzeNightFrame         numeric flags only: underexposed, overexposed, glare, flat, noisy
  -> inferFn (replaceable)     { modelVersion, label, score } with label in
                               failed | working | intentionally_dark | glare_artifact | camera_artifact
  -> runInferenceSafely        timeout / error / malformed output -> manual fallback
  -> buildTriage               calibrate, thresholds, frame-flag conflicts, ADVISORY result
  -> matchDarkZone             deterministic jurisdiction zones override a "failed" suggestion
  -> matchPole                 scanned code (if near that pole) or nearest pole, ambiguity reported
  -> outage store              merge repeat reports per pole, distinct-reporter counting
  -> review queue              an operator confirms, corrects or dismisses
  -> computeOutageTier         age counted only from operator confirmation
  -> audit log, analytics
```

The model only proposes a label. Zones, age tiers, critical-location thresholds and escalation are
deterministic and live in separate functions. Every result carries `modelVersion`, `ruleVersion` and
`modelContractVersion`.

## Night preprocessing (OpenCV-equivalent, deterministic)

`normalizeExposure` does a percentile stretch then a gamma that moves the median towards mid-grey (gamma
clamped to 0.3 to 3). `largestBrightBlobFraction` is a 4-connected flood fill for lamp bloom and glare.
`analyzeNightFrame` returns flags and numbers. A `failed` suggestion that conflicts with `glare`,
`overexposed`, `flat` or `noisy` is lowered to the medium band and tagged so the operator checks it. A real
pipeline can run OpenCV and pass the same flag format.

## Rules

- Intentionally dark zones: `{ id, reason, center, radiusM, activeBand }` supplied by the jurisdiction. A
  match turns the effective label into `intentionally_dark` and routes to an operator, never to a work order.
- Outage age: from operator confirmation. Defaults: priority at 24 h, urgent at 72 h; critical classes
  (junction, crossing, school, hospital_access, underpass) use half. Three or more distinct reporters bump the
  tier by one, capped at urgent. Values are placeholders.
- Escalation: urgent notifies a supervisor, priority notifies the ward engineer, an unconfirmed report older
  than 24 h notifies the review lead. This routes work. It does not issue penalties or enforcement.
- Grouping: poles within 60 m are linked; three or more failed poles on one feeder are flagged as a possible
  feeder fault for an operator to inspect.

## Human review, override and appeal

Roles: reviewer, operator, supervisor, reporter (appeal only), auditor (list only). Claim, decide, correct,
appeal and a four-eyes rule on appeal come from the review queue. Operators can override the pole match
(`overridePole`), which is audited with the before and after pole ids. Outages change status only through
`applyReview` with a decided item. `explainTriage` states what was suggested, with which versions, and why
a human is needed.

## Privacy

No faces, plates or biometrics are accepted or stored. A report holds a SHA-256 of the masked image and an
attestation; pixels never enter the module and the model receives only the hash and numeric flags.
Forbidden keys and values (biometrics, embeddings, contact details, data URIs, oversized strings) are
rejected in reports, audit data and review items. Locations are coarsened to 4 decimals. The schema has no
field about residents, crime or perceived safety, and nothing infers them. Analytics are per ward and per
asset, with counts under 3 shown as "<3". Nothing goes on a blockchain; if an anchor is wanted, anchor
`audit.head()` or a signed record.

## Threat model (summary)

| Threat | Mitigation here | Left to deployment |
| --- | --- | --- |
| Identifying data smuggled in | strict schema, scan, no pixels | upload scanning and size limits |
| Brigading or fake outages | one count per reporter bucket or image hash, capped bump, operator confirmation | rate limits, account controls |
| Glare or camera artefacts read as outages | frame flags, label set, review | model evaluation on real night data |
| Operator or role misuse | role map, audited denials, four-eyes appeals | authentication |
| Audit tampering | hash chain | external anchoring of the head |
| Re-identification from analytics | small-cell suppression | publication review |

## Failure and fallback

Model timeout, exception, malformed output or none configured: the report is accepted, the mode is
`manual_fallback`, a declared "off" state is carried as context and a review item is created. Missing
calibration, low confidence or poor frames all route to an operator. Daytime captures are tagged
`capture_outside_night_band` rather than dropped.

## Retention

Configurable schedule with legal hold, safe default for unknown classes (retain) and tombstones holding
only id, class and content hash. Defaults (30 days for unconfirmed or dismissed reports, 1095 days for
confirmed outages and audit events) are placeholders that need local legal review.

## Accessibility and language

English message catalog with a locale hook, English fallback and `missingKeys` to expose gaps. Messages are
ASCII and screen-reader friendly, make no accuracy claim, and tell reporters how to appeal. The mobile
journey and translations are UI work not covered here.

## Limits

This module's own store and review queue are in memory, single process, capped at 100000 outages. The
reporting workflow (#2744) does not use them: it keeps records in Firestore and reuses the pure functions.
Fixed UTC offset per jurisdiction. Evaluation tests use seeded synthetic data and prove the harness, not any
real model.

## Rollout and rollback

Feature flag, unused by default. Shadow mode first (suggestions logged, operator confirms everything), then
one pilot ward, then wider use. Rollback is turning the flag off; the module has no persistent state.

## Remaining work before production

Upload and masking pipeline, OpenCV plus an evaluated night-scene model and dataset, real pole inventory
integration, notification delivery outside the app, translations of the new page, and legal and
data-protection review. Persistence, authentication, a mobile-friendly accessible UI and in-app status
tracking were added by #2744.
