# Civic Project Budget and Milestone Transparency Dashboard

## Overview
Issue #1686 establishes a public dashboard for tracking capital public works expenditures, sanctioned allocations, and milestone delivery progress.

## Transparency Standards
- **Integrity of Missing Data**: When actual expenditures have not yet been audited or reported by departments, the values remain explicitly `null` (`DATA_PENDING_AUDIT`) and are never deceptively displayed as `₹0`.
- **Statutory Source Attribution**: Figures link directly to official Administrative Sanction orders (GO numbers) and government portal URLs.
- **Budget Overrun Detection**: Proactively flags projects where actual financial disbursements exceed original administrative sanctions.
- **Attributable Variation Logs**: Every cost escalation, milestone extension, or physical percentage update retains a timestamped log attributing the responsible public works officer.
