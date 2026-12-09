# Community-budget proposal voting with privacy-preserving tally (#2760)

Engine: `src/services/participatoryBudgetSecretBallotService.js`. Tests: `src/services/participatoryBudgetSecretBallotService.test.js`.

The engine is a pure, in-process library. It adds no page, API route, storage or network call. Callers inject the clock and the random source. Wiring it to a UI, a database and separate trustee services is a follow-up (see "Not in this change").

## What exists already and how this fits

- `src/services/commitRevealBallotService.js` runs non-binding commit-and-reveal polls where the voter later reveals the choice. This module does not use it. Here the choice is never revealed by the voter; only sums are opened.
- `src/services/wardBudgetService.js` and the ward budget pages cover proposal intake, deliberation and advisory voting UI. This module does not import or change them. It is the counting engine that such a page could call.
- `src/services/voterRollAssistantService.js` helps people with voter-roll information. It does not issue ballots.
- Hashing reuses `sha256Hex` and `canonicalStringify` from `privacyIntegrityService.js`.

## Components

| Component | Where | Notes |
| --- | --- | --- |
| Eligibility rules | `submitEligibility`, `decideEligibility`, `appealEligibility`, `resolveEligibilityAppeal` | Three boolean claims on a commitment, human decision when any is false |
| Credential issuing | `generateCredentials`, `issueCredential`, `reprintSlip` | Pre-shuffled slip pool, no voter-to-slip table |
| Voter client | `buildBallotShares` | Splits each 0/1 value into additive shares, one vector per trustee |
| Ballot box and board | `castBallot`, `bulletinBoard`, `inclusionProof` | Nullifier per slip, Merkle root over sorted receipts |
| Trustees | `TrusteeLedger` | Each holds only one share vector per ballot. Injectable, so each can be a separate service |
| Tally and rule | `publishPartial`, `tally`, `allocate` | Sums modulo a prime, then an advisory funding list |
| Offline route | `recordOfflineBox` | Paper boxes counted by two officers, minimum box size |
| Audit and recount | `recount`, `exportAudit`, `verifyAuditChain` | Hash-chained, bucketed timestamps, independent recompute |
| Review queue | `fileObjection`, `resolveObjection`, supervisor appeal path | Anyone can object, a different person resolves |
| Notifications | `pullNotifications`, `ackNotifications` | Template codes only |

## Data model

- Election: `PB-...` id, ward code, 2 to 40 proposals `{ id, title, costUnits }`, a budget in abstract cost units, `maxApprovals` per voter, 3 to 7 trustee ids, a voting window and a support floor (default 5 percent of ballots). All values in tests are synthetic.
- Eligibility record: key is a 64-hex commitment of a voter record made at the registrar desk (for example `sha256(electionId | rollRecordId | salt)`). No name, number or address enters the engine. Claims are exactly `wardResident`, `meetsAgeRule`, `notRegisteredElsewhere`.
- Slip: 32 hex characters, shown once. The engine keeps a hash of each valid slip and a nullifier for spent slips.
- Ballot: a vector of 0/1 per proposal, never held in one place. The voter device splits each value into one random share per trustee (modulo 2147483647). Trustee i receives vector i.
- Receipt: `receiptId = sha256(election | nullifier)` prefix, plus per-trustee share digests. The board lists `{ receiptId, commitment }` sorted by receipt code and a Merkle root.

## Lifecycle

`SETUP -> REGISTRATION -> VOTING -> CLOSED -> TALLIED -> CERTIFIED`

1. Admin generates slips (shuffled with the injected random source) and opens registration.
2. Registrars submit eligibility. Clean claims give `READY` with advice to recommend eligible. Any false claim gives `PENDING_REVIEW` and advice to refer. The engine never refuses anyone. A supervisor other than the submitter decides with a reason code and a plain explanation. A refusal opens a 30 day appeal. A different officer resolves the appeal. The supervised paper route stays open during an appeal.
3. A registrar issues one slip per eligible record. A second request returns `ALREADY_ISSUED`. A failed print can be reprinted for 10 minutes. After that, the engine no longer knows which slip went to which record.
4. Voting opens when the admin advances the phase inside the window. Cast needs a valid unspent slip and well-formed shares. The same slip with the same shares is an idempotent retry. Different shares are refused and logged without any identity. If a trustee cannot store its share, all stored shares for that ballot are rolled back, the slip stays unspent and the call is retryable.
5. After close, supervised paper boxes are recorded. Each box needs two different counting officers and at least 10 ballots, so a count cannot reveal an individual vote. Smaller boxes must be combined.
6. Each trustee publishes its partial sums. The admin runs the tally, which adds the partials and the paper counts.
7. An auditor runs the recount: every trustee recomputes sums from its stored shares, compares them with what it published and with the share digests on the board, and the board root is compared with the one used for the tally.
8. The admin certifies. Certification needs a matching recount and no open objection, or a written reason. A recount mismatch can never be overridden.

## Funding rule (advisory)

Order by approvals, then lower cost, then id. A proposal is funded if it meets the support floor and fits what is left of the budget. Otherwise it is skipped with a reason and the next one is tried. If a funded and an unfunded proposal are within 1 percent of ballots, the result says `recountRecommended`. The output is labelled as an advisory recommendation for the municipal body. This is a documented rule, not a legal one. A municipality may choose another rule and swap `allocate`.

## Privacy and secrecy

