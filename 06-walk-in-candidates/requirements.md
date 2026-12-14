# Walk-In Candidate Management (Knowledge Base)

## Purpose
Register candidates who arrive without a scheduled interview.

## Form fields
Candidate Name, Email, Contact Number, Position, Department, Interviewer, Panel Members, Interview Round, Arrival Time (automatically captured), Additional Notes.

## Functional requirements
- "Add Walk-In Candidate" button.
- Check for an existing candidate before creating a new one; generate Candidate ID only if new.
- Register arrival time automatically; initial status Arrived.
- Candidate appears immediately in the Entry and Exit Tracking dashboard.
- TA can schedule an interview after arrival.
- Separate Walk-In Candidate report.

## Business rules
- Admin can always add walk-ins; Reception only when the setting allows it.
- Existing candidate matched by email or mobile; reuse the record.
- Walk-in flag stored on the visit/interview for reporting.
- Interviewer/panel on the form must be conflict-checked when an interview is created.

## As built

- **Who can add:** Admin always; Reception only while the setting `reception_can_add_walkins` is on (read on every request, so turning it off takes effect at once). TA and Interviewers never. The page asks `GET /api/walk-ins/permission` to show or hide the button; `POST /api/walk-ins` enforces the same rule with 403. The setting is changed on the Settings screen (module 11), Admin only.
- **Registering** (`POST /api/walk-ins`, all or nothing):
  1. Look for an existing candidate by email or normalized mobile. If found it is reused and no ID is generated. If the email and the mobile belong to two different people, the request is refused (409) and names both.
  2. Otherwise a candidate is created (source "Walk-in").
  3. The arrival time is the server clock; the form has no such field and any value sent is ignored. The visit starts as Arrived with the walk-in flag set.
  4. If the candidate already has a visit today: already checked in means 409 and no second visit; expected but not yet checked in means that visit is checked in (reported as `wasExpected`).
  5. If an interviewer is chosen (panel optional, round defaults to "Walk-in Round"), a one-hour in-person round is booked starting at the next 5-minute mark at least 5 minutes ahead, through the normal scheduling checks. A busy interviewer or panel member rejects the whole registration and nothing is saved. The interview also carries the walk-in flag.
  6. Audit entry `WALK_IN`.
- **Existing-candidate prompt:** while typing, the form calls `GET /api/walk-ins/match` and shows who will be reused. It returns only name, ID and position, and only to users who may add walk-ins.
- **List:** `GET /api/walk-ins` (Admin, TA, Reception): date range (default today), search by name, ID or mobile, sort, pagination. The new arrival also shows at once in Entry and Exit tracking.
- **TA after arrival:** a walk-in with no interview shows "Schedule interview", which opens the normal scheduling form with the candidate filled in.
- **Added later:** the arrival notification to TA (module 10) and the Walk-In report with charts and export (module 09) are both built.

