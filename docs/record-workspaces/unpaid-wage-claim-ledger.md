# Unpaid wage claim ledger and labour office preparation (#3159)

Route: `/learn/workspaces/unpaid-wage-claim-ledger`. Definition: `src/data/recordWorkspaces/unpaid-wage-claim-ledger.js`. Tests: `src/data/recordWorkspaceTests/unpaid-wage-claim-ledger.test.jsx`.

## Records
- **Work period**: dates, pay basis (per day, month, piece or hour), agreed rate, days worked, whether whole months were worked, the divisor for a monthly wage (26, 30 or the calendar days of the month), pieces, hours, the attendance record held, overtime hours and rate (kept apart), the wage notification that applies, and a private note.
- **Payment received**: date, amount, how it was paid (no account details), what it was said to be for, and the proof held.
- **Deduction**: date, kind (advance, fine, damage, food or housing, provident fund or insurance share, tax, other), amount and whether it is in writing.
- **Wage notification**: title (occupation, skill, area), State or central sphere, daily rate, effective dates, notification number, where it was read and when it was last checked.

## What it works out
- Wages due per period: days x daily rate, pieces x piece rate, hours x hourly rate, whole months x monthly rate, or monthly rate x days / divisor for part of a month, each rounded to the nearest paisa (halves away from zero). An unstated divisor, a period that crosses months, unknown days and more days than the period has are gaps, never guesses.
- A monthly wage turned into a daily figure (monthly / divisor) for comparison with a daily notified rate.
- The notified rate in force on the period's dates: a lower agreed rate is a point to ask the labour office about; a rate change inside the period asks for the period to be split; several notifications covering the same days ask which one applies.
- Overtime is kept apart (hours x the rate entered); an unknown overtime rate is labelled as an unknown rule. Deductions are listed apart and never subtracted.
- The balance: ordinary wages + overtime - payments received, with every step shown, and the items left out because they are not known. Overlapping periods, payments before the first period, undocumented deductions, stale or unofficial notifications and missing notification numbers are flagged.

## Sources (checked 2026-12-11)
- India Code (`https://indiacode.gov.in/`): the Code on Wages, 2019.
- Chief Labour Commissioner (Central), minimum wages (`https://clc.gov.in/?page_id=144`): central-sphere VDA orders, including April and October 2026.
- Chief Labour Commissioner (Central), State labour departments (`https://clc.gov.in/state-labour-departments/`).
- CPGRAMS (`https://pgportal.gov.in/`).
- National Legal Services Authority (`https://nalsa.gov.in/`).
- Left out: `https://samadhan.labour.gov.in/` (linked from the Chief Labour Commissioner's site for workers' claims) did not respond, and `https://labour.gov.in/` returned only a script shell. India Code's commencement notes for the Code on Wages that were read show only a partial commencement in 2020, so the workspace does not state which wage law's claim route is in force.

## Limits
No State notification, overtime rule, deduction rule, claim form or time limit was checked. The calculations are preparation aids, not a legal determination. The workspace never contacts an employer. A qualified person has not reviewed it.
