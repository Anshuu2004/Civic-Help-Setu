# Cross-channel duplicate grievance detection (#2733)

Module: `src/services/semanticDuplicateGrievanceService.js`. Tests: `src/services/semanticDuplicateGrievanceService.test.js`.

This is a pure, dependency-free core library. It proposes that two complaints from different channels (web, mobile, e-mail import, call centre) may describe the same issue. It adds no UI, no storage and no network calls, and no existing code is changed. It is wired to complaint intake, persistent storage, the staff review screen and citizen tracking by the duplicate grievance workflow (#2753): see [duplicate-grievance-workflow.md](duplicate-grievance-workflow.md).

## Principles

- A suggestion is never a decision. Every result carries `requiresHumanConfirmation: true`. Only a reviewer or admin can confirm a link.
- Complaints are linked, never merged. Each complainant keeps their own record, their own updates and their own appeal right. `group()` and `recipients()` tell the caller who must be told about an update.
- Deterministic rules and the probabilistic score are separate layers with separate versions (`RULE_VERSION`, `MODEL_VERSION`). Both are in every detection result, case and audit event.
- Data minimisation: unlisted fields (name, phone, e-mail, attachments) are dropped by `validateComplaint` before anything else runs.

## Data flow

```
intake (any channel)
   -> validateComplaint        whitelist + bounds, drops everything else
   -> applyRules               hard rules: ward, asset, time window
   -> redactText + embedder    e-mail / 12-digit id / phone-like digits removed, then embedded
   -> scorePair                weighted score -> band: suggest | review | none
   -> detectDuplicates         top candidates + exclusion counts + versions + explanation
   -> case store (pending)     review queue, highest score first
   -> reviewer: confirm | reject
   -> confirmed link           complaints grouped, both complainants notified (outbox)
   -> undo (false-merge) or appeal by a party -> second reviewer resolves
```

## Data model

Complaint (after validation): `id`, `channel`, `text`, `ward`, `assetId`, `language`, `createdAt` (ms). Nothing else.

Case: `caseId` (`dup-<id>--<id>`, ids sorted so a pair has one case), `complaintId`, `matchedId`, `score`, `band`, `components`, `modelVersion`, `ruleVersion`, `status` (`pending`, `confirmed`, `rejected`, `undone`), `decidedBy`, `decisionReason`, `appeal`, `history`. A case holds no complaint text.

Audit event: `seq`, `at`, `type`, `caseId`, `actorId`, `actorRole`, `modelVersion`, `ruleVersion`, `prevHash`, `hash`. Events are hash-chained with SHA-256 (`verifyAuditLog`). Denied actions are logged too.

Notification outbox: `{ to: complaintId, code: 'linked' | 'unlinked', caseId, at }`. Codes only, no text. Rendering and translation belong to the notification module.

## Rules (deterministic)

| Rule | Effect |
| --- | --- |
| Both wards present and different | excluded, `ward_mismatch` |
| Both asset ids present and different | excluded, `asset_mismatch` |
| Created more than `timeWindowHours` apart (default 168) | excluded, `outside_time_window` |
| Ward or asset missing on either side | treated as unknown, not as a mismatch. A missing asset scores 0.5 |

Excluded pairs are counted in the result (`excluded`) but never scored, so strong text similarity cannot override a rule.

## Scoring

`score = 0.7 * semantic + 0.2 * asset + 0.1 * time`, with `semantic` the cosine similarity of the two embeddings, `asset` 1 for the same asset and 0.5 if unknown, and `time` falling linearly from 1 to 0 across the window. Weights must sum to 1.

Bands: `suggest` at or above `suggestMin` (default 0.8), `review` at or above `reviewMin` (default 0.6), otherwise `none`. Both are configurable per call. `tuneThreshold` and `evaluatePairs` help choose them from labelled data.

## The built-in embedder is lexical

`hashedEmbedding` is signed feature hashing of word unigrams and in-word character trigrams, L2 normalised, 256 dimensions. It is deterministic, has no model file and works for any script that separates words with spaces (tests cover English and Hindi in Devanagari).

It is NOT a learned semantic model. Known limits:

- It does not match across languages ("street light broken" will not match its Hindi translation). The tests assert this limit.
- It does not understand synonyms beyond shared character trigrams.
- Very short text carries little signal. `evaluatePairs` reports a separate `lowQuality` group (fewer than 4 tokens).
- Scripts without word separators (for example Thai) need a language-specific tokenizer.

The embedder is replaceable: pass `options.embedder` (a function from text to a numeric array) and `options.modelVersion`. A real multilingual sentence-embedding model, evaluated on real labelled data for each supported language, should replace it before production use. None is bundled and no model weights are included.

## Failure and fallback

| Failure | Behaviour |
| --- | --- |
| Embedder throws | per-pair fallback to word-overlap (Jaccard). Result `status` is `degraded` and candidates are flagged `degraded` |
| Every pair fails to score | `status: 'unavailable'`. The caller must send the complaint to manual triage |
| Invalid incoming complaint or pool | `status: 'invalid'` with the failing field names, nothing scored |
| Invalid pool entries | skipped and counted in `excluded.invalid` |
| Bad configuration | throws `DuplicateGrievanceError('bad_config')` |

The pool is capped at `maxPool` (5000) and candidates at `maxCandidates` (5), so a hostile or huge pool cannot make one call unbounded. Callers should pre-filter the pool by ward and time window from their own index.

## Review, undo and appeal

- `propose` (system or reviewer) adds a case. The same pair, in either order, gives one case.
- `confirm` / `reject` (reviewer or admin), each with a written reason of 5 to 500 characters. State is not changed if the reason is invalid.
- `undo` (reviewer or admin) reverses a confirmed link (false-merge undo). Both complainants get an `unlinked` notification.
- `appeal` (citizen role, and `actor.complaintId` must be one of the two complaints). `resolveAppeal` needs a reviewer different from the one who confirmed, and the outcome is `upheld` or `reversed`.

Identity checks (proving that a citizen really owns `complaintId`) are the caller's authentication layer. This module only enforces that the asserted identity is a party to the case.

`createDuplicateCaseStore({ cases })` loads saved cases (the objects the store returns) so a persistent caller can run one action on a stored case and save the result. Each saved case is checked (ids, case id, status, score, history) and copied field by field; an invalid one throws `bad_case`. Without `cases` the store starts empty as before. The #2753 workflow uses this for every decision, undo and appeal.

## Threat model

| Threat | Mitigation in this module | Left to the integrator |
| --- | --- | --- |
| Hostile text (markup, template strings, bidi controls) | text is only tokenised and hashed, never rendered or evaluated. Control and bidi characters are stripped | escape on display |
| Unwanted fields or prototype keys | whitelist copy, no object spread of user input into state | |
| Oversized input | text length, id length, pool size and candidate caps | request size limits at the API |
| Attacker files a lookalike to hijack another person's complaint | no automatic merge, hard ward/asset/time rules, a reviewer confirms, parties can appeal | rate limiting per complainant |
| Unauthorised confirm or undo | role table, denied attempts are audit-logged | real authentication |
| Audit tampering | SHA-256 hash chain, `verifyAuditLog` | anchor the latest hash somewhere the app cannot rewrite |
| Personal data leakage | redaction before embedding, no text in cases, audit or outbox | storage encryption and access control |
| Biased or wrong suggestions | advisory only, thresholds tuned per language with `evaluatePairs` | evaluation on real data per language and subgroup |

No personal data, raw documents or biometric templates go on any ledger. The audit chain here is an in-process hash chain, not a blockchain.

## Privacy and retention

- Only the whitelisted fields are processed. Names, phone numbers, e-mail addresses and attachments are never read.
- Text is redacted (e-mail, 12-digit ids, phone-like digit runs) before embedding. Redaction is pattern-based and will miss names and addresses, so embeddings and complaint text must still be treated as personal data by the store that holds them.
- Cases, audit events and notifications contain ids, scores and versions only.
- Suggested retention (to be confirmed by the municipality and legal review): embeddings and candidate lists for rejected or unconfirmed pairs, 90 days. Confirmed, undone and appealed cases and their audit events follow the retention of the underlying complaint. `maxAuditEvents` bounds in-memory growth only and is not a retention policy.

## Accessibility and multilingual notes

The module returns explanation message codes with English text from a replaceable catalog (`options.messages`). Translations for supported languages must be supplied and reviewed by native speakers. The module ships no translations; the #2753 workflow supplies Hindi, Bengali and Tamil catalogs in `src/data/duplicateGrievanceStrings.js` (not yet reviewed by native speakers). A UI built on it must give reviewers and complainants a text-first, screen-reader friendly explanation, never colour or score alone, and must work on small screens. These are UI requirements and are not implemented here.

## Evaluation

`scoreLabelledPairs`, `evaluatePairs` (overall, per language, low-quality and normal-quality precision and recall) and `tuneThreshold` (sweep and lowest threshold meeting a precision target) are included. The tests use a small SYNTHETIC labelled set written for the tests. It demonstrates the tooling only. It is not evidence of real-world accuracy. An evaluation on real, consented, labelled complaint pairs per language and per channel is required before production.

## Limits

- In-memory store, no persistence or concurrency control across processes. The #2753 workflow adds persistence (Firestore transactions) around it.
- Pairwise scoring is linear in the pool size. A production index must narrow the pool by ward and time first. The #2753 workflow does this with indexed queries on ward, asset and time window.
- The lexical embedder cannot match across languages.
- No image handling. The issue mentions OpenCV for imagery "where relevant". Duplicate detection here is text based, so no image preprocessing or face and plate redaction is included.

## Rollout and rollback

1. Run in shadow mode: call `detectDuplicates` on new complaints and log only counts and bands. Compare against reviewer decisions with `evaluatePairs`.
2. Enable the review queue for a pilot ward. Keep thresholds high (`suggestMin` 0.9).
3. Widen after precision is acceptable per language.

Rollback: stop calling the module. No complaint is ever merged or altered, so there is nothing to restore. Confirmed links can be undone one by one with `undo`, and `group()` goes back to a single complaint when no confirmed case remains.
