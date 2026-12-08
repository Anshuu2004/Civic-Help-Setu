# Safe Civic Document Redaction Assistant

## Overview
Issue #1675 implements a client-side document redaction assistant enabling applicants to black out unnecessary sensitive particulars (such as Aadhaar numbers, bank balances, or personal photos) before attaching proof documents to public welfare applications.

## Technical Safeguards
- **Clear Copy Segregation**: Maintains absolute separation between the citizen's original uploaded file and the generated `redacted_*` export copy. The original is never mutated.
- **Irreversible Output Plane**: Redactions are compiled into an irreversible bounding-box mask plan that flattens coordinates so underlying vectors or texts cannot be recovered from exported files.
- **Zero Third-Party Leaks**: Processing remains strictly client-side without streaming document contents to unverified external cloud OCR APIs.
