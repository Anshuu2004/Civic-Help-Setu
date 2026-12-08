# Service Data Import Preview and Validation Report

## Purpose
Enforces strict schema, provenance URL, and fee consistency verification for external CSV/JSON dataset imports before merging records into the civic service directory.

## Key Capabilities
- **Strict Service Code & URL Enforcement**: Ensures every service entry carries a standardized machine-readable identifier and official ministry portal citation.
- **Negative Value Guards**: Eliminates faulty negative fees or negative turnaround timelines.
- **Atomic Gatekeeper**: Blocks partial imports if any row fails validation, preventing data fragmentation.
