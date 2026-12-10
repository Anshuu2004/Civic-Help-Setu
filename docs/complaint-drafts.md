# Complaint drafts: save and resume later (#2850)

Lets a signed-in user save an incomplete complaint, come back to it and submit it on purpose.

Page: `/complaint-drafts` (signed-in users only, wrapped in `ProtectedRoute`).
Logic and storage: `src/services/complaintDraftService.js`.

## Related existing code (not changed)

- `citizenDraftSyncEngine.js` (#775) and `civic-draft-sync` (#1424) sync checklists, application drafts and notes. They have no complaint type and no submit step, so this feature does not extend them.
- `grievanceService.js` files the ticket. Submitting a draft calls `grievanceService.submitGrievance`, so a submitted complaint appears in the same local ticket list as one filed from a service page.
- `draftRetentionPolicyService.js` uses a 90 day window for grievance drafts. Drafts here expire after the same 90 days.

## Workflow

1. Fill in any part of the form and choose **Save draft**. Saving is lenient: a half-written complaint is fine. A blank form is refused.
2. Come back later. **Your drafts** lists each draft with the date saved, days left before removal and what is still needed. **Resume** loads it back into the form.
3. When it is complete, choose **Submit complaint** and confirm. Only then is anything filed. A complaint needs a category, a location and a description of at least 20 characters.
4. A submitted complaint is read-only, shows its tracking ID and cannot be edited or deleted here.

States: loading, empty list, error with **Try again** (for unreadable saved data), field-level messages, and a confirm step before submitting or deleting.

## Data model

Each draft: `id`, `ownerId`, `status` (`draft` or `submitted`), `subject`, `category`, `urgency`, `location`, `noticedOn`, `description`, `version`, `createdAt`, `updatedAt`, `expiresAt`, `ticketId`, `audit`.

Stored in `localStorage` under `civicbridge_complaint_drafts_v1`. Name and contact details are not stored in drafts.

## Permissions and privacy

- Every function needs the signed-in user's id and only reads or changes that user's drafts. Another user, including an admin, gets "not found". There is no admin tool that reads drafts, so there are no admin actions to authorize or record.
- Typed text is screened with `piiLeakageGuardService` (Aadhaar, PAN, phone, voter ID, passport, personal email, secret-like tokens). A draft containing these is refused with a message naming the kind of data, never echoing it.
- Saves carry a `version`; a save or submit from a stale tab is refused (`ERR_CONFLICT`).
- At most 20 open drafts per user. Expired drafts are removed when the list loads.
- Audit: each draft keeps its last 30 events (created, saved, submitted) with timestamps; submitting records the ticket ID. If filing fails, the draft stays a draft.

## Limits

- Drafts are device-local. They are not synced to a server and anyone with access to the browser profile can read them. Sign-in only separates accounts on the same device.
- Submitting files a local ticket through `grievanceService`; it does not send the complaint to an external department.
- Submitted records are kept in the list and are not expired automatically.

## Tests

```bash
npx vitest run src/services/complaintDraftService.test.js src/pages/ComplaintDraftsPage.test.jsx
```
