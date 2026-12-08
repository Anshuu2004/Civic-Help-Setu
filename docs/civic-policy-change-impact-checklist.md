# Civic Policy Change Impact Checklist

## Overview
Issue #1688 implements a pre-publication dependency and downstream impact checklist that ensures statutory amendments (such as income ceiling revisions or new disability definitions) do not leave downstream service catalog entries, web forms, or eligibility calculators in a contradictory state.

## Governance Controls
- **Impact Entity Mapping**: Editors define all downstream services, forms, and guidance pages potentially altered by the statutory gazette order.
- **Publication Block Gate**: Direct publication is blocked by the system until every single mapped entity is explicitly resolved.
- **Mandatory Rationale for Unaffected Claims**: Reviewers wishing to bypass a mapped service must record a formal legal explanation explaining why the service remains unaffected.
- **Revision Summary**: When published, all adapted downstream artifacts are sealed under an immutable revision manifest.
