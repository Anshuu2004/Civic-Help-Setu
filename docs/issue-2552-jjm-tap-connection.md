# Jal Jeevan Mission household tap connection: eligibility, committee role and complaints (#2552)

## What it is
Source-checked records and a small engine for Jal Jeevan Mission (JJM) household tap connections. A tap connection is a public water service, not a cash or asset subsidy, and the records say so. Fact checks, programme status and version diffs are reused from the #2535 engine (which reuses #2346). Nothing is collected or sent, and nothing logs in to a JJM portal.

- Data: `src/data/issue2552JjmTapConnectionData.js`
- Engine: `src/services/issue2552JjmTapConnectionService.js`
- Tests: `src/services/issue2552JjmTapConnectionService.test.js`

## Records (read 2026-12-07)
6 records, 26 sourced facts, all `pending_review`. Every quote (25 words or fewer) was machine-checked against the fetched text.

| Record | Status shown |
| --- | --- |
| Programme status: JJM 2.0, extension to December 2028 (Cabinet 10 Mar 2026, PIB 27 Jul 2026), Har Ghar Jal declaration rule | In approved period |
| Household tap service definition and 55 lpcd service goal | In approved period |
| Gram Panchayat and village water committee role (PIB 27 Jul 2026 trial run; 2019 guidelines) | In approved period |
| Village community contribution (5% or 10% of capital cost, 80% willingness, instalments, register) | Not current: 2019 rule, may be revised |
| Water quality testing (department labs, five trained village women, field test kits) | Not current: 2019 rule, may be revised |
| Complaint and escalation (grievance route, ombudsman, functionality assessment, national office) | Not current: 2019 rule, may be revised |

## Source limits
The JJM 2.0 Operational Guidelines of 22 March 2026 (`Operational-Guidelines-JJM-2.pdf` on the JJM portal) and the community-contribution calculation circular are image-only scans with no text layer, and could not be read. Rules read only from the December 2019 guidelines are shown as `period_ended_continuation_unconfirmed` and never as current. No toll-free number, household application form, fee or document list was found, so none is stated.

## Engine
- `recordsForIssue` and `escalationLadder` accept only fixed issue names; the ladder (Gram Panchayat, District or State mission, State ombudsman where one exists, National Jal Jeevan Mission office) is built from offices the guidelines name and is labelled as not an official procedure. Levels are withheld when their facts are stale.
- `contributionRule` returns 5 or 10 percent only with its not-current status and caveat, as a village-level share and never an individual fee.
- Phone numbers and emails on the portal were not copied.

## Not done
UI, multilingual text, persistence, JJM 2.0 guideline contents, State-specific complaint numbers and portals, the JJM mobile app and dashboard links (the JJM app login needs an OTP and is for officials).
