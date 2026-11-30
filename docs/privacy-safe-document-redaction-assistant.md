# Privacy-Safe Document Redaction Assistant (#1694)

## Problem & Context
Citizens seeking community assistance or reporting civic grievances often inadvertently paste sensitive personal details (such as 12-digit Aadhaar numbers, PAN identifiers, private phone numbers, bank accounts, and email addresses) in public comment threads or support attachments.

## Solution Architecture
1. **Local-First PII Interception**: Operates entirely in client memory without sending unredacted strings to remote analytics or third-party APIs.
2. **Deterministic Masking & Placeholder Modes**:
   - `MASKED`: Retains non-sensitive suffixes for user verification (e.g., `XXXX-XXXX-1234`, `+91-XXXXXX3210`).
   - `PLACEHOLDER`: Complete replacement with explicit tags (e.g., `[REDACTED_AADHAAR]`, `[REDACTED_PAN]`).
3. **Statistical Auditing**: Returns redaction counts per category without logging or retaining the extracted raw tokens.

## Verification
Automated test suite is located in `src/services/privacySafeDocumentRedactionAssistantService.test.js`, testing masking, placeholder replacements, and sensitivity detection.
