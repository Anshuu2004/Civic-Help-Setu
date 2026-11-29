# Account Data Deletion Request Tracking

## Overview
Issue #1555 delivers an auditable, privacy-compliant account data deletion workflow conforming to data protection standards (such as the Digital Personal Data Protection Act).

## Core Rules & Protections
1. **Cooling-Off Window**:
   - Default 7-day grace period allows citizens to cancel unintended deletion requests.
2. **Duplicate Prevention**:
   - Users cannot trigger parallel deletion tasks while an active cooling-off period is running.
3. **Audited Deletion**:
   - Comprehensive status transitions (`COOLING_OFF` -> `PURGED` or `CANCELLED`) with timestamped audit histories.
4. **Boundary Isolation**:
   - Users can only query and cancel deletion requests matching their authenticated session ID.
