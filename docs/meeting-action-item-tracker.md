# Public meeting minutes action-item extraction and follow-up tracker (#2801)

Module: `src/services/meetingActionItemTrackerService.js`. Tests: `src/services/meetingActionItemTrackerService.test.js`.

This is a pure, in-process library. It turns the text of authorized minutes (or an authorized transcript) into proposed action items, then moves each item through official verification, publication, follow-up and correction. It adds no UI, API, storage or model. It is not wired into any page yet.

Last verified: 2026-12-08. Extractor version: `rules-2026-12-08`.

How this differs from `localGovtMeetingMinutesService.js` (the archive and quorum checker): that module describes meetings and resolutions. This one extracts and tracks the follow-up actions inside minutes. They can be joined later through the minutes citation.

## Data model (schema version 1)

State is plain JSON. Every function takes a state and returns a new one; the input is never changed. The module never reads the clock; callers pass `asOf` (YYYY-MM-DD).

- `minutes`: id, jurisdiction (state, body, ward), meeting date, status (`DRAFT` or `CONFIRMED`), version, effective date, source (title, https URL, authorization basis and reference), text hash, `superseded` flag, item ids. Raw text is not stored.
- `items`: id, minutes id, redacted evidence text, owner role, due date and how it was found (`EXPLICIT`, `RELATIVE`, `NEXT_MEETING`, `AMBIGUOUS`, `EDITED`, `DEFERRED`, `NONE`), confidence, uncertainty, band, flags, reasons, review status, follow-up status, history.
- `corrections`: id, item id, kind, redacted description, optional opaque handle (hashed), status, outcome, appeal.
- `audit`: hash-chained entries (sequence, date, role, hashed actor reference, action, target, short detail).

## Source provenance, effective dates and conflict resolution

- Ingest needs an official actor and an authorization basis (`OFFICIAL_RECORD`, `AUTHORIZED_RECORDING`, `PUBLIC_RECORD`) with a reference. Without them nothing is ingested.
- Every public item carries a citation: source title, https URL (credentials and other schemes are refused), meeting date, minutes version and status, effective date and jurisdiction.
- Two records for the same meeting (same state, body, ward and date) are ranked: `CONFIRMED` beats `DRAFT`; for equal status the higher version wins. A lower ranked record is refused (`OUTRANKED`). The same status and version with different content is refused (`CONFLICT`) for a human to resolve; identical content is `DUPLICATE`.
- When a record wins, the older record's unpublished items become `SUPERSEDED`, and its published items are flagged `needsReReview` and leave the public view until an official reviews them again.
- Effective date must not precede the meeting date. A meeting date in the future is refused.

## Extraction rules (explainable, advisory)

- A line is a candidate only if it has an action cue: strong (shall, must, directed, instructed, resolved to, decided to, "is to", action item, and Hindi cues for instruction, action, ensure) or weak (will, should, requested to, to be done).
- Owner: one of a fixed list of offices and roles (English and Hindi). Two different roles on one line gives no owner and an `AMBIGUOUS_OWNER` flag. Named individuals are never assigned as owners.
- Due date: ISO dates, `D Month YYYY`, `Month D, YYYY`, day-first `DD/MM/YYYY`, and `within N days/weeks/months` counted from the meeting date (a month is 30 days). Two different dates on one line, an impossible date, or a date before the meeting leave the due date empty and set a flag. "By the next meeting" is recorded as unresolved, not guessed.
- Confidence: base 0.5 (strong cue) or 0.3 (weak cue), plus 0.2 for a single owner, plus 0.2 for a resolved date, minus 0.15 for hedging, multiplied by transcript confidence when it is below 1. Bands: HIGH from 0.75, MEDIUM from 0.5, otherwise LOW. `uncertainty` is `1 - confidence`. `reasons` lists what fired. Confidence means how many cues agreed; it is not a probability of being right.
- Speech to text is out of scope. A transcript arrives as text with an optional `transcriptConfidence`; below 0.8 it adds a flag and lowers confidence.
- `evaluateExtraction` compares output with hand-labelled lines (precision, recall, owner and due-date accuracy). The tests include a small synthetic labelled set that deliberately contains a false positive and a wrong owner so the known limits are visible.

