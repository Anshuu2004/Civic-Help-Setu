# Safe Document Previews with Privacy Messaging

## Overview
Issue #1566 provides sandboxed client document previewing with prominent privacy reminders to protect residents against accidental leakage of unmasked sensitive numbers (e.g. 12-digit Aadhaar identifiers, bank balances, or debit card numbers).

## Protections
- **Strict Sandboxing**: Renders previews with script execution explicitly disabled (`sandbox="allow-same-origin"` without `allow-scripts`) to prevent cross-site scripting via embedded documents.
- **Privacy Warning Banner**: Informs applicants prior to finalizing uploads to mask unnecessary numbers.
- **Watermarking & Auto-Disposal**: Tags previews with temporary verification watermarks and immediately disposes of object URLs upon closing modals.
