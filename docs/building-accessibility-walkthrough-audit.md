# Public-building accessibility audit from guided walkthroughs (#2731)

Module: `src/services/buildingAccessibilityWalkthroughService.js`. Tests: `src/services/buildingAccessibilityWalkthroughService.test.js`.

A pure, dependency-free core for a guided audit of entrances, ramps, lifts, accessible toilets and tactile paths. A structured checklist captures measured dimensions and documented exceptions. Computer-vision output is only a proposed observation that an auditor confirms or rejects. The module evaluates the checklist against a versioned standards pack, requires auditor sign-off and exports a remediation report as plain text or accessible HTML. The module itself has no storage, network access or UI. Since #2751 it is used by the audit workflow, API and page described in [building-accessibility-audit-workflow.md](building-accessibility-audit-workflow.md); the module was not changed for that.

## Scope and honesty
- The bundled standards pack is SYNTHETIC (`SYNTHETIC-TEST-PACK`). Its numbers are not from any real code and must not be used for a real audit. A deployment loads its own jurisdiction pack and has it legally reviewed.
- No vision model is included. Proposals come from a replaceable detector and carry its model version.
- There is no certification. The module never outputs a compliance or certificate result, and every export carries a disclaimer.

## Data flow
```
guided walkthrough (page and API from #2751)
  -> checklist answers (measured / yes-no / not assessed / exception)  --> validateAnswer
  -> CV proposals (proposeObservation, never a check result)           --> auditor confirms or rejects
  -> evaluateChecklist against a versioned pack                        --> rows, summary
  -> submit (surveyor) -> signOff (a different auditor) -> frozen
  -> buildRemediationReport -> renderReportText / renderReportHtml
```

## Data model
- Standards pack: `id`, semver `version`, `effectiveFrom`, `checks[{ id, element, type (min, max, boolean), unit, value or expected, impact, remediation }]`. Registered packs cannot be replaced, so an old report can always be re-read against the pack it used. `resolveStandard` returns a pinned version or the highest version effective on a date.
- Answer: measured `{ checkId, value, unit, source (tape, laser, document), uncertainty }`, yes/no, `notAssessed` with reason, or `exception` with a documented note.
- Result per check: `meets_listed_requirement`, `does_not_meet`, `inconclusive_remeasure` (inside the stated uncertainty of the limit), `not_assessed`, `exception_recorded`, `invalid_answer`.

## Rules enforced in code
1. A dimension from an image estimate is rejected; only measuring sources count.
2. A missing answer is `not_assessed`, never a pass.
3. A measurement within its uncertainty of the limit is `inconclusive_remeasure`.
4. CV proposals have `affectsChecklist: false`; only a human auditor can confirm or reject them, once, with a reason.
5. Sign-off needs a submitted session, an auditor who is not the person who submitted it, a credential reference, a statement, no invalid answers and no unresolved proposals. After sign-off the session is frozen and carries a content hash.
6. Media must be masked before any report or sign-off references it. Reports carry media hashes and counts only.
7. No result or export uses the word "compliant"; exports state the unsigned status in words.

## Review, appeal and audit
The shared review queue (human actors only, roles, reasons required, appeal resolved by a different person) lets an owner dispute a finding. The audit log is a hash chain that drops personal-looking keys and never stores free text. Pass `sign` for a real signature.

## Accessible export
Text export is linear and screen-reader friendly. HTML export has a `lang` attribute (validated), one `h1`, ordered headings, a captioned table with scoped header cells, status in words (no colour dependence) and escaped text. Only English wording is included. Translated catalogs and a tested UI are not part of this change.

## Evaluation
`evaluatePredictions` gives precision, recall and F1 per class, per subgroup and for the low-quality slice, with a minimum-support guard. Tests use synthetic samples only; no real dataset exists here.

## Threat model
| Threat | Mitigation |
| --- | --- |
| Photo estimates presented as measurements | Dimension answers must come from a measuring source |
| Model output treated as a finding | Proposals are separate, need auditor resolution |
| Report read as a certificate | No certificate result, disclaimer in every export |
| Self-approval | Sign-off by a different human auditor with credential reference |
| People in photos | Masking gate; hashes only in exports |
| Standard changed after the fact | Packs immutable per version; reports pin the version |
| Script injection through labels | HTML escaping and validated `lang` |

## Failure and fallback
Detector unavailable: the checklist works without it. Missing answers stay `not_assessed`. Unmasked media blocks export, not the audit.

## Privacy and retention
No images are handled; only hashes. Suggested retention for source media is 30 days after sign-off, needing local legal review.

## Limits
Checks are simple min, max or yes/no rules; real standards have conditional and combined rules, which need a richer pack format. Uncertainty handling is a single symmetric margin.

## Rollout and rollback
The module is additive; #2751 wires it into a workflow, API and page. Pilot in shadow on a few buildings with a real pack agreed with the authority, compare with manual audits, then enable behind a flag. Rollback is turning the flag off; there is no migration.

## Not covered here
A real standards pack, a trained and evaluated vision model, image masking, upload, tested assistive-technology behaviour of the UI, and legal review. The guided UI, storage, standards configuration, notifications and translations are covered by #2751 (see [building-accessibility-audit-workflow.md](building-accessibility-audit-workflow.md)); that change still ships no real standards pack.
