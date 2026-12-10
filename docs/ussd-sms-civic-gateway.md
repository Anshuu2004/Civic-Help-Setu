# USSD / SMS civic service status and complaint intake gateway (#2790)

Engine: `src/services/ussdSmsGatewayService.js`. Tests: `src/services/ussdSmsGatewayService.test.js`.

The engine is a pure, in-process library for feature-phone users. It adds no UI, no storage and no network access. The telecom aggregator, the complaint system, the status source, the clock and the random source are injected, so a deployment can wire real ones later. Nothing in the existing app is changed.

Last reviewed: 2026-12-08.

## What exists already and how this fits

- There is no earlier USSD or SMS module in `src/services` or `docs`.
- `consentAwareCivicDataSharingGatewayService`, `serviceAvailabilityContract` and the grievance services are not touched. The gateway talks to the complaint system only through the injected `complaintSink` port and to the official status only through `statusProvider`.

## Design

### Ports (what must be injected)
| Port | Contract |
| --- | --- |
| `complaintSink.submit(payload, { idempotencyKey })` | async, returns `{ ref }` where `ref` matches `^[A-Z0-9-]{6,24}$`. Throws or returns anything else on failure. |
| `statusProvider.getStatus(ref)` | async, returns `{ status, updatedAt }` with `status` in RECEIVED, ASSIGNED, IN_PROGRESS, RESOLVED, CLOSED, REJECTED and `updatedAt` an ISO date. Anything else is treated as unavailable. |
| `now()`, `randomInt(max)`, `sleep(ms)` | clock, secure random integer, retry delay. Defaults: `Date.now`, `crypto.getRandomValues` (the engine refuses to run without a secure source), no-op sleep. |

The submit payload (`ussd-sms-gateway/1`) is `{ schema, category, wardCode, note, language, channel, contactToken, userConfirmed, verified, categorySuggestedByModel }`. `contactToken` is a 12 character pseudonym. Turning it back into a contact is the downstream system's job and needs its own consent.

### Channels
- `handleUssd({ sessionId, msisdn, input })` returns `{ text, endSession, outbox? }`. Screens are at most 182 characters. Session ids must match `^[A-Za-z0-9_-]{1,64}$`. Sessions are bound to the number that opened them and expire after 2 minutes of silence.
- `handleSms({ msisdn, text, messageId? })` returns `{ replies: [{ to, body, purpose? }], rejected?, duplicate? }`. Replies are at most 160 characters. A repeated `messageId` is ignored.
- SMS commands: `AGREE`, `STOP`, `HELP`, `LANG EN|HI`, `COMPLAINT <ward> <text>`, `CATEGORY 1-6`, `YES`, `NO`/`CANCEL`, `VERIFY <code>`, `STATUS [ref]`, `APPEAL <ref> <reason>`, `CORRECT <ref> <reason>`.
- `STOP` and `HELP` always work, even before consent.

### Flow and rules
1. Consent first (`consent-v1`). Nothing is stored for a number before it agrees. Declining stores nothing.
2. A complaint is a draft (category, ward, short note). On SMS the category is suggested by a keyword scorer and shown to the user, who can change it. The suggestion is advisory only and is flagged in the payload.
3. The user must explicitly confirm (`YES` or menu option 1). A confirmation is valid for 5 minutes, so an old YES cannot be replayed by a later code.
4. The user must prove control of the number with a 6 digit single-use code (5 minute lifetime, 3 attempts, stored only as an HMAC). A verified number stays verified for 10 minutes. Spoofed sender ids do not help an attacker because the code goes to the real owner.
5. Only then the draft is sent to `complaintSink` with retries (3 attempts, delays 100 ms then 200 ms) and an idempotency key derived from subscriber, category, ward and note. The same draft sent again within 10 minutes returns the same reference and calls the sink once.
6. If the sink fails the user is told that nothing was filed and is pointed to the offline channel. The gateway never invents a reference. A failed attempt still counts against the daily submit limit (known limitation, see below).

### Status semantics
- The gateway shows only what `statusProvider` returns, with its date ("as of"). Data older than 7 days is labelled "may be out of date".
- If the provider fails, returns an unknown status or a bad date, the reply says status is unavailable and not a final answer. It never guesses.
- Only references this gateway issued to the same subscriber can be looked up. Unknown refs and refs of other people get the same answer, and the provider is not called for them (no enumeration).
- Humans cannot change the official state through this module. A review (APPEAL or CORRECT) is recorded and shown as "Appeal open" next to the official status.

### Human override, correction and appeal
- `APPEAL`/`CORRECT` create a review item (`RV-000001`...) with a 72 hour due time. One open item per reference and type.
- `listReviews(actor)` for operators, supervisors and auditors (auditors do not see the text). Items past their due time are flagged `overdue`.
- `resolveReview(actor, id, { decision, note })` for operators and supervisors. Decisions: UPHELD, REJECTED, NEEDS_INFO, and CORRECTED which needs a supervisor. A note is required and must not contain personal numbers.
- The decision is shown to the citizen at their next contact. The gateway does not store phone numbers, so it cannot push a message by itself.

