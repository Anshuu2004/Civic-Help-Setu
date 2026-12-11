# Versioned eligibility rules engine (#2734)

Module: `src/services/versionedEligibilityPolicyService.js`. Tests: `src/services/versionedEligibilityPolicyService.test.js`.

A pure, dependency-free core. Rules are JSON data (no code, no eval). Each evaluation shows matched criteria, unmet criteria, missing fields, missing evidence, the rule version and its effective date, and a plain-language explanation. The module itself has no UI and no storage. Existing engines (`eligibilityRuleEngine.js`, `eligibilityRulesVersioningService.js` and others) are left as they are; this module does not replace them.

It is wired into the app by the eligibility rules workflow (#2754): stored policies and versions, an API with sign-in, a citizen page, a staff page, human decisions and appeals. See [eligibility-policy-workflow.md](eligibility-policy-workflow.md). The workflow rebuilds a registry from storage on every request with the `restore` option below.

## Principles

- Advisory only. Outcomes are `meets_criteria`, `does_not_meet_criteria`, `needs_information` (plus `not_in_effect`). Never "approved" or "denied". Every result has `requiresHumanDecision: true` and an appeal path. A person records the decision with `recordDecision`.
- Missing is not failing. Rules use three-valued logic (true, false, unknown). A missing, mistyped or unconfirmed value is unknown and produces `needs_information`. A real failed criterion in an `all` group still gives `does_not_meet_criteria`.
- ML cannot decide. A field supplied as `{ value, source: 'ml_extracted' }` counts as unknown until `confirmed: true` is set by a person. The confidence number is carried but never used to promote a value.
- Minimum data. `requiredFields(ruleSet)` lists the only fields a rule reads. Extra applicant fields are ignored and never copied into results.

## Rule format

```
ruleSet = { id, service, version, effectiveFrom, effectiveTo?, title, appealPath?, evidenceLabels?, rule }
node    = { all: [node] } | { any: [node] } | { not: node } | leaf
leaf    = { id, field, op, value?, text, evidence?, legalBasis? }
ops     = eq neq lt lte gt gte in notIn between exists notExists
```

Limits: depth 6, 200 nodes, 50 list values, 300-character texts, unique leaf ids. Field names match `^[a-z][A-Za-z0-9_]{0,40}$` (so `__proto__` is impossible) and are read with own-property checks only.

Forbidden fields (rejected): biometric, fingerprint, iris, face, facescan, voiceprint, aadhaar, aadhaarnumber, aadhaarno. Sensitive fields (religion, caste, community, category, health, disability, gender, sexuality, politicalview) are accepted only with a written `legalBasis` text. That text only prompts a reviewer. The module does not and cannot check that a legal basis is valid.

## Lifecycle

```
author.publish -> draft -> (different person) approver.approve -> approved
                                   |-> blocked if detectConflicts finds an error
approved -> withdraw | rollback (new version copying an older one)
```

- History is immutable: a version number can never be reused or edited.
- `activeAt(service, date)` returns the approved version in effect on that date. The latest `effectiveFrom` wins.
- Rollback publishes a NEW approved version that copies an older one from a chosen date, closes the open period of the version it replaces, and records `rollbackOf`.
- The audit log is a SHA-256 hash chain (`verifyAuditLog`). Evaluations are logged with service, version, applicant reference and outcome, and no applicant values.

### Restoring a registry from storage

`createPolicyRegistry({ restore: { versions, decisions } })` rebuilds a registry from stored state. Each `versions` entry is `{ ruleSet, status: draft | approved | withdrawn, publishedBy, approvedBy? }` and each rule set is validated again; each `decisions` entry is a value returned earlier by `recordDecision`, `appeal` or `resolveAppeal`. Anything malformed throws `bad_restore` and nothing is restored. Restoring records no audit events (they were recorded when the steps happened). At most 500 versions and 500 decisions (`RESTORE_LIMITS`).

## Simulation and conflict detection

- `simulate(ruleSet, fixtures, { asOf, compareWith })` runs fixtures, counts outcomes, reports mismatches against `expected`, and lists fixtures whose outcome changed against another version.
- `detectConflicts` reports: empty numeric ranges and contradictory equalities inside a top-level `all` chain (no false positives, alternatives inside `any` are not flagged), duplicate versions and ambiguous effective dates (errors, block approval), overlapping effective periods (warning, the later `effectiveFrom` applies), and applicants meeting two services declared mutually exclusive (checked on fixtures).
- Static detection is deliberately conservative. It does not prove a rule set is consistent in general. Fixtures are the safety net.

## Human decision, override and appeal

`recordDecision` (officer role) stores the decision, the rule version the advice used and a reason. `appeal` is open to the applicant (the caller must authenticate `applicantRef`). `resolveAppeal` needs a different officer than the one who decided. All steps are audited.

## Failure and fallback

| Failure | Behaviour |
| --- | --- |
| No approved version in effect | `evaluateFor` returns `no_policy` with a message to contact an officer |
| Invalid rule set | `publish` throws with the failing paths and codes. Nothing is stored |
| Conflicts | approval blocked, draft stays a draft |
| Bad applicant data | never throws. Reported as missing or invalid fields |
| Missing `asOf` | throws `bad_date` (no silent use of the current time) |

## Threat model

| Threat | Mitigation | Left to the integrator |
| --- | --- | --- |
| Rule injection | rules are data. Only whitelisted ops and keys are copied | |
| Prototype pollution | field regex, own-property reads, copies on output | |
| One person changes policy alone | author and approver must differ, role table, denials logged | real authentication and role assignment |
| Silent policy edits | immutable versions, hash chained audit | anchor the latest hash outside the app |
| Wrongly extracted OCR value changes an outcome | unconfirmed ML values are unknown | the confirmation UI |
| Using sensitive or biometric data | forbidden list, legal basis required | legal review of each rule |
| Applicant data in logs | logs hold ids, versions and outcomes only | |

## Privacy and retention

Only the fields named by the rule set are needed. No raw documents or biometric data are accepted by any function. Suggested retention, to be set by the municipality: evaluation logs 1 year, recorded decisions per the service's record schedule. Nothing here goes on a blockchain.

## Accessibility and multilingual notes

Explanations are lines with a stable `code` plus text from a replaceable catalog (`options.messages`) and per-criterion `text` written by the rule author in any language. This module ships no translations. A UI must show the explanation as text (not colour only), support screen readers, and work on small screens. The pages added in #2754 do this; see [eligibility-policy-workflow.md](eligibility-policy-workflow.md).

## Limits

- In-memory registry. Persistence and concurrency control are added by the workflow in #2754 (one Firestore transaction per step).
- No ML here at all. Field extraction is a separate module and enters only as `ml_extracted` values.
- Rule sets in tests are synthetic. No real scheme, threshold or law is encoded.
- Conflict detection is static and conservative, as described.

## Rollout and rollback

Run in shadow mode next to the current manual process and compare the advice with officer decisions using `simulate`. Roll back a bad rule version with `rollback` (a new version, history kept). Stopping use of the module changes nothing else because it makes no decisions.
