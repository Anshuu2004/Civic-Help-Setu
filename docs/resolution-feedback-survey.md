# Service feedback survey after resolution (#2857)

## What it is

An optional short survey that the person who filed a case can answer once, after staff mark the case resolved. Administrators and reviewers see only combined results.

- Page: `src/pages/ResolutionFeedbackWorkspace.jsx`, routes `/resolution-feedback` and `/admin/resolution-feedback`.
- Logic and storage: `src/services/resolutionFeedbackService.js`.
- Tests: `src/services/resolutionFeedbackService.test.js`, `src/pages/ResolutionFeedbackWorkspace.test.jsx`.

## Status words

| Where | Value | Meaning |
| --- | --- | --- |
| Case (official, set by staff) | `open`, `resolved` | Only a case officer or admin can resolve a case. The survey never changes it. |
| Survey (citizen reported) | `offered`, `draft`, `submitted`, `declined`, `expired` | `draft` is saved but not sent. `submitted` is final. |

An `offered` or `draft` survey reads as `expired` once the window (default 14 days after the resolution time) has passed.

## Rules

- The survey opens only for a resolved case, and only the person who filed it can answer, save a draft or skip it.
- One submission per case. A second attempt returns 409 `already_submitted` and keeps the first answers.
- Answers: overall rating 1 to 5 (required), issue fixed yes / partly / no (required), ease 1 to 5 (optional), comment (optional, default limit 500 characters).
- Comments with emails, phone numbers, 12-digit ID numbers, PAN-like codes or `otp` / `password` pairs are rejected.
- Results are shown only to `reviewer` and `admin`. A group with fewer than `minGroupSize` responses (default 3) shows counts only, with no average, no distribution and no comments. Comments carry no owner reference.
- Settings (`enabled`, `surveyWindowDays` 1-90, `maxCommentLength` 50-2000, `minGroupSize` 1-50) can be changed only by `admin`; each change is validated and written to the audit log with the old and new values.
- The audit log records case resolution, draft saves, submissions, skips and settings changes with time, role and an opaque id. It never stores comment text.

## States in the interface

Error with a Retry button (data is read synchronously from local storage, so there is no separate loading screen), empty (no cases, no resolved cases, no comments), success and inline field errors are all shown. Errors use `role="alert"`, success uses a polite status region, every field has a label, radios are grouped in fieldsets, and controls are at least 44 px high. The layout is a single column on phones.

## Setup and use

No new dependency or environment variable. Open `/resolution-feedback`, choose who to act as in the "Acting as" list, and try the flow:

1. As a case officer, mark `SYN-1004` resolved.
2. As Citizen D, open `SYN-1004`, save a draft, then submit.
3. As a reviewer or admin, read the combined results and the audit log. Results stay hidden until three responses exist.

The cases are synthetic (`SYN-` ids, `demo-` owners). Data is stored in this browser under `civicbridge_resolution_feedback_v1`; "Reset demo data" (admin) clears it.

Run the tests with:

```
npx vitest run src/services/resolutionFeedbackService.test.js src/pages/ResolutionFeedbackWorkspace.test.jsx
```

## Limits

- Storage is local to the browser. There is no server-side store or API for this workflow yet.
- The "Acting as" selector stands in for sign-in. Role checks in the service are real, but the actor is supplied by the caller, so a production deployment must derive the actor from the authenticated session on a server.
- The workspace is not linked from a live case-tracking screen; it works on its own synthetic cases.
