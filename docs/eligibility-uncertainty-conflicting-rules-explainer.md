# Eligibility Uncertainty and Conflicting-Rules Explainer (#1698)

## Problem & Context
Citizens in federal systems like India are frequently caught between overlapping Central and State government schemes with conflicting eligibility rules (e.g., Central PMAY-U EWS income ceilings of 3 Lakhs vs State urban board ceilings of 4.5 Lakhs; differing definitions of family or student stipends). Citizens are left confused about why their application was rejected in one portal while accepted in another.

## Solution Architecture
1. **Contradiction Knowledge Base**: Maintains pairwise and multi-agency regulatory conflict rulesets, complete with official circular reference numbers.
2. **Ambiguity Diagnostics**: Identifies gray areas based on applicant income bands, geographic jurisdiction (metro vs rural), and concurrent benefit claims.
3. **Actionable Resolution Guidance**: Explains plain-language remediation steps (e.g. which circular governs state subsidy vs central interest subvention).

## Verification
Automated test suite is located in `src/services/eligibilityUncertaintyConflictingRulesExplainerService.test.js`, testing multi-agency conflict detection and clear rule guidance.
