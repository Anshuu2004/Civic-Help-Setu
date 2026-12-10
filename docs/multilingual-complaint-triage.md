# Multilingual civic complaint triage with calibrated suggestions (#2732)

Module: `src/services/multilingualComplaintTriageService.js`. Tests: `src/services/multilingualComplaintTriageService.test.js`.

A pure, dependency-free core that suggests a category, queue and department for a complaint, keeps deterministic rules separate from the learned model, and sends anything uncertain, urgent, statutory, out of jurisdiction or in an unsupported language to a human queue. It has no storage, network access or UI of its own. The complaint triage workflow (#2752, [complaint-triage-workflow.md](complaint-triage-workflow.md)) connects it to citizen submission, the `/api/complaint-triage` API, the existing grievance department routing and municipal grievance workflows, and a staff review page. The existing grievance routing services are not changed.

## Scope and honesty
- The learned model is a small, trainable character n-gram Naive Bayes with temperature-scaling calibration. It is real code that can be trained on redacted labelled data, but no trained production model or real training data is included. It sits behind a `classify` hook, so a stronger model can replace it.
- Language handling is script-level. Devanagari could be Hindi, Marathi or Nepali, so the result lists candidates and says "inferred from script only". It does not claim to tell shared-script languages apart.
- Test data are SYNTHETIC toy vocabularies (English, Hindi and Tamil words generated with a seeded PRNG). They exercise code paths. They say nothing about real Hindi or other Indian-language accuracy. The Hindi and major-language evaluation in the acceptance criteria needs real, consented, redacted data and native-speaker review, and is not done here.
- Emergency and statutory keyword lists, departments, categories and thresholds are placeholders that need native-speaker, legal and departmental review.

## Data flow
```
complaint (/api/complaint-triage, #2752) -> redactText -> detectScript -> applyRules (emergency, statutory)
   -> model or classify() -> calibrated probabilities -> ward jurisdiction
   -> triageComplaint -> queue (human or department intake) + explanation + versions
   -> human decision (review queue) -> feedback store -> redacted retraining samples
   -> driftReport monitors category, language, confidence and override rate
```

## Rules enforced in code
1. `closureAllowed` is always false. Closing needs `requestClosure` by a human triage officer or supervisor with a written reason; complaints with emergency keywords need a supervisor.
2. Emergency keywords always go to `human.emergency_review` (priority 0); statutory categories go to `human.statutory_review`. The model cannot override either.
3. Wards not in the jurisdiction table, or missing, go to `human.jurisdiction_review`.
4. Unsupported or unrecognised scripts, unreadable text, or a model not trained on that script go to `human.language_review`.
5. Confidence is calibrated. Below 0.5 goes to general human triage; below 0.85, or with a small margin to the runner-up, goes to `human.review_suggested`; only above that is the complaint placed in a department intake queue, still as a suggestion for the department to confirm.
6. If the model throws or returns an invalid category, the complaint goes to human triage with `model_unavailable_rules_only`.
   A `classify` function is used for the scripts listed in the optional `classifyScripts` option (#2752); without that option a `classify` function changes nothing about script support, so existing callers behave as before. The workflow passes the grievance department phrase rules as `classify` with `classifyScripts: ['latin']`, so text in other scripts still goes to `human.language_review`.
7. Every result carries model family and version, rules version and schema version, plus the strongest supporting n-grams as an explanation.

## Privacy
- Text is redacted (emails, URLs, long numbers in any digit script, handles, ID-like strings) before training, prediction and feedback storage.
- The model holds n-gram counts only. N-grams seen fewer than `minFeatureCount` times are dropped so rare strings are not memorised. Redaction counts, not text, are recorded.
- Triage results contain no raw text. The only text field is `trainingCandidate.redactedText`, marked usable only after a human label.
- Audit events never store free text; personal-looking keys are dropped.
- Names and addresses written in free text are not detected by these patterns. The workflow in #2752 adds name, address, PAN, passport and vehicle-number rules (`src/services/complaintTriagePrivacy.js`), a final check with the routing service's PII guard, and a retention schedule; see [complaint-triage-workflow.md](complaint-triage-workflow.md). Those rules are patterns too and have known gaps.

## Feedback loop and drift
`createFeedbackStore` accepts corrections only from human triage officers or supervisors, stores redacted text with labels, reports the override rate, and returns training samples for a retrain. `driftReport` compares a recent window with a baseline using the population stability index on category and script mix, mean confidence shift and override rate, and refuses to give a verdict on small windows.

## Evaluation
`evaluatePredictions` gives precision, recall and F1 per category, per language group and for the low-quality slice, withholding numbers below a minimum support. `checkLanguageCoverage` fails closed if a required language has no or too few samples or low recall. Tests run it on the toy data only.

## Review, appeal and audit
The shared review queue accepts only human decisions with a written reason and supports correction, appeal by the complainant and resolution by a different person. The audit log is a hash chain; pass `sign` for a real signature.

## Threat model
| Threat | Mitigation |
| --- | --- |
| Prompt-style or keyword stuffing to dodge the emergency rule | Rules run on every complaint independently of the model; keyword hit always wins |
| Model error or drift | Calibration, thresholds, human queues, drift report, override-rate alert |
| Personal data in training data or logs | Redaction first, count-only model, rare n-gram drop, no text in audit or results |
| Silent auto-closure | None exists; closing is a separate human action |
| Language bias | Per-language evaluation gate, unsupported scripts go to humans |
| Poisoned feedback | Human-only feedback, one record per complaint, audit trail |

## Failure and fallback
Model unavailable or invalid: human triage with a flag. Script not covered: language queue. Missing ward: jurisdiction queue.

## Accessibility
The module returns stable reason codes for a UI to show in plain language and in the complainant's language. The #2752 workspace shows them in English, Hindi, Bengali and Tamil (`src/data/complaintTriageStrings.js`, not yet reviewed by native speakers).

## Limits
Character n-gram Naive Bayes is simple and works best with enough labelled text per language; it cannot handle code-mixed or transliterated text well (Hindi written in Latin letters is read as English-script text). Language is identified by script only.

## Rollout and rollback
Additive. Since #2752 the complaint triage workflow uses it, with a person reviewing every suggestion. Before enabling a trained model: run in shadow against the current grievance routing, compare queues, calibrate on real redacted validation data, then enable behind a flag with human review of all suggestions. Rollback is turning the flag off; no migration exists.

## Not covered here
A trained production model and real multilingual dataset, Hindi and other-language evaluation on real data, native-speaker review of keywords and translations, language identification inside shared scripts, accessibility testing with assistive-technology users and legal review. Storage, notifications, the translated UI and stronger redaction are added by #2752 ([complaint-triage-workflow.md](complaint-triage-workflow.md)).
