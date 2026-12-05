# Minority-student scholarship explainer: legacy MOMA schemes and what changed (#2310)

## What it is
An explainer for the scholarships of the Ministry of Minority Affairs (MOMA) for the six centrally notified minority communities. Its main job is to separate what official pages say has **closed or changed** from what is still **only listed**, and to leave everything else unknown. It does not describe any current rule, rate or date, because none could be read from an official document.

The code is in `src/services/issue2310MinorityScholarshipService.js`: `LEGACY_MINORITY_SCHEMES`, `LISTED_MINORITY_SCHEMES`, `MINORITY_SCHEME`, `explainMinorityScholarships()`, `legacyFor(route)` and `guideMinority(profile, options)`. The shared logic is in `src/services/aicteScholarshipJourneyCore.js`, the same file in the sibling scholarship guide changes, so they can merge in any order.

## What the sources say (all read on 2026-12-05)
Closed or changed:
- **Pre-Matric, classes I to VIII**: discontinued from 2022-23, and the scheme harmonised with identical schemes of other Central Ministries, because the Right to Education Act, 2009 provides free and compulsory elementary education for classes I to VIII (PIB, 23 March 2023). Only classes IX and X are covered (PIB, 7 August 2024). No successor scheme is named.
- **Maulana Azad National Fellowship (MANF)**: discontinued from 2022-23 because it overlaps with other fellowship schemes (Ministry notice; PIB 8 December 2022, 23 March 2023, 31 July 2024). Existing fellows continue till the end of their tenure. The Ministry names the UGC and CSIR JRF, the National Fellowship Schemes for SC and OBC (Ministry of Social Justice and Empowerment), and the National Fellowship Scheme for ST (Ministry of Tribal Affairs) as covering minority students.
- **Merit-cum-Means and technical courses**: all technical and professional UG and PG courses, except at the listed institutes, were brought under the Post-Matric scheme; Merit-cum-Means covers only the top listed institutions (PIB, 7 August 2024). The reply gives no year.

Still only listed: Pre-Matric (classes IX and X), Post-Matric and Merit-cum-Means are named in the Prime Minister's New 15 Point Programme list (PIB, 24 March 2025) and have pages on the Ministry site. The guidelines on those pages are labelled "(old)" by the Ministry and are undated.

## What was not found
- No current guideline, income ceiling, marks rule, rate, document list or application date for the three listed schemes. The record marks `guidelineIsCurrent: false`, has `cycle: null` (shown as "not announced") and two criteria (`income-ceiling`, `marks-condition`) that always stay unknown, so the guide never says "no blocker found".
- The National Scholarship Portal listing for 2026-27 (https://scholarships.gov.in/All-Scholarships) shows no Ministry of Minority Affairs scheme. That is a fact about the listing, not a statement that the schemes are closed.
- A Lok Sabha reply on the Sansad site could not be opened and is listed with no read date.
- The Ministry's menu also names Padho Pardesh, Naya Savera, Nai Udaan and others. Those pages were not read and are not described.

## What the guide does
- `guideMinority({ route, inNotifiedCommunity, institutionListed, ... })` takes a stage (`class-9-10`, `post-matric`, `merit-cum-means`, `class-1-8`, `manf-fellowship`) and yes/no answers. It reports each condition as met, not met or unknown, attaches what the sources say changed for a discontinued stage (`legacy`), and never promises a result. The community is asked as "belongs to a minority community notified by the Government", never which one; the communities named in the old guideline are shown as information only.
- The core also provides `transitionApplication`, `printableChecklist`, `portalFallback` and `sourceFreshness`.

## Privacy
Identifiers, credentials, bank details, caste, religion, contact details, medical details and uploads are removed if passed in, listed as `redactedFields`, and never asked for.

## Updating the record (for maintainers)
When a current guideline or notice is read, use `applyReviewedChange(record, patch, { author, reviewer, reason, verifiedOn, sourceUrl })`: it needs a different reviewer, an official `gov.in` or `nic.in` source and a real date, raises `version` and keeps the earlier values in `history`. Set `guidelineIsCurrent` to `true`, fill the `cycle` from the notice, and replace the unconfirmed criteria with real rules that each cite the notice.

## Not covered
There is no page or UI in this change, only the service, its tests and this note.

## Verification
```bash
npx vitest run src/services/aicteScholarshipJourneyCore.test.js src/services/issue2310MinorityScholarshipService.test.js
```
