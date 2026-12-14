# Tasks: Interview Scheduling

Status: built. Backend 131 tests (scheduling: 27) and frontend 40 tests pass; checked in the browser (candidate prefill, availability hint, conflict, reschedule with history, calendar).

- [x] Design interview, panel member and schedule history data (tables existed from the foundation)
- [x] Define conflict rules (interviewer and each panel member, overlap by duration; the candidate too). Back-to-back allowed; Cancelled and Completed interviews free the slot
- [x] API: create interview: `POST /api/interviews`
- [x] API: availability check: `GET /api/interviews/availability?interviewerId&date` (busy slots and free gaps inside 09:00-19:00 local)
- [x] API: reschedule with reason and history: `POST /api/interviews/:id/reschedule`
- [x] API: cancel with reason (from module 02)
- [x] API: list/search/filter interviews (paginated): `GET /api/interviews`
- [x] API: calendar data: `GET /api/interviews/calendar?from&to` (day, week and month are just different ranges)
- [x] Scheduling form UI with validation (online/offline conditional fields)
- [x] Candidate lookup and prefill: `GET /api/lookups/candidates?q` (Admin, TA)
- [x] Interviewer and multi-select panel pickers (active interviewers only; the lead is removed from the panel options)
- [x] Conflict warning/error display (availability hint while choosing, banner on save)
- [x] Reschedule and cancel dialogs
- [x] Reschedule history view (in the interview details dialog)
- [x] Calendar UI with daily, weekly, monthly views, plus a list view
- [x] Trigger notifications (done in module 10: scheduled, assigned, rescheduled, cancelled)
- [x] Audit logs for changes (CREATE, RESCHEDULE; cancel from module 02)
- [x] Tests: conflict detection, reschedule history, cancel, permissions

Notes
- Candidates are created by module 05. Until it exists, the candidate picker lists only candidates that already exist (demo data provides some).
- Not re-checked in the browser after the last change: conflict errors now appear in the banner at the top of the form instead of under the field (covered by the code path, not by a test).
- Not checked at 375px.
