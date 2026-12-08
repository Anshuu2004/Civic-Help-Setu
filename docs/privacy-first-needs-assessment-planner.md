# Privacy-First Civic Needs Assessment Planner (#1690)

## Problem & Context
Citizens seeking public benefit assistance often have to submit extensive personal forms just to discover what programs they qualify for. This exposes personal identity data to unnecessary risks. The Privacy-First Civic Needs Assessment Planner enables citizens to evaluate potential benefit schemes locally and ephemerally without submitting direct identification numbers.

## Architecture & Privacy-by-Default
1. **Zero-PII Storage**: No Aadhaar, PAN, phone numbers, or bank account numbers are collected, transmitted, or logged.
2. **Regex Guardrails**: Freeform entries and notes are checked against pattern detectors; detection of sensitive direct identifiers throws an immediate privacy violation error.
3. **Source Attribution**: Each recommended scheme is returned with verified official governmental authority details, official portal URLs, and last-verified timestamps.
4. **Coarse Binning**: Citizen profiles rely on generalized demographic bins (age, occupation, income brackets) rather than exact personal records.

## Verification
Automated test suite is located in `src/services/privacyFirstNeedsAssessmentPlannerService.test.js` validating scheme matching, official source attribution, and immediate interception of sensitive direct identifiers.
