# Reusable Application Notes Workspace

## Overview
Issue #1551 provides a dedicated, privacy-conscious scratchpad workspace allowing citizens to track procedural notes, counterfoil observations, officer instructions, and dispatch reference numbers across civic applications.

## Safeguards & Features
- **Sensitive Credential Protection**:
  - Automatically intercepts and blocks notes containing cleartext passwords, OTPs, secret PINs, or national identification numbers (Aadhaar, PAN).
- **Categorization & Tagging**:
  - Supports tags including `PREPARATION`, `OFFICER_REMARKS`, `FEE_RECEIPT`, `DISPATCH_QUERY`, and `GENERAL`.
- **Ownership Partitioning**:
  - Multi-tenant data segregation guarantees that users can only view, edit, or delete notes tied to their authenticated citizen context.
