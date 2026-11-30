# Official-Source Document Requirement Conflict Detector (#1703)

## Problem & Context
Citizens in India frequently experience "counter rejection" because local field offices demand supplementary, informal, or outdated documents (such as physical notarized stamp affidavits or local police verification letters) that have already been phased out or replaced by online self-declarations under national Right to Services legislation and administrative reform gazettes.

## Solution Architecture
1. **Multi-Source Checklist Registration**: Captures document requirement specifications across statutory portals, official gazettes, and local counter notice boards.
2. **Gap & Contradiction Detection**: Cross-checks local checklist expectations against statutory mandates to identify illegal or informal hurdle requirements.
3. **Statutory Precedence Citations**: Equips citizens with the specific circular reference numbers and gazette clauses to assert their statutory rights at the counter.

## Verification
Automated test suite is located in `src/services/officialSourceDocumentConflictDetectorService.test.js`, testing multi-checklist comparison and informal demand detection.
