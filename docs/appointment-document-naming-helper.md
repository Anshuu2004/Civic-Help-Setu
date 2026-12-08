# Appointment document naming helper

The `/appointment-prep` page uses the existing service catalogue and appointment checklist. Select a service, review its published document checklist and source/last-verified date, then select a local PDF, JPG or PNG (up to 10 MB) and match it to a checklist item. The helper offers a renamed copy such as `service_name_document_type.pdf` for download. The original is not changed.

Files are processed in the browser only. They are not sent to Civic Help Setu, retained in browser storage, or included in diagnostics. Only the pre-existing checklist ticks and copy/photo choices are saved using `civic_appointment_prep`; existing records remain readable. File selection is cleared when the service changes or the page reloads.

The helper does not upload files to a government portal. Users must visit the official portal themselves and check its current file format, size, and naming rules. Those portal rules are unknown unless the linked official service source publishes them; a suggested filename is not an official requirement. The source and catalogue last-verified date are displayed alongside the checklist, with missing source/date shown as unknown.

No account authorization or server upload endpoint applies because file bytes never leave the browser. Client validation checks extension, MIME type when supplied, non-empty content, and the 10 MB limit. The same validation function is covered by unit tests and runs before a renamed download is offered. No configuration or migration is needed.

If local checklist storage cannot be read or written, the existing page shows an error and retry action. If a selected file is rejected, the inline alert explains why so the user can choose another file.
