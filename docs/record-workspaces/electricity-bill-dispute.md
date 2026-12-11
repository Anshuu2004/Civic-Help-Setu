# Electricity bill dispute evidence and Ombudsman preparation (#3132)

Route: `/learn/workspaces/electricity-bill-dispute`. Definition: `src/data/recordWorkspaces/electricity-bill-dispute.js`. Tests: `src/data/recordWorkspaceTests/electricity-bill-dispute.test.jsx`.

## Records
- **Bill**: period, bill date, reading type (actual, estimated or corrected), previous and current readings, multiplying factor, units billed, tariff printed on the bill, energy, fixed, duty and other charges, adjustments, security deposit or deposit interest, arrears and the total. Credits are entered with a minus sign. Each value can be marked not known, blank, not applicable or unreadable.
- **Tariff slab table**: up to three slabs and a rate above the last one, copied from the State commission's tariff order, with the date it took effect and whether the limits are per billing period or per month.
- **Payment** and **contact** (complaint, reply, meter test, forum, Ombudsman) for the chronology.

## What it works out
- Units from the readings: (current - previous) x multiplying factor, compared with the units billed. A lower current reading is shown as a question about a meter change.
- The total: every part added in whole paise and compared with the printed total. A difference under one rupee is explained as possible rounding; a larger one is a point to ask about.
- The energy charge from the slab table, slab by slab, each rounded to the paisa. When a tariff took effect during the bill period, or monthly limits would have to be spread over a longer period, it says so and does not guess, because the State commission's order decides that.
- Continuity: each bill's previous reading against the last bill's current reading, and gaps or overlaps between periods.
- Estimated bills: units billed across a run of estimates and the next actual or corrected bill, compared with what the meter recorded between the two actual readings.

## Sources (checked 2026-12-11)
- India Code (`https://indiacode.gov.in/`, the new address of indiacode.nic.in): the Electricity Act, 2003, section 42(5) and 42(6).
- Ministry of Power (`https://powermin.gov.in/`): Electricity (Rights of Consumers) Rules, 2020.
- Central Electricity Authority (`https://cea.nic.in/?lang=en`): metering regulations.
- Forum of Regulators (`https://forumofregulators.gov.in/`): links to the State commissions, which publish tariff orders and the forum and Ombudsman regulations.

## Limits
State tariffs, slab rules, forms and time limits were not checked for any State, and a qualified person has not reviewed the workspace. It never connects to an electricity account and never asks for a password, account number or identity number.
