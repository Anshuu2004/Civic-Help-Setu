# Road-accident compensation claim evidence and Claims Tribunal preparation (#3152)

Route: `/learn/workspaces/road-accident-compensation-claim`. Definition: `src/data/recordWorkspaces/road-accident-compensation-claim.js`. Tests: `src/data/recordWorkspaceTests/road-accident-compensation-claim.test.jsx`.

## Records
- **Accident details**: date, district and State, what the claim is about (injury, disability, death, property only), police report and reference, and whether the vehicle was identified.
- **Person or party**: a short label chosen by the person (never a full name), the role (injured claimant, person who died, legal representative, authorised agent, owner, driver, insurer), relationship to the person who died, the district where they live or carry on business, and a date of death where it applies.
- **Dated event**: hospital, police, insurer and tribunal events. Insurer letters and offers are kept apart from tribunal filings, hearings and orders.
- **Expense**, **income record** and **document** (the document index): no medical record is ever uploaded; documents are listed by title, group, date and whether the original or a copy is held.

## What it works out
- Dates: a missing or unreadable accident date, events, expenses or dates of death earlier than the accident, a discharge before the first admission, two different dates of death, a tribunal order before the filing, and dates after today.
- Time to apply: six calendar months from the accident, as section 166(3) reads on India Code (in force from 1 April 2022), with the days left or passed. After six months it mentions the proviso in force from 15 August 2026 (a further period of up to twelve months for sufficient cause) without deciding whether it applies, and that the tribunal treats the police accident report as an application. An accident before 1 April 2022 is a gap for legal aid.
- Roles: a claimant is needed; for a death, all legal representatives are listed and the Act's rule that those who do not join are made respondents is shown; a legal representative on an injury claim and an unknown role are flagged; agents are reminded to keep the written authority.
- Jurisdiction: only the places section 166(2) names (where the accident happened, where a claimant lives or carries on business, where a respondent lives). It never names a tribunal, because the State Government's notification decides which tribunal covers a place, and unknown places make the list a gap.
- Expenses by category in whole paise, with reimbursements kept apart; the document index (D1, D2 and so on) for the packet; documents with details the claim may not need that are not yet covered on the copy; missing document groups for the claim context; and insurer offers recorded without any tribunal filing.

## Sources (checked 2026-12-11)
- India Code (`https://indiacode.gov.in/`): the Motor Vehicles Act, 1988, sections 159, 161, 165 and 166, read with their amendment notes.
- Ministry of Road Transport and Highways (`https://morth.nic.in/`).
- National Legal Services Authority (`https://nalsa.gov.in/`), with the helpline 15100.
- IRDAI Bima Bharosa (`https://bimabharosa.irdai.gov.in/`).
- eCourts services (`https://ecourts.gov.in/`).
- Emergency Response Support System (`https://112.gov.in/`).

## Limits
It does not estimate compensation, decide fault or say whether a late claim will be accepted. Which tribunal covers a district, claim forms, court fees and State practice were not checked for any State, and court decisions on the time limit were not reviewed. A qualified person has not reviewed the workspace. Entries are kept only if the person ticks the box to keep them on this device.
