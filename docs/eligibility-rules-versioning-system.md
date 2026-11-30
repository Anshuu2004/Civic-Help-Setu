# Public-Service Eligibility Rules Versioning System

## Overview
Issue #1670 establishes a temporal rule versioning engine for civic eligibility criteria, ensuring historical determinations can be reliably reproduced and audited against the exact legal rules in effect when an evaluation occurred.

## Key Capabilities
- **Temporal Date Brackets**: Every published rule version defines an explicit `[effectiveFrom, effectiveTo]` date range.
- **Overlap Conflict Prevention**: System prevents publishing rules with conflicting overlapping active periods for the same civic service code.
- **Draft & Future Previews**: Policy administrators can stage future rule amendments in `DRAFT` status and simulate outcomes before publishing.
- **Immutable Decision Attribution**: All citizen evaluations record the exact `ruleVersionUsed`, official `sourceUrl`, and `gazetteReference` alongside the result.
