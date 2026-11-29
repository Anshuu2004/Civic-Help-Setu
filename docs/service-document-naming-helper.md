# Service-Specific Document Naming and Upload Helper

## Purpose
Ensures citizen uploaded documents adhere to strict government portal naming conventions (avoiding spaces, non-ASCII characters, and invalid extensions) and enforces maximum size boundaries before submission failures occur.

## Key Capabilities
- **Sanitized Naming Generation**: Formats filenames systematically (e.g. `service_document_surname.pdf`).
- **Pre-Flight Portal Size Check**: Warns if documents exceed standard 2MB state portal limits.
- **Supported Format Enforcement**: Permits only verified PDF and image extensions.
