# Tasks: Dashboard - Entry and Exit Tracking

Status: built. Backend 104 tests (tracking: 21) and frontend 32 tests pass; checked in the browser (Reception check-in, Admin correction and validation).

- [x] Design attendance (visit) data and link to interview rounds: one visit per candidate per day (`candidate_attendance`); round start/end live on `interviews.actual_start/actual_end`
- [x] Define status transition rules and event-order validation (see requirements.md, "As built")
- [x] API: record Check-in (entry): `POST /api/tracking/:visitId/check-in`
- [x] API: record Interview Start: `POST /api/tracking/:visitId/start` `{interviewId}`
- [x] API: record Interview End: `POST /api/tracking/:visitId/end` `{interviewId}`
- [x] API: record Check-out (exit): `POST /api/tracking/:visitId/check-out`
- [x] Server-side automatic timestamp capture (request bodies carry no time)
- [x] Waiting time, interview duration, total time in office calculations
- [x] Automatic "Waiting" status and "No Show" after grace period (evaluated on every read, no background job); manual No Show: `POST .../no-show`
- [x] Admin-only timestamp correction with required reason: `PATCH /api/tracking/:visitId/times`
- [x] Audit history storage and viewer for corrections: `GET /api/tracking/:visitId/history` (Admin and TA)
- [x] Tracking table UI (14 columns) with action menu per status and role
- [x] Highlight waiting > threshold (setting `waiting_threshold_minutes`)
- [x] Filters: date, candidate, position, status
- [x] Live refresh of waiting times (30 s, silent)
- [x] Notify TA on arrival and long waits (done in module 10)
- [x] Tests: calculations, status transitions, correction permissions, audit entries (backend/tests/tracking.test.ts, entry-exit.component.spec.ts)

Note: walk-in visits (is_walk_in) are created by module 06; the table already shows a Walk-in tag for them.
