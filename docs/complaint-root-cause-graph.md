# Complaint root-cause graph across departments (#2771)

Engine: `src/services/complaintRootCauseGraphService.js`. Tests: `src/services/complaintRootCauseGraphService.test.js`.

A pure, in-process library. It adds no page, API route, storage or network call, and nothing imports it yet. The clock, the sources and the actors are passed in, so every result is deterministic and testable. Wiring it to a database, a ward dashboard page and real department feeds is a follow-up (see "Not in this change").

## What exists already and how this fits

- `districtGrievanceEscalationGraphService.js` models how a grievance escalates through levels. It does not link recurring complaints to assets or contractors.
- `civicKnowledgeGraph*` and the evidence graph modules model service dependencies and document contradictions, not complaint recurrence.
- `publicAssetDamageService.js` and `assetMaintenancePassportService.js` handle single asset reports and maintenance records. This module reads only an asset reference on each complaint and does not change them.

## Data model

Complaint input (strict allow-list; any other field is rejected, and names that look like personal data get the code `personal_field_rejected`):

| Field | Rule |
| --- | --- |
| `id` | opaque id, `[A-Za-z0-9._-]`, up to 64 characters |
| `ward` | short code, up to 16 characters |
| `category` | one of `CATEGORIES` |
| `departmentId` | opaque id |
| `asset`, `contractor` | optional `{ id?, label? }`; at least one of the two |
| `reportedAt` | ISO date, not more than one day in the future |

No complainant name, phone, email, address, photo or coordinates are accepted or stored. Each stored record carries `source: { system, fetchedAt }`.

Entities are `asset:id:<id>`, `asset:lbl:<ward>:<normalised label>`, `contractor:id:<id>` or `contractor:lbl:<normalised label>`. A label-only match has lower trust and shows the caveat `asset_matched_by_label_only`.

## Rules (configurable, `RULE_VERSION` `rcg-rules-1`)

| Rule | Fires when | Default |
| --- | --- | --- |
| `recurrence` | complaints on one asset inside the window | 3 in 90 days |
| `cross_department` | distinct departments that received them | 2 |
| `contractor_concentration` | share of complaints naming one contractor, with at least 2 naming one | 50% |

The score is a weighted sum of four bounded components (recurrence, cross department, contractor share, persistence over distinct days). Weights must sum to 1. Each candidate lists the rules that fired with the numbers behind them, its share of the ward's complaints with a 95% Wilson interval, caveats, and a coarse confidence (`high`, `medium`, `low`). A candidate is a prompt for human review (`recommendedAction: human_review`), never a decision.

## Entity resolution

`suggestMerges` compares normalised names (abbreviation expansion, legal-suffix removal, token Jaccard plus bigram Dice) inside the same kind and, for assets, the same ward. Two different explicit ids are never suggested. A suggestion changes nothing. A reviewer verifies, rejects or later reverts it with a written reason; a verified merge is then used by analysis and is shown as a caveat. Rejected pairs are not suggested again.

## Evaluation against a baseline

`evaluateAgainstBaseline` compares the rule ranking with a count-only baseline on labelled cases: precision at k for both with Wilson intervals, and a seeded bootstrap interval for the mean per-case difference. The tests use synthetic wards where the baseline is fooled by a single-department burst. This shows the harness works and the rules behave as designed. It is not evidence about real accuracy; that needs labelled real data and review by the departments.

## Access control, audit, corrections

| Role | Can |
| --- | --- |
| `public` | public summary only (small cells hidden, no entity detail) |
| `ward_officer` | analyse and export its own wards, file corrections for them; contractor names are hidden |
| `analyst` | all wards, ingest, suggest merges, see contractors |
| `reviewer` | analyst plus verify merges and resolve corrections |
| `admin` | reviewer plus read the audit log |

Every action, including denials, is written to a hash-chained audit log (`verifyAuditChain`). The log holds ids and codes, never complaint content. A correction (`dismiss`, `confirm` or `revert_merge`) must be resolved by a different reviewer than the filer. An accepted override is shown next to the original score; the score itself is not rewritten.

## Failure handling and freshness

`refreshSources` takes injected adapters. A failing or slow adapter (timeout `sourceTimeoutMs`) never throws out of the call: the last good data stays, the source is marked `degraded`, and analysis output says so. `freshness()` classifies each source as `fresh`, `stale`, `expired` or `unknown` from its last good fetch.

## Privacy and retention

- Aggregated, minimised input only. The public summary hides any ward/category cell with fewer than `suppressBelow` complaints (default 5) and never lists assets or contractors.
- Contractor attribution is shown only to roles that need it, because a recurrence signal is not a finding of fault.
- CSV export neutralises leading `=`, `+`, `-`, `@`.
- Retention is not implemented here. A deployment should delete complaint rows after the analysis window plus the audit period and keep only the audit chain. Suggested default: 12 months of complaint rows, 36 months of audit entries.

## Accessibility

`buildDashboardModel` returns a title, a plain-language summary, a captioned table with column headers, text notices for stale or failed sources, and a live-region message. Nothing depends on colour. The rendered page is not built here.

## Limits

In-memory only. Defaults: 50,000 complaints, 5,000 entities, 500 suggestions. Merge suggestion is pairwise per kind, so it suits thousands of entities, not millions.

## Rollout and rollback

Ship behind a flag, read-only first (analysis for analysts only), then ward officers, then the public summary. Rollback is removing the flag; the module holds no persistent state of its own.

## Not in this change

- A dashboard page or API route, persistence, and real department or contractor feeds.
- Labelled real data and an evaluation on it, and any learned model. Scoring is rule based.
- A legal and records-retention review of what may be linked or shown.
- Role assignment and authentication; the module trusts the actor object it is given.
