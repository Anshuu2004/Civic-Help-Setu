# School-to-college scholarship continuity checklist (#2354)

## What it is
A pure, dependency-free service plus a source-grounded fact file. It builds a checklist for three stages (school to post-matric, class 12 into a degree, college year renewal) and decides, fact by fact, whether the text may be shown as current.

- Facts: `src/data/issue2354TransitionFacts.js`
- Service: `src/services/issue2354SchoolToCollegeTransitionService.js`
- Tests: `src/services/issue2354SchoolToCollegeTransitionService.test.js` (`npx vitest run src/services/issue2354SchoolToCollegeTransitionService.test.js`)

This change is the data and engine only. It has no page, no translations and no notification workflow, so the UI, accessibility, multilingual and editorial-alert parts of the issue are not done. The research part covers only the documents listed below; it is not a full national scheme map.

## Facts and sources (all read on scholarships.gov.in, last verified 2026-12-05)
| Source | Issuer | Publication date | Facts |
| --- | --- | --- | --- |
| `https://scholarships.gov.in/public/FAQ/NSP_SOP.pdf` | NSP Team, NIC (MeitY) | 2019-07-24 (printed) | Fresh vs Renewal definition, renewal only in the same scheme, withdraw renewal then register fresh to switch scheme, keep prior bank account active, documents go to the institute |
| `https://scholarships.gov.in/public/schemeGuidelines/FAQ_DOHE_CSSS.pdf` | Ministry of Education, DoHE | not printed (title says 2025-26) | PM-USP CSSS: fresh route via Board top-20-percentile list, renewal conditions, apply on NSP, missed renewal, withdrawal |
| `https://scholarships.gov.in/public/schemeGuidelines/Post-matric-guidelines-ST.pdf` | Ministry of Tribal Affairs | not printed (applicable from 2022-04-01) | ST Post Matric: entry conditions, year-to-year renewal, late start, suggested timeline |
| `https://scholarships.gov.in/public/FAQ/FAQ_MOMA.pdf` | Ministry of Minority Affairs (via NSP) | not printed (text mentions 2019-20) | Minority schemes: 50% marks certificate for renewal, Application ID for renewal |
| `https://scholarships.gov.in/public/schemeGuidelines/DEPDFAQ.pdf` | Dept. of Empowerment of Persons with Disabilities | not printed | Disability schemes: class IX-X pre-matric, class XI onward post-matric, one year per class, renewal candidate cannot apply fresh |
| `https://scholarships.gov.in` home page | NSP | not printed | AY 2026-27 portal open from 2026-06-01; PM-USP CSSS fresh closes 2026-11-30; renewal student 2026-10-31, institute 2026-11-15, L2 2026-11-30 |

Every statement is scoped to the scheme it was read in (`scope`). A class range or marks rule from one scheme is not a general rule. Where a document prints no publication date, `publishedOn` is `null`; the date is never guessed. The home page states no time zone, so IST is assumed and flagged.

## When a fact shows as current
`evaluateFact(fact, now, options)` returns one status in this order:

| Status | Meaning |
| --- | --- |
| `invalid` | missing or non-https source, non-official host (`gov.in`, `nic.in`), missing statement or issuer, malformed or future dates |
| `unverified` | `reviewStatus` is `unverified` |
| `historical` | the fact names an academic year other than the current one (year starts 1 June by convention, overridable) |
| `stale` | last verified more than 30 days ago |
| `undated` | the source prints no publication date |
| `closed` | a window whose closing day has passed (valid to 23:59:59.999 IST) |
| `current` | none of the above |

`buildChecklist` holds back the text of anything that is not current (`statement` is null; the text sits in `statementIfOfficiallyConfirmed`) and sets `needsOfficialCheck` on steps with no current fact. On the verification day only the dated NSP SOP facts are current; the rest show as undated or historical until a dated official notice is recorded. That is deliberate.

## Privacy
Progress holds only a stage id and step ids (`markStep`, `progressSummary`). There is no free text, so no Aadhaar, bank, OTP or password can be entered. The service sends nothing anywhere.

## Maintaining the data
Re-read the source, update the statement, `publishedOn` (only if printed) and `lastVerifiedOn`, and run the tests. Facts older than 30 days drop out of "current" by themselves. A real deployment should keep editorial changes in an audit log and review notifications by hand; those parts are not built here.

## Not covered
UI, translations, printable layout beyond `printableChecklist` plain text, scheme-specific deadlines for pre-matric schemes, state schemes, scheme owners beyond the six documents above, grievance and helpdesk contacts (the contact details seen were in undated documents and were left out), audit log and notification workflow.
