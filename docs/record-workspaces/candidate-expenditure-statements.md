# Election candidate expenditure statements explorer (#3183)

Route: `/learn/workspaces/candidate-expenditure-statements`. Definition: `src/data/recordWorkspaces/candidate-expenditure-statements.js`. Tests: `src/data/recordWorkspaceTests/candidate-expenditure-statements.test.jsx`.

## Neutrality
The workspace shows arithmetic on figures typed from statements. It keeps printed categories unchanged, makes no claim about anyone's spending, and points questions to the District Election Officer or the expenditure observer. Tests check the definition and every finding of the example for loaded words.

## Records
- **Expenditure statement**: candidate key, candidate or party name as printed, filed by (candidate or party), election, constituency, status (filed, revised, not available, unverified copy), version or document reference, date, result date, total printed, the limit notified for the election (typed by the person), and when it was last looked at online.
- **Category line**: candidate key and version (to link it to its statement), the category exactly as printed, the person's own mapping (meetings, material, media, vehicles, workers, other, not mapped), amount as printed and page or schedule.
- **Report to an officer**: District Election Officer, expenditure observer, Chief Electoral Officer or Election Commission, with a private note.

## What it works out
- Line sums against the printed total (not applicable counts as nil; a blank, unreadable or unknown amount stops the sum), with each printed line shown.
- Totals by the person's mapping, each listing the printed category names it gathers; unmapped lines are a gap.
- Revised statements: per candidate key and election the latest dated version is current; the total and each mapped group are compared as "later - earlier = change". "Not available" records are not counted as versions, and are described as not a finding that none was filed.
- Source-document versioning: lines are tied to their statement version; lines matching no statement and unverified copies are flagged.
- Duplicate candidates: keys sharing a printed name are kept apart; one key with two constituencies in one election is flagged for confirmation.
- The total as a share of the limit entered; above it, a check to re-confirm both figures, with no conclusion. Days from the result to the statement, without stating a time limit. Freshness after 180 days (the workspace's own choice).
- Currency: amounts with ₹, Rs. or INR and Indian or international grouping are read into whole paise; amounts in words such as "1.5 lakh" are refused with a plain message.

## Sources (checked 2026-12-11)
- Election Commission of India (`https://www.eci.gov.in/`).
- India Code (`https://indiacode.gov.in/`): the Representation of the People Act, 1951.
- Left out: `expenditure.eci.gov.in` failed with a certificate error; State Chief Electoral Officer websites were not checked.

## Limits
Statement formats, expenditure limits, the time allowed for lodging accounts and where statements are published were not checked for any election. The workspace cannot read PDFs or scans. A qualified person has not reviewed the workspace.
