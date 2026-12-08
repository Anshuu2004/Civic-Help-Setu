# Public Benefits Application Timeline Estimator

## Overview
Issue #1680 builds an evidence-backed processing timeline estimator that decomposes benefit application workflows (e.g. Old Age Pensions, Scholarship Disbursals, Disability Cards) into discrete statutory scrutiny stages.

## Design Highlights
- **Range-Based Uncertainty**: Rejects brittle single-day guarantees in favor of variable `[minDays, maxDays]` turnaround brackets reflecting realistic administrative workflows.
- **Statutory Source Attribution**: Links every stage duration to official Citizen Charters, RTS Acts, and last-verification timestamps.
- **Staleness Awareness**: Flags benchmarks that have not been re-audited within 180 days to notify applicants of possible administrative shifts.
- **Statutory Outcome Disclaimer**: Informs citizens that timeline estimates do not constitute binding guarantees of individual sanction.
