# Public signage multilingual legibility audit (#2787)

Module: `src/services/signageLegibilityAuditService.js`. Tests: `src/services/signageLegibilityAuditService.test.js`.

A pure, dependency-free core for an inspection mode. It takes OCR text regions from a replaceable OCR step, detects the script of each region, estimates readability from measured values, and flags signs that may lack a required script, show a much smaller secondary script, disagree on numbers between scripts, or mix scripts inside one word. Findings go to human translators and legal reviewers. It has no storage, network, OCR engine, OpenCV or UI and nothing imports it yet. It reuses the audit log, review queue, evaluation helper and distance helper from `roadSignInventoryService.js` (#2730).

This is different from #2730, which scores the readability and presence of road signs against an inventory. This module looks at the languages and scripts on a sign.

## Scope and honesty
- No OCR engine or model weights are included. A replaceable OCR step supplies regions with text, confidence and relative text height; this module validates and uses them.
- OpenCV is not added. Blur, brightness, glare, sign size in frame, skew and occlusion are inputs that an image step computes.
- Script detection uses Unicode block ranges for Latin, Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam and Arabic (which covers Urdu). It detects the script, not the language.
- Required scripts for a jurisdiction come from that authority's own policy, passed in by the caller. No real requirements, laws or standards are included.
- The legible-distance rule (`mmPerMetre`) and every weight and threshold are placeholders. All fixtures are synthetic.
- Nothing here verifies that a translation is correct or that wording is lawful. `translationStatus` stays `unverified` and `legalWordingStatus` stays `not_assessed` until a human reviewer decides.

## Data flow
```
OCR step (not built) -> validateSignCapture (allowlist, privacy gate, text masking, script per region)
  -> assessCaptureQuality -> captureGuidance (retake hints)
  -> scoreReadability (contrast, size vs distance, OCR confidence, occlusion)
  -> checkScripts (required vs found) + checkParity (numbers, relative size, mixed-script words)
  -> auditSign (route + prioritised findings, advisory display)
  -> clusterSigns / compareSigns
  -> review workspace (translator and legal reviewers, appeal, audit)
  -> planRetention
```

## Data model
Capture (schema version 1): `signId`, `surveyId`, `jurisdictionId`, `capturedBy` (pseudonymous id), `capturedAt`, `location`, `signClass`, `zone`, `deviceClass`, `weather`, `lighting`, `cameraAngleDeg`, `metrics`, `visual` (`charHeightMm`, `viewingDistanceM`, `fgRgb`, `bgRgb`, `occlusionFraction`), `ocrModelVersion` (`none` when no OCR), `regions[]` (`regionId`, `text`, `confidence`, `heightFraction`), `evidenceHold`, `mediaRef`. Each stored region keeps masked text (at most 120 characters), a hash, the scripts found, and a count of mixed-script words.

## Rules enforced in code
1. Any field whose name suggests a legal outcome or an identity (fine, violation, illegal, owner, occupant and similar) rejects the capture with `prohibited_outcome`. Unknown and personal-looking keys are dropped and counted.
2. OCR text is masked before storage: emails, vehicle plates, 12-digit ids and 10-digit phone numbers. Digits of every supported script are normalised first, so masking also works on non-Latin digits.
3. Person, face, vehicle and plate regions are removed and never recorded; the capture is marked `redaction: pending` and staff cannot view media until it is applied.
4. A required script is reported as `possibly_missing` only when the image quality is `ok` and every region has OCR confidence at or above the minimum. Otherwise the state is `uncertain` and goes to a human. Missing requirements, no OCR, no text or unknown quality route to manual inspection with a checklist.
5. Number agreement compares digit strings across scripts after normalisation. Relative size flags a required secondary script smaller than a set fraction of the largest script. Mixed-script words may be OCR confusion or lookalike characters and are only hints.
6. Readability is computed from measured contrast ratio (WCAG formula), character height against the intended viewing distance, mean OCR confidence and occlusion. Heavy occlusion or contrast below 3 can never be `readable`. OCR confidence picks the route only; priority uses zone, sign class and finding type.
7. Duplicates: same place (15 m) and either the same text signature or high token overlap. Before/after: later capture, same place, with caveats for lighting, weather, device and quality. Both describe differences only.
8. Review: a translation item needs a reviewer who has competence in the scripts under review; regulatory sign classes (warning, government notice, safety) also get a separate legal-wording item that only a legal reviewer can decide. Corrections that carry legal outcomes or identities are refused. Reviewers must be assigned to the jurisdiction.
9. Roles: `surveyor` captures and sees its own raw capture; `translator_reviewer` and `legal_reviewer` view redacted media and decide in their own area; `supervisor` resolves appeals, escalates and sets an evidence hold; `auditor` reads the audit trail.

## Robustness evaluation
`evaluateScriptDetection` reports per-script precision and recall and withholds numbers below the minimum support. `evaluateRobustness` and `checkRobustness` slice by weather, lighting, device class and camera angle, and fail closed on missing or thin slices, low recall or a large recall gap. The tests exercise the evaluators on synthetic samples only; no real benchmark exists in this change.

## Human review, appeal and audit
Decisions need a human in the right role and a written reason. A decided item can be appealed and a different person resolves it. The audit log is a hash chain that never stores text, coordinates or free-text reasons and can be verified. Pass `sign` for a real signature in production.

## Threat model
| Threat | Mitigation |
| --- | --- |
| Personal data on signs (phone numbers, emails, plates) | Masked before storage; short text only; raw media short-lived |
| People or vehicles in frame | Removed; redaction before staff view |
| False "missing translation" claims | Hint only; quality and confidence gates; human review |
| Treating OCR as a translation or legal check | Status fields fixed to `unverified` and `not_assessed`; separate legal reviewer |
| Reviewer without language skill | Script competence check before a decision |
| Enforcement by tool | No legal-outcome fields accepted; escalation is a review request |
| Injection through OCR text | Text is data only, masked and length-limited, never executed or rendered as markup |

## Failure and fallback
OCR unavailable or none configured: `manual_inspection` with a checklist. Unusable image: retake guidance. Unknown requirement: manual inspection. Invalid capture: only issue codes are returned.

## Privacy and retention
Keep masked text, its hash and the scripts; delete raw media after 30 days unless a human evidence hold applies; delete records after about three years. Periods are placeholders and need local legal review.

## Accessibility and languages
The module returns codes for a UI to render in plain language and in the user's language. No UI or translations are included. A capture flow needs large touch targets, screen-reader labels for guidance steps and a manual path that does not depend on OCR.

## Limits
Script detection cannot tell languages that share a script. OCR misreads and stylised lettering cause false hints. The readability size rule is a simple ratio. Digit comparison only covers decimal digits.

## Rollout and rollback
Additive and unused. Run in shadow on past surveys, compare with manual review, tune thresholds with the authority, then enable behind a flag. Rollback is turning the flag off; there is no migration.

## Not covered here
A real OCR engine and its benchmark, OpenCV preprocessing and redaction, image upload and storage, mobile capture and reviewer screens, translations of the interface, per-jurisdiction script policies, and legal review of wording, retention and escalation.
