# Public hearing transcription and accessibility core (#2805)

Module: `src/services/hearingTranscriptService.js`. Tests: `src/services/hearingTranscriptService.test.js`.

This is a pure, in-process library. It turns machine-produced transcript segments of an authorized public hearing into a reviewed, redacted, searchable and captioned public record. It contains no speech recognition, no translation engine, no storage, no network access and no UI. It is added so those parts can be wired to it later.

## What exists already and how this fits

- `multilingualCivicAudioAssistantService` handles a citizen's own voice note and turns the confirmed transcript into a grievance draft. It is not a public-hearing record.
- `civicHearingCalendarService` lists hearings and consultations. It does not hold what was said.
- `localGovtMeetingMinutesService` archives written minutes and resolutions.
- `publicConsultationTimestampService` commits written submissions to a timestamp.

None of them provides segment-level transcripts, captions, translated captions, search by timestamp or a correction path for a spoken hearing. This module does, and it can reference a calendar hearing id and a minutes record through `hearingId` and `source`.

## Data model (`hearing-transcript/1`)

- Transcript: `hearingId`, `title`, `jurisdiction {state, body}`, `authorization {authority, reference, authorizedAt}`, `source {url (https), kind, retrievedAt}`, `languageCode`, `audioRef` (opaque id, never a URL or audio), `sessionDate`, `effectiveDate`, optional `publishNotBefore`, `retentionDays`, `glossary`, `protectedTerms`, `version`, `state`, `engine {name, version}`, `editors`, `segments`, `translations`, `requests`, `snapshots`, `audit`.
- Segment: `id` (deterministic), `startMs`, `endMs`, `speaker` (a role label), `rawText` (restricted), `text` (working), `confidence`, `rev`, `reviewStatus`, `flags`, `revisions`.
- Snapshot: frozen, redacted public content for one version, with a content hash.
- States: draft, in_review, approved, published, withdrawn.

## Provenance, effective dates and conflict resolution

- Every result carries the source URL, source kind (`official_record`, `human_reviewed`, `asr_draft`), retrieval time, jurisdiction, authorization reference, effective date and version history.
- A hearing cannot be created without an authorization record dated on or before the session.
- `getPublicView(t, {asOf})` returns the latest snapshot that was published and effective at `asOf`; earlier versions stay retrievable with `version`.
- `publishNotBefore` (embargo) and `effectiveDate` block early publication.
- `resolveSources(candidates, {asOf})` picks the authoritative record among several for one hearing: exclude withdrawn and not-yet-effective records, then higher source kind, then later effective date, then higher version, then id. Equal-rank records with different content hashes are reported as a conflict and flagged for human review. The result is advisory.

## Explainable output, confidence and human approval

- Each segment carries flags with a code and a plain message: low engine confidence, glossary term (name or legal term), possible near-miss of a glossary term (suggestion only), figures or dates, redaction applied, overlap with the previous segment.
- `listReviewQueue` returns the segments that still need a person and why. `summarizeConfidence` returns mean, minimum, low-confidence share, pending count and an uncertainty label with its reasons.
- Approval is blocked while any flagged segment is unverified, and the approver must differ from everyone who edited that version (four eyes, can be switched off explicitly).
- The original machine text and every revision are kept, so reviewers can compare.

## Privacy, access control and retention

- Redaction (email, PAN-like, 12-digit id, Indian mobile numbers, long digit runs, and exact protected names) runs on public output, captions, search indexes, request notes and reasons. It is rule based and can miss unusual formats; this is disclosed and the correction path covers misses.
- Public output is built only from published snapshots, never from working text. Audit events hold ids, counts and hashes, never transcript text.
- Roles: `public` (view, file requests), `clerk` (ingest, correct, translate, submit), `reviewer` (approve, publish, resolve corrections, audit export), `admin` (everything, plus withdraw, appeals, retention).
- `applyRetention` purges raw machine text, old revision text and resolved request notes after `retentionDays` (default 90, maximum 365). Public snapshots are separate and stay.
- Original audio is never copied; the public view points to it by opaque id and per-segment start time.

## Corrections and appeals

Anyone can file a correction request or an appeal (open count is capped, duplicates are rejected, notes are redacted). A reviewer resolves a correction request with a mandatory reason; an administrator resolves appeals. An accepted request can apply its suggested text, which opens a new version while the previous snapshot stays public (`correctionPending` is shown).

## Translation and captions

- A translation is machine or human. Machine output is withheld from publication until a human marks it reviewed. Entries go stale when the source segment is corrected and are then withheld and counted.
- `toWebVtt` and `toSrt` build captions from a published public view: wrapped lines (default 42 characters, 2 lines), cue time split in proportion to text, speaker prefix optional, markup and the cue separator escaped, a language header.
- `buildSearchIndex` and `searchIndex` give AND search with timestamps. Queries are data: no pattern evaluation, no prototype keys, length limited.

## Threat model

- Fake or unauthorized recording: authorization required, audit trail.
- Leak of personal data: redaction at the public boundary, protected terms, no text in audit.
- Tampering: hash-chained audit (FNV-1a, not cryptographic; anchor the head externally in production), frozen snapshots with content hash.
- Injection: control and bidi characters stripped, caption markup escaped, search query never used as a regex, speaker labels restricted.
- Abuse: request cap, duplicate rejection, segment and length limits.

## Failure modes and fallback

Invalid input is rejected whole with a coded `TranscriptError`; nothing is partly stored. If review is incomplete, nothing is published. If a translation is missing or stale, the source language is shown. Withdrawal leaves a notice and no text. The audio remains the primary record.

## Limits

20000 segments, 2000 characters per segment, 1000 per note, 500 open requests, 100 search hits. Everything is in memory; each mutation returns a new object.

## Accessibility notes for the later UI

Provide captions in every published language, a keyboard path from a search hit to the audio offset, plain-language flag explanations, and the limitations text on the page. The UI itself is not part of this change.

## Rollout and rollback

Ship the module unused, then wire it behind a feature flag: staff-only ingestion first, then a published pilot for one body. Rollback is turning the flag off; published snapshots are plain JSON and can be exported or withdrawn.

## Not covered here

Speech recognition, machine translation engines, persistent storage, the review and public UI, deployed infrastructure, legal review of the redaction rules and the retention periods. Retention and redaction defaults are examples, not legal advice.
