# Legal-Aid Referral Navigator (#1732)

## Problem & Context
Indigent and vulnerable citizens facing legal disputes (land evictions, domestic violence, criminal defense, wage theft) are often unaware that under Section 12 of the Legal Services Authorities Act, 1987, they are statutorily entitled to 100% free legal defense counsel provided by the state. Many fall prey to exploitative touts or unqualified automated legal advice bots.

## Solution Architecture
1. **Statutory Criteria Evaluation**: Checks eligibility against Section 12 criteria (Women/Children, SC/ST, Industrial Workmen, Persons in Custody, and Income Limits).
2. **Strict Non-Advice Boundary**: Emits clear disclaimers that the tool provides administrative navigation rather than legal representation, opinion, or outcome guarantees.
3. **Official Channel Routing**: Provides verified contacts for NALSA (Toll-Free 15100), District Legal Services Authorities (DLSA), and official e-filing portals.

## Verification
Automated test suite is located in `src/services/legalAidReferralNavigatorService.test.js`, testing category matching, income threshold evaluation, and mandatory disclaimer inclusion.
