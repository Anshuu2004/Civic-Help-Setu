# Handwritten application digitisation for offline civic counters (#2736)

Module: `src/services/handwrittenCounterIntakeService.js`. Tests: `src/services/handwrittenCounterIntakeService.test.js`.

A pure, dependency-free core for the parts around a handwriting recogniser at a civic counter. The recogniser itself is NOT included and none is bundled: it is a replaceable component that must be chosen and evaluated per script. This module adds no UI and no storage, and no existing code is changed.

**Used by the counter intake workflow (#2756).** The staff page `/handwritten-intake`, the encrypted IndexedDB queue and the sync API `/api/handwritten-intake` are built on this module. See [Handwritten intake workflow](handwritten-intake-workflow.md). For that, `createOfflineQueue` gained optional additions that leave the behaviour above unchanged for existing callers: the item id is passed to `seal` and `unseal` (so the ciphertext can be bound to its item), `unseal` may return a promise, `enqueueAsync` accepts a `seal` that returns a promise, `snapshot()` and `options.restore` persist and reload the sealed items (`restored()` counts entries that could not be loaded), `remove(id)` deletes a synced or `needs_attention` item, `sync(send, { ignoreBackoff: true })` sends items still in backoff, and a sender result with `permanent: true` moves the item straight to `needs_attention`.

## What is in it

1. Image preprocessing on plain grayscale arrays (`{ width, height, data }`, 0 is ink): 3x3 median denoise, Otsu threshold, skew estimation by projection profile (+-15 degrees, 0.5 degree steps), deskew, and `preprocessPage` which runs them and returns what was done. It is a small pure-JS stand-in so the behaviour is deterministic and testable. A deployment may use OpenCV for speed and quality, provided it keeps the same contract and records its version. Images are size-limited (4096 per side, 4 million pixels).
2. Script detection (Latin plus ten Indic and Arabic-script ranges) and conservative post-processing. Native digits are converted. Look-alike letters (O, l, S, B and similar) are replaced only in digit-like field types (digits, date, phone), and each change is flagged. Free text is never rewritten.
3. A counter record. Staff verify every field one by one (`verify`), may edit (`edit`, which clears verification), and `complete` only works when every field is verified. There is no verify-all call on purpose.
4. Uncertainty descriptions per field (`low_confidence`, `medium_confidence`, `mixed_script`, `unexpected_script`, `empty`, post-processing flags) and `reviewList()` ordered with the most uncertain fields first. A UI should show the reasons as text, not colour alone.
5. An offline queue with sealed payloads, idempotency keys, ordered sync, exponential backoff, escalation to `needs_attention`, and wipe of the payload after a successful sync.
6. `benchmarkByScript` (character error rate and exact-match rate per script) and value-free correction analytics (`analytics`, `aggregateAnalytics`).

## Non-eligibility disclaimer

Every completed record and every queued payload carries `DISCLAIMER`: the digitised form is a data-entry copy checked by counter staff and does not decide, promise or imply eligibility. The queue refuses records that do not carry it. Nothing in this module computes or implies eligibility.

## Data flow

```
paper form -> scan or photo (outside this module)
   -> preprocessPage            denoise, deskew (steps recorded)
   -> handwriting recogniser    outside this module: { engine, fields: [{ key, text, confidence }] }
   -> createCounterRecord       script detection, post-processing, bands, flags
   -> staff: edit / verify      every field, individually
   -> complete                  values + verifiers + disclaimer, record wiped from memory
   -> offline queue (sealed)    sync when a connection exists, payload wiped after success
```

## Offline behaviour

- `createOfflineQueue` requires `seal` and `unseal` functions and refuses to start without them, so plaintext cannot be stored by accident. This module does not implement encryption. A deployment must supply real authenticated encryption and key management (for example a key held by the device's secure storage). The tests use a toy reversible function and prove nothing about cryptographic strength.
- Items are retried with backoff (30 s doubling to a 6 h cap, 8 attempts by default), then become `needs_attention`. Stale items (default 14 days) also become `needs_attention`. Nothing unsynced is deleted automatically. A person calls `retry`.
- The queue is bounded (500 items). When it is full `enqueue` throws, so staff know to sync before taking more.
- The queue object is in memory. Persisting it to device storage is the integrator's job and must use the sealed form only. The #2756 workflow does this with `snapshot()` and `restore` in `src/services/handwrittenIntakeSecureQueue.js` (AES-256-GCM, non-extractable key in IndexedDB).

## Failure and fallback

| Failure | Behaviour |
| --- | --- |
| Recogniser failed or malformed output | record opens with empty fields for typing |
| Skew not confident | the image is not rotated |
| Bad image (size, shape, type) | `bad_image`, nothing processed |
| Network down | items stay queued and are retried later |
| Sender throws | counted as a failed attempt |
| Staff role missing | action refused and a `denied` event logged |

## Threat model

| Threat | Mitigation | Left to the integrator |
| --- | --- | --- |
| Unverified machine output submitted | `complete` needs every field verified by named staff | staff training, supervisor sampling |
| Data at rest on a shared counter device | sealed payloads, payload wiped after sync, record wiped on completion | real encryption, device lock, key handling |
| Duplicate submissions after reconnect | idempotency keys | server must honour the key |
| Hostile recogniser text | control and bidi characters stripped, length capped, never evaluated | escape on display |
| Audit tampering | SHA-256 hash chain | anchor the head hash off the device |
| Re-identification through analytics | no values, small groups suppressed | |
| Biometric or photo capture | schemas cannot declare biometric, photo or image fields | |

## Privacy and retention

Collect only the schema's fields. Raw images are not accepted by the record, queue or audit log. Audit events and analytics hold ids, keys, bands, scripts and versions only. Suggested retention, to be set by the municipality: delete scans from the device as soon as the record is completed or abandoned, keep queue metadata of synced items for the configured maximum age, and set the server-side retention for the submission itself according to the service's record schedule. A privacy assessment and legal review are needed before real forms are processed.

## Benchmarking

`benchmarkByScript` reports per-script CER and exact-match rate and deliberately has no pooled headline number. `worst` names the weakest script, and a script with fewer than 30 samples is marked `lowSample` and cannot meet a target. A real benchmark needs a labelled, consented set of real handwriting per script, per field type and per scan quality. None exists in this change. The tests use only hand-written synthetic samples to exercise the maths. They say nothing about real accuracy.

## Accessibility and multilingual notes

Reasons and flags are codes, so a UI can render them in the counter's language. This module ships no translations. A counter UI must support large touch targets, keyboard use, screen readers, high contrast and low-bandwidth operation, and must show uncertainty as text. None of that UI is built here; the #2756 staff page renders the reasons in English, Hindi, Bengali and Tamil.

## Limits

- No handwriting recogniser. No recognition accuracy is claimed.
- The preprocessing is simple. It handles global skew and speckle noise, not warped pages, shadows, curved lines or heavy background texture.
- Script detection counts characters by Unicode range. Short or numeric text may have no script.
- Language-specific post-processing is limited to digits and look-alike letters. Spelling correction, transliteration and name matching are not included.
- In-memory queue and record. No persistence or crash recovery here (the #2756 workflow adds an encrypted IndexedDB store and server-side idempotency around it).

## Rollout and rollback

Pilot at one counter with staff double-keying a sample to measure per-script CER before relying on suggestions. Keep manual entry available at all times (the record already falls back to it). Rollback is to stop calling the module: queued items remain sealed and can be sent by the integrator's own tool, and no data format outside the queue changes.