- No single trustee, and not the ballot box, can see a ballot. Any set of fewer than all trustees holds values that are uniformly random.
- Nothing links a voter record to a slip after the reprint window. The slip pool is shuffled, and eligibility stores only an issued flag.
- The audit trail never logs a per-ballot or per-slip event. It logs counts per time bucket (one hour by default) once, when voting closes. Receipts are listed sorted by code, never by time. Actor ids in the audit trail are salted pseudonyms.
- Persistence must not store arrival order of ballots or slips. Do not add insertion timestamps or sequence numbers when wiring a database.
- Receipts prove inclusion without showing the vote. A voter can show a receipt to anyone without exposing the choice.
- Vote selling and coercion are not solved. A voter can reveal their slip and shares to a coercer. The supervised paper station is the mitigation, and it should be offered without question.

## Threat model

| Threat | Mitigation in this module | Residual risk |
| --- | --- | --- |
| Double voting | One slip per record, nullifier per slip, idempotent retry only for identical content | Two records for one person must be caught by the roll. The engine only dedupes commitments |
| Slip guessing | 128-bit slips, failed attempts counted per bucket with an alert, no identity logged | Needs network rate limiting too |
| Ballot box operator reads votes | The operator only receives share vectors that are individually random | Operator plus all trustees colluding can open every ballot |
| One trustee reads votes | Holds one share per ballot only | None for one trustee. All trustees together can |
| Registrar links voters to slips | Pool is shuffled, no mapping stored beyond a 10 minute reprint window | A registrar who watches the printer or the screen sees the slip they hand over. Use sealed pre-printed envelopes, drawn at random |
| Malformed ballot (not 0/1) | Range check per share, aggregate checks (no approval count above ballots, total below the approval limit), integrity alert and no published result | A modified client can still inflate within the bounds by a small amount. There are no zero-knowledge range proofs. Pair with the paper recount and an audit sample before binding use |
| Tampered trustee storage | Share digests on the board, independent recount, published partials | A trustee that rewrites both its shares and its digest before the board is published is only caught by the other trustees and the audit trail |
| Result tampering after the fact | Hash-chained audit trail, board Merkle root in the result, recount | Publish the audit head and the board root outside the operator's control |
| Eligibility abuse or exclusion | Human decision with reason and appeal, never an automatic denial, paper route | Staff bias needs organisational controls |
| Timing correlation of issue and cast | Time buckets, no per-event logging, shuffled pool, sorted board | Small wards with few voters per bucket weaken this. Use a longer bucket |
| Insider certifies a wrong result | Recount needed, objection path, override reasons logged, mismatch cannot be overridden | Collusion of admin, auditor and trustees |
| Personal data in free text | Objections and appeals are ASCII only, short, and screened for emails and long digit runs | Pattern screening is not complete |

## Operational runbook

- Before opening: generate slips for the roll size plus a margin, publish the trustee list and the dates, test the paper route.
- During registration and voting: pull and acknowledge notifications. Watch for `CREDENTIAL_GUESSING_ALERT`. Review `PENDING_REVIEW` items within the same day.
- A trustee is down: casts return `TRUSTEE_UNAVAILABLE` with `retryable` and record nothing. Direct voters to retry later or use the paper station. Do not count a partially stored ballot.
- Close: advance the phase, then record each paper box with two counting officers. Combine small boxes before counting.
- Tally and audit: every trustee publishes. The admin tallies. An auditor, not involved in the count, runs the recount and publishes the board root and the audit head. Review each `OPERATOR_OVERRIDE` event.
- Integrity alert: no result is published. Stop, keep every store as it is, and run a full paper recount of the sealed boxes.
- Certify: only after the recount matches and objections are resolved. The funding list goes to the municipal body as a recommendation.

## Role-based access

| Role | May |
| --- | --- |
| election_admin | generate slips, change phase, record paper boxes, tally, certify, retention, read audit |
| registrar | submit eligibility, issue and reprint slips, appeal on behalf of a voter |
| registrar_supervisor | decide eligibility, resolve appeals (never their own earlier decision or submission) |
| trustee | publish partial sums |
| auditor | recount, resolve objections (never their own), read audit |
| voter | file an objection, appeal an eligibility refusal. Casting needs only a slip |

## Retention and deletion

After certification and 180 days (configurable), `applyRetention` erases every trustee share, the eligibility registry, any unused slips and the free text of objections. It keeps the totals, the receipts, the board root and the audit chain. The purge is audited with counts only.

## Accessibility and user-facing text

Every failure carries a plain explanation and a next step. `eligibilityStatus` and `describe` return plain sentences with a separate screen-reader string. The paper route is always offered in the text, and refusals always mention the appeal path. A page built on this must not use colour as the only signal, must work on a small screen with large touch targets, and must keep the slip entry field usable with assistive technology. Anyone who cannot use a device is offered the paper route, because a helper who enters a ballot on their behalf would see the choices.

## Limits

- Everything is in memory. Persistence, transactions and separate trustee processes need a store behind each `TrusteeLedger`.
- No zero-knowledge proof that a ballot is well formed, and no verifiable shuffle. Vote buying and coercion are not prevented.
- The secret-sharing arithmetic runs in Number space with a 31-bit prime. Elections above about two billion ballots are out of scope.
- The random source must be a cryptographic one in production. The tests inject a seeded generator.
- No machine-learning model is used, so no model evaluation applies.
- Legal eligibility rules, the funding rule and any binding effect are for the municipal body and its legal counsel.

## Rollout and rollback

1. Ship dark: nothing imports the module.
2. Use it for a non-binding pilot in one ward with the paper route running in parallel and a full paper recount.
3. Add the voter page and the registrar desk page behind a flag, and run an accessibility review.
4. Move to separate trustee services and an independent auditor before any binding use.
5. Rollback: turn the flag off. Paper ballots continue, and the audit chain and board root already published stay verifiable.

## Not in this change

A UI, an API route, persistence, separate trustee services, zero-knowledge ballot validity proofs, legal review of eligibility and funding rules, external publication of the board root, notification delivery, and a user study of the mobile and assisted flows.
