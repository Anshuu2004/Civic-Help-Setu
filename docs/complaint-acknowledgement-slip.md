# Complaint acknowledgement and reference slip (#2851)

## What it is
A page at `/complaint-slip` (also `/complaint-acknowledgement-slip`) that turns a submitted complaint into a one-page PDF. The slip shows only the reference number, the submission time (India time), the category and the official status URL. Nothing else from the complaint is read into the slip: only these five fields are looked at, and any other field on the input is listed by name as "not included" and never printed.

Code: `src/services/complaintAcknowledgementSlipService.js` (rules, PDF writer, settings, audit log), `src/pages/ComplaintAcknowledgementSlipWorkspace.jsx` (page). Tests: `npx vitest run src/services/complaintAcknowledgementSlipService.test.js src/pages/ComplaintAcknowledgementSlipWorkspace.test.jsx`.

## Draft, submitted and official
| State | Slip | Wording on the slip |
| --- | --- | --- |
| draft | refused (`DRAFT_NOT_ELIGIBLE`) | no slip, because a draft has no reference number |
| submitted | allowed for the owner, an officer or an admin | acknowledgement of receipt only, "not a decision and not an official status" |
| official | officer or admin only | "the department has confirmed this record" |

## Permissions
- `citizen`: only for a complaint whose `ownerId` equals their own id, and never with official status.
- `officer`, `admin`: any complaint.
- Anyone else, or no actor: refused.
- Only `admin` can change the slip settings.

## Settings (admin, validated)
Reference length (4 to 64), optional reference prefixes, allowed status-URL domain suffixes (default `.gov.in`, `.nic.in`) and the category list. Settings are validated before they are applied; an invalid change is refused and recorded. Settings and the audit log are kept in `localStorage` (`civicbridge_complaint_slip_state_v1`), corrupt or tampered stored state is ignored, and the app keeps working if storage is blocked.

## Validation
Reference: letters, digits, "-" and "/" only; a 10 or 12 digit number is refused because it looks like a phone or ID number. Time: needs a zone, not in the future (5 minute skew), not before 2000. Status URL: https only, on an allowed domain suffix (so `gov.in.evil.example` fails), no user name or password, no query key that looks like a token, key, phone, email or identity value.

## Audit log
Each slip attempt and each settings change appends `{ seq, at, action, actorRole, outcome, referenceNumber }`. It holds no names, phone numbers, descriptions or user ids. The newest 200 entries are kept.

## PDF
A small PDF 1.4 writer with no dependency: Helvetica text (ASCII only, other characters become "?"), one page, document title and language (`en-IN`), `DisplayDocTitle`, tagged structure (H1, H2, P), and the decorative rule marked as an artifact. Text is real text, not an image, so it can be selected and read by a screen reader. The same input gives the same bytes.

## Not covered
- No server API or database: the audit log and settings live in the browser. A server endpoint that issues slips from the real complaint record, and a server-side check of who owns a complaint, are still to do.
- The page takes the complaint details from a form; it is not yet linked from the complaint-submission flow.
- The PDF has not been run through a formal accessibility checker (PAC or Acrobat), and Indian-language text is not supported by the built-in font.
- The official status URL is checked for form and domain only; it is not fetched.