### Privacy and security
- The phone number is normalised (Indian mobile numbers only), used to address the reply and dropped. State is keyed by HMAC-SHA-256 of the number with a deployment secret (at least 16 characters, fail closed otherwise).
- Free text is stripped of control and format characters, angle brackets, backticks, quotes and leading `=+-@`, and limited to 80 characters. Notes and reasons containing phone-like digit runs or emails are rejected.
- SMS replies contain a reference, a status label and a date. They never contain names, addresses, the note, or any number other than the reference and one-time code.
- Audit: append-only SHA-256 hash chain, pseudonymous subjects, only short enumerated details, exported to auditors and supervisors as copies. Codes and phone numbers never enter it.
- Rate limits (sliding window, bounded memory): global 2000/min, USSD 30/min per number, SMS 10/min per number, codes 3 per 10 min, complaints 5 per day, status lookups 20 per hour, reviews 5 per day. All are configurable and validated.
- Lockout: 5 wrong codes in 30 minutes locks code checks for 30 minutes.
- Encryption in transit and at rest is the deployer's job (aggregator TLS, store encryption). The engine keeps only hashes and pseudonyms in memory.

### Retention and deletion
| Data | Kept for |
| --- | --- |
| USSD session | 2 minutes idle |
| Draft | 24 hours |
| Code | 5 minutes |
| Receipts (ref list) | 180 days |
| Resolved reviews | 365 days |
| Audit chain | 365 days |

`purgeExpired()` applies these (a scheduler must call it). `STOP` by SMS and `eraseByMsisdn()` delete the subscriber record, sessions, receipts, drafts, rate buckets and idempotency entries, and blank the link and text on that person's reviews. Audit entries stay (pseudonymous, short-lived). Rotating the secret makes old pseudonyms unlinkable.

### Observability
`getMetrics()` returns counters (requests, rejects, rate limit hits per scope, submit ok/failed/replay, status unavailable, one per audit type) and gauges (subscribers, sessions, open reviews, audit entries, tracked rate keys). No identifiers are included.

## Failure modes
| Failure | Behaviour |
| --- | --- |
| Complaint system down or bad reply | 3 attempts, user told nothing was filed, offline help shown, draft kept so `YES` can be retried |
| Status source down or junk | "Status unavailable, not a final answer" |
| Wrong or expired code | 3 tries, then new code; 5 failures lock for 30 minutes |
| Rate limit | Message with minutes to wait; global flood returns no reply at all on SMS |
| Duplicate SMS delivery | Ignored by `messageId` |
| Bad number, session id or input | Rejected before any state is created |
| Missing secure random source | Refuses to issue codes (throws) |

## Evaluation
The category suggester is a keyword scorer (`keyword-v1`), not a trained model. Tests check it on a small labelled synthetic set (26 lines written for the tests, 100% correct, ties and no-match abstain with confidence 0). That set checks the rules only. It says nothing about accuracy on real messages and must be replaced by reviewed real data before any claim.

## Accessibility and languages
- Menus are numeric, one choice per screen, with `0` to go back and never a colour or symbol dependency.
- Messages exist in English and romanised Hindi (`hi-Latn`). The romanised Hindi is draft text and needs native-speaker review. Devanagari and other scripts need a Unicode-capable USSD/SMS route and are not included.
- Non-digital alternative: the configured `offlineHelpText` (default: ward office or municipal help desk) is shown on help and on failure. A deployer should set a real counter or helpline text.

## Limits
- Indian mobile numbers only. Short codes, aggregator callbacks and delivery receipts are not implemented.
- State is in memory. A deployment needs a store with the same retention rules and shared rate limiting across nodes.
- Failed submissions use up one unit of the daily submit limit.
- Review decisions are delivered only when the citizen next contacts the gateway.
- Keyword suggestion is English and Hinglish only.

## Integration runbook
1. Create the gateway with a secret from the secret manager, the two ports and `config` overrides (ward list, offline text, limits).
2. Route aggregator USSD callbacks to `handleUssd` and inbound SMS to `handleSms`. Send every `replies[]` entry, and `outbox` on USSD results, through the SMS sender. Messages with `purpose: 'VERIFICATION_CODE'` carry a one-time code and must not be logged.
3. Run `purgeExpired()` at least hourly. Alert on `ratelimit.*`, `submit.failed`, `status.unavailable` and `audit.LOCKOUT` counters.
4. Give operators `listReviews`/`resolveReview` through an authenticated admin surface that supplies the actor role. The engine trusts the role it is given.
5. Rollout: start with one ward and a small allow-list of numbers. Rollback: stop routing callbacks to the gateway. Citizens keep the web form and the ward office.

## Not part of this change
Real aggregator and complaint-system adapters, persistent storage, an operator UI, legal review of the consent text, and translation review. The module is not wired into the app.
