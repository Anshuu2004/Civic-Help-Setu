# Government-form OCR review and correction workflow (#2735)

Module: `src/services/formOcrCorrectionService.js`. Tests: `src/services/formOcrCorrectionService.test.js`.

A pure, dependency-free core that sits AFTER an OCR or layout engine. It never receives an image or a document. It takes the engine's extracted text and a confidence per field and turns it into a form that a person reviews and corrects. It adds no UI and no storage, and no existing code is changed. The OCR engine, image preprocessing (OpenCV or other), the upload endpoint and the review screen are not part of this change (see "Not done").

**Now wired (#2755).** The government-form review workflow uses this core unchanged in behaviour: the review page runs a session in the browser, the server replays each submission through `createManualSession` before storing it, and corrected values go to the matching existing service. See [form-ocr-review-workflow.md](form-ocr-review-workflow.md). There is still no OCR engine, image preprocessing or document upload: OCR results arrive as structured text. #2755 added two optional `announce` catalog keys, `value` (default `Value`) and `empty` (default `empty`), so the whole sentence can be translated; the default English text is unchanged.

## Principles

- Every value can be corrected. Every OCR value shows a confidence band (`high`, `medium`, `low`, with per-script thresholds). A person confirms or corrects each field before submit. `confirmHighConfidence` bulk-confirms only high-confidence fields that have no format issue. Medium and low are never bulk-confirmed.
- Never silently reject. Format and cross-field checks create ISSUES (`date_format`, `phone_format`, `id_number_checksum`, `dates_out_of_order`, ...). They never block. The applicant may keep the value and acknowledge the issue, and the value is submitted as typed.
- Nothing retained by default. The session is transient (TTL, default 15 minutes). On submit, cancel or expiry all values are wiped. Only value-free metadata and analytics remain.
- No sensitive artefacts. Schemas cannot declare biometric, face, fingerprint, iris, voiceprint, signature, photo or image fields. Raw image data (data URLs, binary buffers, blobs, strings over 5000 characters) is rejected. The 12-digit identity number gets a format and Verhoeff checksum check only. There is no lookup, scraping or verification against any registry. The number is masked on display, in logs and in analytics, and only `reveal(key)` (for the field being edited) and the final `submit()` return it.
- Safe fallback. If the OCR result is missing or malformed, `createManualSession` gives the same form with empty fields. The applicant can still finish.

## Data flow

```
upload / OCR engine (outside this module, transient)
   -> { engine: {name, version}, fields: [{key, text, confidence, script}] }
   -> createReviewSession      whitelist by schema key, normalise (NFKC, native digits -> ASCII), bands, issues
   -> view()                   fields with band, status, masked display value, issues; cross-field issues
   -> confirm / correct / acknowledge   one field at a time (bulk only for clean high band)
   -> readiness()              what still needs a person
   -> submit()                 values to the application backend, then wipe
   -> analytics()              value-free correction stats, merged with aggregateAnalytics (small groups suppressed)
```

## Data model

Schema: `{ id, version, title, fields: [{ key, label, type, required, options?, maxLength? }], crossChecks? }`. Types: text, date, phone, pincode, email, aadhaar (identity number), number, enum. Cross checks: `order` (date A not after date B) and `age_matches_dob` (one year of slack).

Field state: `status` (`pending`, `needs_review`, `confirmed`, `corrected`), `source` (`ocr`, `manual`), `band`, `confidence`, `script`, `issues` and which are acknowledged.

Audit events: `session_started` (engine name and version, counts), `confirmed`, `bulk_confirmed_high`, `corrected` (field, band, edit-distance bucket), `acknowledged`, `revealed`, `submitted`, `cancelled`, `expired`. Hash-chained with SHA-256. No values.

## Rules (deterministic) versus OCR (probabilistic)

Validation rules are fixed code and are versioned through `SERVICE_VERSION` and the schema version. The OCR output is only a suggestion and carries the engine name and version into the audit log. A rule never changes an OCR value, and a high confidence number never skips human review of medium and low fields.

## Multilingual and handwriting notes

- Native digits (Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam, Arabic-Indic) are mapped to ASCII for numeric field types.
- Confidence bands can differ per script (`bandsByScript`) because engines are often less certain for some scripts. The thresholds in the tests are placeholders. Real thresholds must be set from an evaluation of the chosen engine per script and per document type.
- Address, name and other free-text rules are language specific and are not included. Date parsing assumes day-month-year and does not guess ambiguous formats beyond that.

## Accessibility

`announce(key, catalog)` returns a text sentence per field ("Full name. Read from your document, high confidence. Value: ..."), with a replaceable message catalog for other languages. Identity numbers are masked in it. A UI built on this must not use colour alone to show confidence, must expose the sentence to screen readers, must allow keyboard-only correction, and must work on small screens. Those UI parts are not implemented in this module; the review page of #2755 (`src/pages/FormOcrReviewWorkspace.jsx`) implements them.

## Failure and fallback

| Failure | Behaviour |
| --- | --- |
| OCR engine failed or returned malformed data | manual session, all fields empty and editable |
| Some OCR items malformed, unknown key or duplicated | dropped, counted in `session_started` (`dropped`) |
| Bad schema or bad bands | throws `FormOcrError` (`bad_schema`, `bad_config`) |
| Session expired | values wiped, further calls throw `expired` |
| Submit before review | throws `not_ready` with the list of fields and issues |

## Threat model

| Threat | Mitigation | Left to the integrator |
| --- | --- | --- |
| Document or image retained | module never accepts images. Values wiped at end of session | do not store the upload, delete it after OCR, encrypt in transit |
| Identity number leakage | masked in view, logs, analytics. Checksum only | access control, no logging of `reveal` or `submit` payloads |
| Hostile OCR text | normalised, control and bidi characters stripped, length capped, never evaluated or rendered | escape on display |
| Prototype keys | field keys are matched to the schema with a strict regex and a Map | |
| Audit tampering | SHA-256 hash chain | anchor the latest hash externally |
| Small-group re-identification in analytics | groups below `minAnalyticsCount` (5) are suppressed | |
| Wrong value submitted unnoticed | each field needs a person, issues need acknowledgement | UI that really shows the value |

## Privacy and retention

Retention default: none. Values live in memory for at most the session TTL. Audit events and analytics contain keys, bands, counts, scripts and engine versions only. If a municipality needs to keep a corrected submission, that is the application backend's record, with its own retention schedule. Nothing here goes on a blockchain. A privacy impact assessment and legal review are needed before real documents are processed.

## Evaluation

The module reports correction analytics per field, band, script and engine version. These are the inputs for evaluating an engine (how often a high band value was corrected, which scripts need lower thresholds). The tests use only synthetic fixtures with a fake engine. Precision and recall of a real OCR engine, per script and per low-quality scan, have NOT been measured here.

## Limits

- In-memory session, no persistence or multi-process safety.
- The identity-number check is a format and checksum check. Passing it does not mean the number is real or belongs to the applicant.
- Only the generic field types listed above. Form-specific rules go into the schema or need new code.

## Rollout and rollback

Roll out in shadow mode: run the engine, record only analytics, compare with manual entry. Then enable for one form and one script with thresholds set from that data. Rollback: stop calling `createReviewSession` and use `createManualSession`. No stored data needs migrating because none is stored.
