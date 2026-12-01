# School Service Information Verification Workflow (#1730)

## Problem & Context
Parents from underprivileged backgrounds seeking admissions under the Right to Education (RTE 25% free quota) or tracking government entitlements (free textbooks, uniforms, midday meals) frequently encounter misinformation at local administrative offices. Outdated portals prevent parents from asserting legitimate educational rights.

## Solution Architecture
1. **Official Provenance & Review Timestamps**: Each public school profile is verified against official state education department records and UDISE codes.
2. **Comparable Revision Audits**: Retains historical snapshots of intake criteria across academic years.
3. **Dispute Triaging**: Enables community and parent groups to report admissions discrepancies, transitioning profiles to `DISPUTED` status for education inspector investigation.
4. **Student Privacy Protection**: Strictly proscribes the collection, logging, or indexing of student names, child Aadhaar numbers, or academic report cards.

## Verification
Automated test suite is located in `src/services/schoolServiceInformationVerificationWorkflowService.test.js`, testing profile registration, entitlement updates, revision tracking, and community dispute handling.
