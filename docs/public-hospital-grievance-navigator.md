# Public Hospital Grievance & Patient-Facility Feedback Navigator (#714)

## Overview
Administrative hospital grievances (such as improper billing itemization, delay in releasing copies of medical records, emergency triage refusal, sanitation shortcomings, and pharmacy stock unavailability) often overwhelm citizens due to fragmented authorities and lack of standard escalation steps.

This capability provides a structured, privacy-preserving navigator service to compile an administrative grievance dossier, match statutory grievance redressal channels, log official acknowledgements, track response SLAs, and moderate public patient feedback.

## Privacy & Ethical Guarantees
- **Zero Clinical Diagnostic Storage**: The service strictly enforces separation between administrative processes and personal clinical data. Statements containing medical diagnostic keywords or prescriptions are blocked or redacted.
- **Automated PII Stripping**: Automatically redacts 12-digit Aadhaar patterns, 10-character PAN patterns, payment card sequences, and private staff names from public review listings.
- **Non-Adversarial Moderation**: Public facility reviews undergo automated sanitization (`[Staff Member]`, `[REDACTED-PHONE]`) to safeguard individual healthcare workers while surfacing actionable facility-level hygiene, queue, and infrastructure indicators.

## Escalation Tiers & Statutory Mandates
1. **Level 1 - Hospital GRO**: Grievance Redressal Officer / Medical Superintendent.
2. **Level 2 - District Health Authority**: Chief Medical Officer (CMO) / Ayushman Bharat Beneficiary Redressal.
3. **Level 3 - State Health Directorate**: Directorate of Health Services under Clinical Establishments Act, 2010.
4. **Level 4 - Statutory / Consumer Commissions**: National Consumer Helpline & State Human Rights Commissions.

## Verification
- Unit test suite: `src/services/publicHospitalGrievanceNavigatorService.test.js` covers 12 test cases verifying redaction, validation, escalation routing, token acknowledgement logging, and feedback moderation.
