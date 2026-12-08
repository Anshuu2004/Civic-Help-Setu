# Civic data-source reliability scoring and contradiction resolver (#2824)

Engine: `src/services/sourceReliabilityService.js`. Tests: `src/services/sourceReliabilityService.test.js`.

The engine scores how reliable a source is (authority, freshness, completeness), detects conflicting claims across sources, and sends every contradiction to a human editor queue. It never chooses a value silently. It is a pure in-memory library with no fetching, storage or UI.

## Architecture and data flow

```
editor ingests source --> validate + sanitise url --> score (authority, freshness, completeness)
                                  |
                                  +--> detectContradictions (all sources)
                                             |
                       reconcile queue: detected / updated / reopened / dissolved
                                             |
        public read: currentValue() -> agreed | contested (value null) | resolved | resolved_note | unknown
                                             |
        editor resolveCase --(high-impact field)--> pending_confirmation --senior confirm--> resolved
```

## Scoring

`total = w.authority * authority + w.freshness * freshness + w.completeness * completeness`, default weights 0.45 / 0.35 / 0.20, all clamped to 0..1.

- Authority: by publisher type (`government`, `regulator`, `municipal`, `public_body`, `news_media`, `community`, `unknown`), plus small bonuses for https and for hosts on a deployment-supplied trusted list (empty by default).
- Freshness: `0.5 ^ (age_days / half_life)`. Half-life depends on the field class (default 365 days, fee 180, deadline 90, address 730). A missing last-updated date gives a low fixed value and more uncertainty. A date in the future is flagged as an anomaly and not rewarded.
- Completeness: share of required descriptive fields present, and share of claims with an effective date.
- Output: `total`, `band`, the three parts, `uncertainty`, `anomalies`, `factors[]` with a reason each, and the configuration version. The score is advisory.
- The weights and publisher values in `DEFAULT_CONFIG` are starting points chosen for this design, not calibrated against real data. Calibrate with editors before relying on the bands.

## Contradictions

Two claims conflict when subject and field match, the sources differ, the effective periods overlap and the normalised values differ. Text is lower-cased, accents and punctuation removed; numbers compare within a per-field tolerance. A source never conflicts with itself. Cases have deterministic ids and a fingerprint of the claimed values.

Queue behaviour:

- New conflict: case `open`. High-impact fields (`fee`, `deadline`, `eligibility` by default) are listed first.
- Changed evidence: an `open` case is updated; a `resolved` or `pending_confirmation` case becomes `reopened`.
- Conflict gone (source removed or corrected): case `dissolved`.
- Suggestion: if one value is backed by a source more reliable by at least `suggestionMargin` (0.15), it is shown as an advisory suggestion with the margin. Otherwise `noClearLeader` is true. The suggestion never changes state.
- `currentValue(subject, field)` returns `contested` with `value: null` and the candidate values while a case is unresolved, so a page can say "sources disagree, check with the office". This is the safe fallback.

Editor decisions: `choose` (the value must be one claimed value), `both_valid` or `cannot_determine`; each needs a short reason. High-impact fields wait for a different senior person to confirm or send back. Anyone with a valid actor (including a viewer relaying a citizen or publisher report) can request a second look at a resolved case, which reopens it.

## Roles

| Capability | viewer | editor | senior_editor | admin |
| --- | --- | --- | --- | --- |
| request review | yes | yes | yes | yes |
| ingest or remove sources, resolve, view queue | no | yes | yes | yes |
| confirm high-impact resolutions, export audit | no | no | yes | yes |
| change or roll back configuration | no | no | no | yes |

## Configuration, versioning and rollback

Configuration is versioned (`x.y.z`), validated (weights sum to 1, ranges, positive half-lives), immutable once registered, recorded in the audit log, and `rollbackConfig` re-activates an earlier version. Changing it re-runs reconciliation; it can change suggestions but never resolves a case.

## Threat model

| Threat | Mitigation |
| --- | --- |
| Poisoned or low-quality source outranking a good one | Authority is set by an editor-assigned publisher type, not self-declared metadata in the page; media and community sources score lower; contradictions still go to a human. |
| Silent wrong value on a public page | Contested values are published as contested, never auto-picked. |
| Collusion or a single careless editor on fees and deadlines | Second, senior, different-person confirmation. |
| Credentials or tokens in pasted links | URLs reduced to scheme, host and path. |
| Hidden characters, oversized input, injection | Hidden and bidi characters stripped, length and claim-count limits, strict field allow-lists, id patterns. |
| Fake freshness | Future-dated updates flagged, not rewarded. |
| Audit tampering | Hash chain with `verifyAudit()`. FNV-1a 64 is not cryptographic; anchor the head outside the app and use a keyed hash in deployment. |

## Fairness, privacy and purpose

Scores describe sources only. Region, language, topic and the subject of the claim are not inputs; a test checks that two sources differing only in those get the same score. Sources are public documents. Editors appear in audit exports only as salted pseudonyms, with no free text. No citizen data is handled. No automated penalty, denial or accusation is possible: the engine only informs editors.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| Invalid source | `validation_failed` with field and code pairs; nothing stored. |
| Invalid configuration | `invalid_config`; active configuration unchanged. |
| Bad configuration shipped | `rollbackConfig(previous)`. |
| Wrong resolution | `requestReview`, or senior sends back; resolved cases reopen when evidence changes. |
| Audit chain broken | `verifyAudit()` returns the first broken sequence number. |

## Operational runbook

1. Daily: read the queue (`queue()`); work high-impact cases first.
2. For each case compare the cited sources, contact the issuing office where needed, then resolve with a short reason. Do not paste personal data into reasons.
3. Seniors confirm or send back high-impact resolutions the same day.
4. Before changing weights: run the test file, register a new version, review changed suggestions, and roll back if the queue changes unexpectedly.
5. Weekly: export the audit and store the `head` hash outside the application.

## Accessibility notes for the later interface

Not built here. The queue screen should present both candidate values and their sources as text, show band and uncertainty in words, not colour only, support keyboard-only resolution, use labelled fields and announce state changes. Public pages that show "sources disagree" must use plain language.

## Limits and performance

Detection groups claims by subject and field; the tests run 2,000 sources over 500 shared subjects within 2 seconds. State is in memory and single process.

## Rollout and rollback

Ship unused (this change); add persistence and an editor-only queue; run in shadow mode beside current content; switch public pages to `currentValue` last. Roll back by reverting the pages to current content; the engine holds no authoritative data.

## Not in this change

Fetching or crawling, persistence, API routes, the editor and public interfaces, calibrated weights, a trained model, and any review by the owner of the real data. Fixtures are synthetic and use reserved `.invalid` hosts.