## Human approval and publication

1. Proposed items are never public.
2. An official approves, edits (owner, due date, text) or rejects with a note.
3. An official publishes a verified item. Publication needs `CONFIRMED` minutes, no privacy hold, and minutes that are not superseded.
4. Every step is audited.

## Public and restricted separation

- Public view: published, not on hold, not superseded items only. Fields: action text, owner role (or "Owner not stated"), due date (or "No due date stated"), follow-up status and label, verification label, citation, under-review flag, and the model limitations list. Labels are available in English and Hindi.
- Restricted view (official or auditor): confidence, reasons, flags, review history, corrections, minutes records.
- Actor ids must be opaque handles (letters, digits, `_`, `-`); an email-shaped id is refused. Stored references are hashes.

## Follow-up tracking

Official updates: `OPEN`, `IN_PROGRESS`, `BLOCKED` (needs a note), `DEFERRED` (needs a reason and a later due date; the change is kept in history), `DONE` (needs a note). `DUE_SOON` (within 7 days) and `OVERDUE` are computed from `asOf`, never stored. `buildFollowUpReport` gives counts and overdue items, worst first, to officials and auditors.

## Correction and appeal path

- Anyone can file a correction (wrong owner, date, text, privacy, other). Descriptions are redacted and capped. An optional handle must be an opaque token (not an email or number); it is stored hashed.
- A `PRIVACY` report hides the item immediately (precautionary hold). The hold lifts only when the report is rejected and no other privacy report is open.
- An official accepts or rejects with a note. Accepting sends a published item back to review.
- The original filer (by handle) can appeal a rejection once. A different official must decide the appeal.

## Threat model

- Personal data in minutes: heuristic redaction of email, Aadhaar-shaped and PAN-shaped numbers, phone numbers and titled names, applied to evidence, edits, notes and corrections. It is a heuristic and can miss unusual formats, so an official reviews every item before publication. Only counts of removed values are kept.
- Unauthorized publication: role checks on every mutating call; unreviewed, draft, held and superseded items cannot be published.
- Tampering: hash-chained audit log; `verifyAuditChain` detects edits, deletions and reordering. The hash is a fast non-cryptographic hash and protects against accidental or casual changes only. A deployment must anchor the chain with a cryptographic hash (for example SHA-256) and an external timestamp or signature.
- Abuse: input size limits (200000 characters, 500 items per minutes), https-only URLs, control characters stripped from labels, no regular expression with nested quantifiers (a large pathological input is tested).
- Misleading output: model limitations are returned with every public view; the official record remains authoritative. The module makes no allegation or legal conclusion.

## Failure modes and fallbacks

Invalid input throws `TrackerError` with a code (`INVALID_DATE`, `NOT_AUTHORIZED`, `FORBIDDEN`, `CONFLICT`, `OUTRANKED`, `BAD_STATE`, and others) and leaves state unchanged. When extraction is unsure (no owner, two owners, two dates) it leaves the field empty and flags it for the reviewer instead of guessing. If the tracker is unavailable, the official minutes remain the source of truth.

## Retention

`applyRetention` removes items that are `REJECTED`, `SUPERSEDED`, or published and `DONE` after 365 days (default), removes closed corrections after the same period, and folds audit entries older than 1095 days (default) into an anchor hash so the remaining chain still verifies. Items still waiting for review are never deleted automatically. Raw minutes text is never stored in the first place.

## Accessibility and language

The module returns plain labels and ISO dates, with English and Hindi labels, and never relies on colour or position. Hindi text in source is written as `\u` escapes (ASCII only). The accessible multilingual interface itself is not built here.

## Limits

See `MODEL_LIMITATIONS` in the module: rule based, fixed role list, 30-day months, day-first numeric dates, heuristic redaction. English and Hindi cues only; other languages are not extracted.

## Rollout and rollback

Additive library only. Rollout plan: wire behind a feature flag to an official-only review page first, publish nothing automatically, track precision on real minutes reviewed by officials, and only then add the public page. Rollback is a revert of the commit; no data migrations exist.
