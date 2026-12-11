# Environmental clearance public hearing and EIA document reader (#3185)

Route: `/learn/workspaces/eia-public-hearing-reader`. Definition: `src/data/recordWorkspaces/eia-public-hearing-reader.js`. Tests: `src/data/recordWorkspaceTests/eia-public-hearing-reader.test.jsx`.

## No generated summaries
The workspace never writes a summary. Each extract says how it was taken: copied exactly, typed from a scanned page, or the person's own summary. A summary is always labelled as such and points back to the original page, which decides.

## Records
- **Document version**: hearing notice, draft EIA report, executive summary, management plan, final EIA, corrigendum or addendum, hearing minutes, terms of reference letter, clearance letter or other; title, the version label used to cite it, issue date, who published it (proponent, consultant, State pollution control board, ministry or State authority), whether the pages are scanned, number of pages, language and when it was last looked at online.
- **Extract with page citation**: the document it comes from, what it is about (project, proponent, location, hearing date and venue, authority, comment procedure and deadline, stated impact or mitigation), page, the original words, a date where it gives one, who says it (applicant, consultant, authority, the public, unclear), how it was taken, and whether a second person checked it against the page.
- **Question to prepare**, with the document and page, and a private note. A question-preparation worksheet is shown on the page.

## What it works out
- Page citations: extracts without a page, with an unreadable page number, or citing a page after the last page are flagged; extracts citing a document not in the list are a gap.
- Extraction confidence: text typed from a scan and not yet checked by a second person is noted; a person's own summary is noted with "the original page decides".
- Speakers: counts of applicant claims, consultant findings and authority decisions; an "authority decision" taken from a document published by the proponent or consultant is flagged, to be found in the authority's own document.
- Amended notices: for the hearing date and the comment deadline, the value in the latest issued document is used and the history is shown with pages; when issue dates cannot tell which is latest, it does not pick. Days until the hearing (and from the notice to the hearing), days left for comments with a warning in the last two days. Corrigenda are noted and the chronology lists document versions in date order.
- The hearing notice items not yet extracted with a page, and documents last looked at online more than 180 days ago (the workspace's own choice).

## Sources (checked 2026-12-11)
- PARIVESH (`https://parivesh.nic.in/`): clearance proposals and documents.
- Ministry of Environment, Forest and Climate Change (`https://moef.gov.in/`): the EIA Notification, 2006 and amendments.
- India Code (`https://indiacode.gov.in/`): the Environment (Protection) Act, 1986.
- National Green Tribunal (`https://greentribunal.gov.in/`): appeals against clearance orders.
- Left out: `cpcb.nic.in` failed with a certificate error.

## Limits
The workspace cannot read PDFs or scans; extracts are typed by the person. Hearing notice periods, comment procedures, exemptions, sector rules, State practice and appeal time limits were not checked. A qualified person has not reviewed the workspace.
