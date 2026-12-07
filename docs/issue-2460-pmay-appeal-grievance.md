# PMAY-Urban application appeal and grievance escalation directory: records and engine (#2460)

## What it is
Versioned, source-grounded records of the official levels a citizen can use for a PMAY-Urban application problem, plus a pure, dependency-free engine that decides what may be shown. Nothing is collected or sent anywhere.

- Data: `src/data/issue2460PmayGrievanceData.js`
- Engine: `src/services/issue2460PmayGrievanceService.js`
- Tests: `src/services/issue2460PmayGrievanceService.test.js` (`npx vitest run src/services/issue2460PmayGrievanceService.test.js`)

## Records (read from official sources on 2026-12-07)
Sources: PMAY-U 2.0 Scheme Guidelines (cover "September 2024", pmaymis.gov.in), PMAY-U 2.0 portal home page and FAQ, pmay-urban.gov.in contact page, CPGRAMS home and FAQ pages (pgportal.gov.in, footer "Last Updated On: 30-11-2026") and the DARPG Office Memorandum of 23 August 2024 (comprehensive guidelines for handling public grievances).

| Level | What is recorded |
| --- | --- |
| 1 ULB / implementing agency | where the application goes (5.1.5), ULB verification (5.1.6), complaints forwarded to the State, edit and reapply after rejection, rejected-applicant list link. No ULB contact: lists not read. |
| 2 District | no district level is named in the PMAY-U 2.0 guidelines; kept as an unverified gap, not shown as a step. |
| 3 State Level Nodal Agency / State Mission Director | clauses 12.4, 12.7, 12.10. No State contact recorded. |
| 4 PMAY-U 2.0 portal grievance and MoHUA helpdesk | grievance button and login address, helpdesk phones, WhatsApp, e-mails and address as printed, with the conflicts between official pages flagged. |
| 5 CPGRAMS grievance | what it covers, online or post, no e-mail grievance, no fee, registration ID, 21-day limit with interim reply, central scheme handled by the Ministry, exclusions, corruption complaints, closed grievance cannot be reopened. |
| 6 CPGRAMS feedback and appeal | poor rating enables appeal, 30 days to file, 30 days maximum to dispose, appellate officer, single appeal, call-centre help, Director of Public Grievances when not redressed in time. |
| Legacy | the January 2021 guidelines' grievance clause; flagged legacy, never current. |

Each fact has `value`, `sourceUrl`, `publishedOn` (null when no full date is printed, with `publishedBasis`), `locator` (clause or question, plus PDF page counted from the first PDF page), a short verbatim `quote` and `lastVerifiedOn`. Quotes were machine-checked against the extracted PDF page text and the fetched page text when the records were written.

## Timelines
Only two are recorded, both official: 21 days to redress and an interim reply if longer; 30 days to file an appeal and a 30-day maximum to dispose of it (CPGRAMS FAQ and the 2024 memorandum). Each timeline names the fact that carries it and is withheld if that fact is stale or unverified. No time limit was found for ULB, State or portal-helpdesk replies, so none is shown.

## Gaps kept as unverified, not answered
District grievance body, ULB and State Mission Director contacts and State portals, what the PMAY-U portal grievance system does after submission, the Ministry of Housing and Urban Affairs nodal appellate authority (the CPGRAMS "Nodal Authority for Appeal" page was read and lists no housing entry), and which of the differing contact details is current.

## Order of levels
The sources name the levels but no PMAY-specific escalation order. The engine's order (ULB, State Mission, portal grievance, CPGRAMS grievance, CPGRAMS appeal) is labelled `civic_help_setu_suggestion_not_official`. Inside CPGRAMS, grievance then feedback then appeal is official.

## Rules in the engine
- Source must be https on `gov.in` or `nic.in`; look-alikes, shorteners and IP links refused.
- A fact needs a locator and a quote of at most 125 characters; older than 90 days since verification is withheld as stale.
- `escalationGuidance` accepts only `stage` and an optional `daysSince`, rejects identifier-like input, compares days only with a verified official timeline, does not guess about late appeals and never returns a decision.
- `diffRecords`, `findIntegrityProblems` and `printableGuide` support review and a plain-text checklist with provenance, safety lines and a note-taking list.

## Update workflow
1. Open the official source, copy only stated facts with locator, set `lastVerifiedOn` to the day checked.
2. Bump `version`, add a `history` entry, run `diffRecords`, have a second person review before changing `reviewStatus`.
3. Re-verify at least every 90 days; phone numbers and e-mails differ between official pages and need a fresh check.

## Not done
UI (mobile, screen reader, keyboard views), multilingual explanations, persistence, ULB and State directories with contacts, PMAY-Gramin and State-specific grievance portals, testing of any phone number or e-mail, and the Ministry's appellate authority name.
