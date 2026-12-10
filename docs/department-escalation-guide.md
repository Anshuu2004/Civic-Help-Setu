# Department-wise grievance escalation contact and process guide (#2852)

## What it is
A page at `/escalation-guide` (also `/department-escalation-guide`). For a chosen department it shows the escalation steps (who, and how many days to wait before the next step), the reference details to have ready for each step (a tick list with no free text, so no personal data can be typed), office hours with an open-now line in India time, and the official contact channels.

Code: `src/services/departmentEscalationGuideService.js` (records, verification, office hours, store, audit) and `src/pages/DepartmentEscalationGuideWorkspace.jsx`. Tests: `npx vitest run src/services/departmentEscalationGuideService.test.js src/pages/DepartmentEscalationGuideWorkspace.test.jsx`.

## Sample data
The two built-in departments are SAMPLE records (`synthetic: true`): invented names, invented helpline numbers, example addresses. They are labelled "Sample data - not a real contact" and their contacts are not clickable. A maintainer must replace them with researched facts from official pages; the repository does not claim any real office hours or numbers.

## Verification status (computed, never typed in)
| Status | When | Effect |
| --- | --- | --- |
| sample | built-in record | labelled, contacts not clickable |
| unverified | no official source link, or no valid date | contact channels withheld |
| stale | verified more than 120 days ago | shown with a warning to check the source |
| verified | official `.gov.in` / `.nic.in` https source and a date within 120 days | normal |

## Roles and states
- viewer (citizen): sees only published records.
- editor: saves drafts and records a verification (new source URL and date). Either action leaves the record unpublished.
- admin: also publishes and unpublishes, and can publish only a record that is currently verified.
Every action and every refusal is appended to an audit log (`seq`, time, role, action, department id, outcome; nothing else). Records and the log are kept in `localStorage` (`civicbridge_dept_escalation_guide_v1`); corrupt or invalid stored state is ignored.

## Validation
Names and labels are printable ASCII without angle brackets. Portal channels and the source link must be https on an official domain suffix. Phone and email channels are format-checked. Steps are numbered in order (1 to 8), response days 1 to 365, and the reference fields must come from a fixed list (`REFERENCE_FIELDS`), so a record cannot ask for an Aadhaar number or a password. Office hours need valid days, `HH:MM` times with open before close, and optional closed dates.

## Not covered
- No server API or database; roles are chosen in the page, so this is not real access control. A server endpoint with real authentication is still to do.
- The page has no form for editing a whole record (`saveDraft` exists in the service and is tested); the page offers verification and publishing only.
- No researched real department data is included, so nothing is "verified" out of the box. Public holidays are only handled through `closedDates`.
- No translations.
