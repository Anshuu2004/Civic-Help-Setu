# Synthetic account-abuse detection without facial recognition (#2765)

Module: `src/services/accountAutomationRiskService.js`. Tests: `src/services/accountAutomationRiskService.test.js`.

Status: a pure, in-process rules core with an injectable clock. It is not wired to any API, queue, notification channel or UI yet. Weights, thresholds and day limits are operator settings with stated defaults; they are placeholders to be tuned and signed off by the owning department, not real statistics. Nothing in it is a real vendor, law or model.

This is different from the existing client-side abuse control plane (`abuseControlPlaneService.js`, which reads allowances and files appeals over an API) and from passkey step-up (`passkeyStepUpAuthService.js`, which gates actions by tier). This module is the server-side scoring and review core that could feed both.

## Design in one paragraph

Behaviour events (sign-up, login attempt, login failure, OTP request, password reset, form submit, report submit) are recorded against an opaque account reference. Six explainable signals are computed over a sliding window. The score maps to a band: low (allow), elevated (step-up check), high (step-up plus a human review case). The engine never denies a service and never penalises anyone on its own. The strongest automatic effect is a short delay with a retry time.

## Data model

Inputs accepted for an event: `eventId` (idempotency key), `accountRef` (`acct_` plus 16 to 64 lowercase letters or digits), `kind`, optional `deviceBucket` and `netBucket` (`dev_` or `net_` plus an opaque bucket, never a raw address), optional `payloadDigest` (hex digest of submitted content, never the content), optional `durationMs`, optional `assisted` (true for counter-assisted completion) and optional `at`. Any other field is ignored and not stored. Names, phone numbers, emails, images and biometric material have no field and cannot be stored.

Stored: events (bounded by `maxEvents` and `maxEventsPerAccount`), review cases, time-limited overrides and suppressions, a notification outbox of intents (kind, short account hash, case id, outcome), and a hash-chained audit.

## Signals

Each result lists the signals with `code`, `weight`, `observed`, `threshold` and a plain message.

| Code | Meaning | Notes |
| --- | --- | --- |
| `burst_rate` | more events of one kind in the window than its limit | weight rises when over twice the limit |
| `repeated_failures` | failed sign-ins at or above a threshold | |
| `uniform_intervals` | very regular gaps between events | needs a minimum count and a short mean gap |
| `superhuman_speed` | forms completed faster than a human minimum | low weight; never reaches high alone |
| `device_fanout` | many accounts on one device bucket | ignored for registered shared devices and assisted events |
| `duplicate_payload` | the same content digest many times | |

Bands: below `elevatedAt` is low, from `elevatedAt` is elevated, from `highAt` is high (defaults 30 and 60; score capped at 100).

## Rule versions and keys

Rule sets are versioned. A `rules_author` proposes, a different `approver` activates; the previous version is kept. Every result and every case records the rule version used. There are no signing keys or ML weights in this module. If a model is added later it must be registered and versioned the same way and evaluated with `evaluateRules`-style measured precision, recall and false-positive rate on labelled data before activation.

## Roles

| Role | Can |
| --- | --- |
| reviewer | list the queue, claim, resolve |
| rules_author | propose rules |
| approver | activate rules, set overrides (1 to 30 days, reason required), decide appeals |
| operator | enter or leave degraded mode, run the retention sweep |
| privacy_officer | erase an account |
| auditor | export the audit |

Separation of duties: the rules author cannot activate their own proposal; the appeal decider cannot be the case reviewer.

## Data flow

1. A service calls `recordEvent` after each action. The call validates, drops duplicates by `eventId`, stores the event and returns the assessment.
2. If the band is elevated or high the caller shows the step-up check with the non-digital alternatives. A delay value tells the caller when to retry.
3. If the band is high, one review case is opened per account while it is open, and a notification intent is queued.
4. A reviewer claims and resolves the case: `confirmed_automation`, `false_positive` or `inconclusive`, with a note. A false positive suppresses the signals for 14 days by default.
5. The account holder can see a status (`getAccountStatus`) with reasons and alternatives, and file one appeal on a resolved case that was not a false positive. An approver who was not the reviewer decides it; an overturned appeal also suppresses for 14 days.

## Threat model

| Threat | Control |
| --- | --- |
| Bots rotating accounts to avoid a per-account limit | device fan-out and duplicate payload digests across accounts; the digest never carries content |
| Attacker tries to learn exact thresholds | user-facing text and `getAccountStatus` omit weights and thresholds (reviewers and the audit see them) |
| Honest users flagged (assistive tech, counters, kiosks) | assisted events and registered shared devices are excluded from the speed and fan-out signals; speed alone is low weight; step-up with alternatives; correction and appeal; measured false-positive rate |
| Insider abuses overrides | overrides are approver-only, bounded, reasoned, time-limited and audited; audit is hash-chained |
| Tampering with the audit | `verifyAuditChain` finds the first broken record |
| Poisoned inputs (oversized, forged keys, `__proto__`) | strict validation; unknown fields dropped; prototype keys refused |
| Personal data leaking via appeals or notes | appeal statements containing phone-like numbers or emails are refused; audit and notifications hold only a 12-character hash of the account |
| Memory exhaustion | global and per-account caps; `capacity` error |
| Account takeover signals ignored | login-failure and burst signals feed step-up; stronger identity checks stay with the step-up auth service |

Out of scope here: network-level DDoS protection, CAPTCHA vendors, and any face or other biometric check (explicitly excluded by the issue).

## Failure and fallback

- Degraded mode (operator switch): the engine returns `manual_fallback`, band low, no case, no block. Users continue, or finish at a counter. Events are still recorded.
- Retries are safe: the same `eventId` returns the current assessment with `duplicate: true`.
- Manual fallback runbook: if the engine or its queue is unavailable, staff accept the request at a counter, record the event later with `assisted: true`, and review any backlog of cases in order of `openedAt`.

## Operational runbook

1. Daily: review the open queue oldest first; resolve with a note. Appeals are due within 15 days (`appealResponseDays`).
2. Weekly: run `evaluateRules` on a fresh labelled sample set before proposing a rule change; check the false-positive rate and the assisted false-positive count.
3. Rule change: propose, have a second person review the evaluation and activate. To roll back, propose the previous values as a new version and activate it.
4. Incident: switch to degraded mode, tell the helpline, and export the audit for the review.
5. Monthly: run the retention sweep (events 30 days, resolved cases 180 days by default). Erase on request.

## Privacy

Purpose limitation: the data is used only to decide whether to ask for an extra check or open a human review. Minimisation: counts, timing, opaque buckets and digests only. Retention: events 30 days, resolved cases 180 days, overrides and suppressions until they expire. Erasure: `eraseAccount` removes events, cases, overrides and suppressions for the reference and logs the action with a short hash. No data is placed on any chain.

## Accessibility notes for the later UI

Explanations are short plain sentences with stable codes for translation (`MESSAGES`). The step-up screen must offer at least one option that works with a screen reader and without a camera, a counter route and the helpline. No time-limited step-up should be shorter than the delay needed for assistive input. Mobile-first layout, large touch targets and low-bandwidth operation are for the UI work and are not covered here.

## Limits

- State is in memory only; behaviour across processes and restarts is not covered.
- The signals are simple counts; they will miss slow, distributed or human-assisted abuse.
- Rule defaults are not tuned on real traffic. Evaluation here uses synthetic samples in tests only.

## Rollout and rollback

Roll out in shadow mode first (record and score, show nothing), compare against reviewer outcomes, then enable step-up only, then review cases. Roll back by activating the previous rule version, or by switching to degraded mode, which restores unconditional access with the manual fallback.
