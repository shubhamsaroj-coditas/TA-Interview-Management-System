# Candidate Management Module (Knowledge Base)

## Fields
Candidate ID (auto-generated), Full Name, Email, Mobile Number, Position Applied For, Department, Total Experience, Resume Attachment, Candidate Source, Created Date, Created By.

## Functional requirements
- Add, edit, view profile, search, filter candidates.
- View complete interview history; link a candidate to multiple interview rounds.
- Prevent duplicates based on email or mobile number.
- Authorized users can review potential duplicates.
- Resume upload and download with access control.

## Business rules
- Candidate ID is system-generated and unique.
- Email and mobile are unique (mobile normalized before comparison).
- Resume: restricted file types and size, validated, stored securely, access checked by role.
- Interviewers see only assigned candidates and only name, position, experience, resume (no contact details).
- Candidate personal data protected; changes audited.

## Roles
Admin and TA manage; Reception searches/views limited info; Interviewer limited view.

## As built

- **Candidate ID:** `CAN-<year>-<5 digits>`, for example `CAN-2026-00012`. The sequence continues within the year and is generated on the server.
- **Duplicates:**
  - Email (case-insensitive) or normalized mobile number already in use: the save is refused with 409, and the message names the existing candidate. This also applies when editing.
  - Possible duplicates (not blocked): same name (case and spacing ignored) or the same last seven digits of the mobile number. They show as a warning on the profile and on the "Review duplicates" screen.
  - Review decisions: "Not duplicates, keep both" (Admin and TA; the pair is not flagged again) and merge (Admin only). Merging moves interviews and visits to the kept record, keeps the other's resume if the kept one has none, deletes the other record, and writes an audit entry.
- **Resume:**
  - PDF, DOC or DOCX, up to 5 MB (`MAX_RESUME_BYTES`). The type is decided from the file content (magic bytes), and the extension must agree with it.
  - The file is sent as the raw request body (`PUT /api/candidates/:id/resume`, name in `X-File-Name`), so no multipart library is needed.
  - Stored in `UPLOAD_DIR` under a random name; the original name is kept only in the database. A new upload replaces (and deletes) the old file.
  - Download is `attachment` with `nosniff` and `no-store`, and is audited.
  - The upload folder is emptied at start-up, because the database is in memory.
- **Who sees what** (the server removes fields, the UI just shows what arrives):
  - Admin and TA: everything, including possible duplicates.
  - Reception: ID, name, mobile, position, department. No profile, no history, no resume.
  - Interviewer: only candidates with an interview of theirs; ID, name, position, experience, resume. Search cannot reach hidden fields. Other candidates return 404.
- **Audit:** create, one entry per changed field on update, resume upload/replace/download, duplicate dismissal and merge.
- **Deferred:** Reception cannot yet open a candidate profile (module 06 walk-ins will use the same search). Deleting a candidate is not offered; merge is the only removal.

