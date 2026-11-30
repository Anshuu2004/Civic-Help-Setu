# Public-Service Eligibility Rule Version History

## Overview
Issue #1689 establishes an auditable eligibility rule versioning system to ensure legal criteria modifications are tracked with effective dates, reviewer sign-offs, and source citations without allowing concurrent date conflicts.

## Capabilities
- **Temporal Validity**: Each published criteria set defines strict `effectiveFrom` and optional `effectiveTo` boundaries.
- **Overlap Prevention**: The engine rejects any publication attempt whose date range intersects an active published version.
- **Historical Guidance Integrity**: Every citizen guidance assessment binds the exact `ruleVersionUsed`, official portal link, and gazette notification reference to the decision output.
