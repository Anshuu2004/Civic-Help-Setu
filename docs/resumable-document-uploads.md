# Resumable Uploads for Supporting Documents

## Overview
Issue #1564 provides a robust chunked upload protocol tailored for intermittent 2G/3G mobile connectivity common in rural civic service kiosks and mobile browser portals.

## Technical Rules
- **Chunked Transfer**: Files are sliced into deterministic byte segments, allowing failed transfers to resume without restarting from byte 0.
- **Strict Format Whitelisting**: Restricts uploads strictly to `application/pdf`, `image/jpeg`, and `image/png`. Executables, archives, and unknown binaries are rejected at the edge.
- **Statutory Size Cap**: Enforces a strict 5 MB ceiling in alignment with government document ingestion guidelines.
