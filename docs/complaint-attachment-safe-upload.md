# Complaint attachment compression and safe upload validation (#2845)

Page: `/complaint-attachments` (alias `/safe-upload`), `src/pages/AttachmentSafeUploadWorkspace.jsx`.
Logic: `src/services/attachmentSafeUploadService.js`. Browser image encoder: `src/services/attachmentCanvasEncoder.js`.
Tests: `src/services/attachmentSafeUploadService.test.js`, `src/pages/AttachmentSafeUploadWorkspace.test.jsx`.

A resident adds photos or PDFs to a complaint. Every file is checked, cleaned and, for large photos, shrunk on the resident's device before anything is sent. The page prepares the attachment list; it does not upload files and it is not yet connected to a complaint form (see "Not done").

## What happens to each file
1. Size: empty files and files over the input limit are refused with the limit named.
2. Real type: the type is read from the first bytes (JPEG, PNG, WebP, PDF). A file whose name or declared type disagrees with its bytes is refused (`type_mismatch`), and anything else, such as a renamed program, is `unsupported_type`.
3. Metadata removal (done on the bytes, not by a flag):
   - JPEG: EXIF (camera, time, GPS), XMP, IPTC, comments, extra application blocks, the JFIF thumbnail and any bytes after the end of the image are removed. ICC colour profile and Adobe colour blocks are kept. If the photo carried a rotation, a minimal EXIF block with only the orientation is written back so the photo is not shown sideways. It contains no GPS.
   - PNG: text, EXIF and time chunks, unknown extra chunks and trailing bytes are removed. Each chunk checksum is verified; a bad checksum is a damaged file.
   - WebP: EXIF and XMP chunks are removed, the flags and the RIFF size are fixed, trailing bytes are removed.
   - PDF: the document information fields (author, creator, producer, title, subject, keywords) are blanked in place, so byte offsets and the file stay valid. See limits below.
4. PDF safety: encrypted PDFs, and PDFs with JavaScript, launch actions, embedded files, open actions, forms that submit, rich media or XFA, are refused. Names written with `#` escapes are decoded before the check.
5. Compression (images only): if the cleaned image is over the target size (default 1.5 MB) the browser decodes it (applying EXIF rotation), scales the longest edge to the policy limit (default 2048 px) and re-encodes it, trying quality 0.82 down to 0.4 until it fits. PNG photos are converted to JPEG on a white background. The result is used only if it is smaller. A canvas export carries no metadata, so the result is also clean. If the encoder fails the error is marked retryable.
6. Hash and duplicates: the SHA-256 of the cleaned file identifies it. The same picture added twice, even with different EXIF or a different name, is refused as a duplicate. Two different files with the same name get `_2`, `_3`.
7. Limits across the form: number of files and total size.

## Data model
Attachment (`complaint-attachment/1`, in memory only): `id` (`att_` plus 12 hash characters), `displayName` (sanitized, extension matches the real type), `mime`, `originalBytes`, `finalBytes`, `sha256`, `metadata` (`removed[]`, `gpsFound` true/false/null when unknown, `orientationKept`, `trailingBytesRemoved`), `compression` (`applied`, `reason`, `before`, `after`, `quality`, `width`, `height`), `warnings[]`, `reviewRequired`, `status`, `preparedAt`, `bytes`.

Manifest (what the complaint payload would carry): `schema`, `id`, `displayName`, `mime`, `bytes` (size), `sha256`, `metadataRemoved[]`, `reviewRequired`. No file bytes and no original file name or path.

Policy (`attachment-upload-policy/1`): `allowedTypes`, `maxInputBytes`, `maxOutputBytes`, `maxFiles`, `maxTotalBytes`, `maxImageEdgePx`, `targetImageBytes`, `officialSource`, `lastVerifiedAt`. The built-in values are a synthetic example; `officialSource` must name the department document the limits come from. Hard ceilings (10 files, 10 MB per file, 30 MB total, 4096 px) cannot be raised even by an administrator.

## Error codes (all with a plain message and a next step)
`empty_file`, `file_too_large`, `unsupported_type`, `type_mismatch`, `corrupt_image`, `corrupt_pdf`, `pdf_encrypted`, `pdf_active_content`, `still_too_large`, `too_many_files`, `total_too_large`, `duplicate`, `read_failed` (retryable), `encode_failed` (retryable), `forbidden`, `invalid_input`. The page shows a Try again button only for retryable errors and a Dismiss button for all.

## Moderation and administration
| Role | Can |
| --- | --- |
| citizen | add and remove their own attachments |
| moderator | approve or reject attachments flagged for review, with a written reason |
| admin | everything a moderator can, and change the limits |

Limit changes need an administrator and a reason of at least 5 characters, are validated against the hard ceilings, and are appended to a history (version, time, who, reason, old and new values). Nothing is edited in place and the history is returned as copies. An attachment is flagged for review when a PDF still holds a metadata packet this tool cannot remove. A rejected attachment is removed from the list. The roles on the page are a demonstration selector; real sign-in is not wired.

## Setup
No new dependency and no environment variable. Open `/complaint-attachments`. Run the tests with:
```bash
npx vitest run src/services/attachmentSafeUploadService.test.js
npx vitest run src/pages/AttachmentSafeUploadWorkspace.test.jsx
```

## Not done in this change
- PDF recompression: no PDF library is bundled, so PDFs are validated and cleaned but not made smaller.
- XMP metadata packets inside PDFs and document information held in compressed object streams are not removed. They are reported as a warning and routed to a moderator.
- The active-content scan of a PDF reads the file as text. Content hidden in compressed object streams is not seen. The server must still scan every file it receives.
- Metadata removal for PNG and WebP cannot tell whether GPS was present, so `gpsFound` is `null` when EXIF was dropped from those formats.
- No API route or storage: the policy, history and review log live in memory and reset on reload. Persisting them and enforcing the same limits server side, and connecting the page to the complaint submission form, are follow-up work.
- Face and licence plate blurring is not part of this change.
