# PM-JANMAN household tap and electricity convergence guide (#2551)

## What it is
Source-checked records and a small engine that explain how PM-JANMAN tap water and electricity reach PVTG households through other departments. There is no PM-JANMAN application form for these, so the engine is a route finder, not a form. Fact checks, programme status and version diffs are reused from the #2535 engine (which reuses #2346). Nothing is collected or sent.

- Data: `src/data/issue2551PmJanmanTapElectrificationData.js`
- Engine: `src/services/issue2551PmJanmanTapElectrificationService.js`
- Tests: `src/services/issue2551PmJanmanTapElectrificationService.test.js`

## Records (read 2026-12-07)
6 records, 23 sourced facts (plus one continuation fact), all `pending_review`. Every quote (25 words or fewer) was machine-checked against the fetched text.

| Record | Benefit type | Main source |
| --- | --- | --- |
| Mission scope and period | service | MoTA operational guidelines, 2 Jan 2024; PIB 12 Aug 2026 |
| Habitation survey, District Level Committee, block team | service | Guidelines paras 4.4, 6.7.3, 6.7.4 |
| Tap water through Jal Jeevan Mission | service | Guidelines annexure item 3; PIB 27 Jul 2026 (JJM extended to Dec 2028) |
| Grid electricity through RDSS | service | Guidelines annexure item 9; PIB 29 Jul 2026 |
| Off-grid solar (0.3 kW, 100% central share, up to Rs 50,000 or actual cost) | in-kind | PIB 29 Jul 2026; guidelines annexure |
| Grievance route | service | MoTA Citizens' Charter, May 2026 |

## Rules
- The guideline period (2023-24 to 2025-26) has ended and no source read extends PM-JANMAN itself, so the scope and identification records show `period_ended_continuation_unconfirmed`. The tap record is `continued_per_official_source` only because Jal Jeevan Mission was extended; the record says that is not a PM-JANMAN-specific extension.
- No window is shown as open; no self-registration was found.
- `convergenceRoute` accepts only `need` and `connectionState` from fixed lists and returns a pointer to the right office, never an eligibility decision.
- Programme counts (for example households electrified) are labelled as programme-level and are withheld when stale.
- Officers' names, phone numbers and email addresses in the Charter were not copied.

## Not done
UI, multilingual text, persistence, the Jal Shakti and Power Ministries' own PM-JANMAN circulars, State-specific delivery, any beneficiary contribution for tap or grid connections (not stated in the text read), and a direct status-tracking link.
