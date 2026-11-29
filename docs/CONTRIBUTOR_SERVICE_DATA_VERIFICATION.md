# Contributor Guide: Service Data Verification (#1583)

## Overview
Accurate civic service guidance requires verifiable official sources, explicit jurisdiction scoping, and strict privacy-by-design. This guide documents how contributors and reviewers verify service records before merging changes.

## 1. Official Source Hierarchy
- **Primary Sources (Preferred)**: `.gov.in`, `.nic.in`, `.gov`, official state e-District portals, and published statutory gazettes over `https://`.
- **Secondary / Non-Gov Sources**: Require explicit reviewer sign-off (`NEEDS_REVIEW`) and must never override primary statutory rules.
- **Unknown Rules**: If an official source does not specify a fee, timeline, or document requirement, mark it `UNVERIFIED`—never guess or generalize across states.

## 2. Required Verification Metadata
Every service record update should include:
- `sourceUrl` (valid `https://` URL)
- `jurisdiction` (Central, State, or Local Body)
- `effectiveDate` (YYYY-MM-DD when the rule took effect)
- `lastVerifiedAt` (YYYY-MM-DD when a contributor/reviewer last checked the primary source)

## 3. Provenance Separation & Privacy-by-Design
- Keep **official facts** (`official_record`), **citizen/contributor notes** (`citizen_entered`), and **AI/community suggestions** (`ai_suggestion`) visibly distinct.
- **Zero PII**: Never include Aadhaar numbers, PANs, OTPs, passwords, biometrics, or real citizen contact details in service data, examples, or test fixtures.

## 4. Pre-Flight Validation & UI
- Use the interactive validator at `/contributor-verification-guide` (backed by `src/services/contributorVerificationGuideService.js` and `sourceVerificationService.js`) before opening a PR.
- Automated checks run via `npm test -- --run src/services/contributorVerificationGuideService.test.js src/pages/ContributorVerificationGuideWorkspace.test.jsx`.
