# Multilingual Civic Guidance Review Workflow (#1693)

## Problem & Context
Direct machine translation of official government schemes and statutory procedures often introduces inaccuracies, confuses administrative terminology (e.g. confusing 'Tehsildar' with 'Patwari' or distorting income thresholds), and disenfranchises linguistic minorities. A structured human-in-the-loop review workflow is essential before translated civic guidance reaches citizens.

## Solution Architecture
1. **Multi-Stage Review Workflow**: Manages state transitions across `DRAFT` -> `PENDING_REVIEW` -> `APPROVED` -> `PUBLISHED` (or `REJECTED`).
2. **Linguistic Audit Trail**: Every review records the reviewer ID, decision rationale, corrections, and timestamps.
3. **Publication Gate**: Unapproved translations are strictly barred from being published or shown as authoritative guidance.
4. **Indian Regional Languages Support**: First-class support for Hindi (`hi`), Tamil (`ta`), Telugu (`te`), Bengali (`bn`), Marathi (`mr`), Gujarati (`gu`), Kannada (`kn`), Malayalam (`ml`), Punjabi (`pa`), and Odia (`or`).

## Verification
Automated test suite is located in `src/services/multilingualCivicGuidanceReviewWorkflowService.test.js`, testing review submission, change suggestions, publication gating, and language validation.
