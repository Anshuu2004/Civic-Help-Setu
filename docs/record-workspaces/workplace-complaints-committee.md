# Workplace sexual harassment: which committee, and its official contact (#3158)

Route: `/learn/workspaces/workplace-complaints-committee`. Definition: `src/data/recordWorkspaces/workplace-complaints-committee.js`. Tests: `src/data/recordWorkspaceTests/workplace-complaints-committee.test.jsx`.

The slug is neutral on purpose, so the address in a shared browser's history does not name the topic.

## Privacy
- `persistence: 'none'`: nothing is ever written to storage, and an old saved copy is never read. Answers to the routing questions live only in the page's memory.
- `quickExit: true`: "Leave this page quickly" is the first button on the page. It erases everything (records, answers, ticks) and then opens another site.
- The workspace never asks what happened or who was involved. Records hold only an office or committee with the date it was checked, and dates for time limits. Text fields refuse phone numbers and e-mail addresses.
- There are no analytics and no network calls.

## What it works out
- Routing questions (where the work is done, how many workers, whether the person concerned is the employer, whether an Internal Committee exists) name the committee the Act points to: the employer's Internal Committee, or the district's Local Committee for fewer than ten workers, a complaint against the employer, domestic workers, or where no Internal Committee is constituted. "Not sure" answers make the result uncertain.
- Contact freshness: a contact checked more than 90 days ago, with an unknown or future date, or found through an unofficial source is a point to check. A gap appears when no Local Committee, nodal officer or District Officer contact is recorded.
- Broad time pointers, never a decision: three calendar months from the last incident, with the committee's power to extend by up to three more months; the Act's ninety days for the inquiry; and ninety days for an appeal from the recommendations.
- Sections explain the two committees, basic process protections (written complaint with help, complaint by a legal heir, conciliation only on request and never based on money, interim relief on a written request, confidentiality) and support (112, Legal Services Authorities, NALSA helpline 15100).

## Sources (checked 2026-12-11)
- India Code (`https://indiacode.gov.in/`): the Act, sections 4, 5, 6, 9, 10, 11, 12, 16 and 18, read section by section.
- National Legal Services Authority (`https://nalsa.gov.in/`), helpline 15100.
- Emergency Response Support System (`https://112.gov.in/`).
- Chief Labour Commissioner (Central), SHe-Box page (`https://clc.gov.in/?page_id=415`).
- Left out: `https://shebox.wcd.gov.in/`, `https://ncw.gov.in/` and `https://missionshakti.wcd.gov.in/` refused the request (403), and `https://wcd.gov.in/` did not respond, so none could be confirmed.

## Limits
District Local Committee and nodal officer contacts could not be verified for any district: the person records the contact they checked, with the date. State rules under the Act, service rules and employer policies were not checked. It makes no legal determination about any situation. A qualified person has not reviewed the workspace.
