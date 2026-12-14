# Test Cases: Interview Scheduling

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

Notes: Conflict rule: two time ranges overlap when start1 < end2 and start2 < end1. Back-to-back (end = start) is not a conflict.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| SCH-01 | F | Schedule interview for existing candidate | Candidate, interviewer exist | Fill form and save | Interview created with status Scheduled | P1 | Passed (automated + browser) |
| SCH-02 | F | Candidate details prefill | Candidate exists | Select candidate | Name, email, phone, position prefilled | P2 | Passed (automated + browser) |
| SCH-03 | V | Required fields enforced | None | Submit empty form | Inline errors for required fields | P1 | Passed (automated + browser) |
| SCH-04 | V | Date in the past blocked | None | Choose past date/time | Rejected | P1 | Passed (automated) |
| SCH-05 | V | Duration must be positive | None | Enter 0 or negative duration | Rejected | P2 | Passed (automated) |
| SCH-06 | F | Multiple panel members | 3 interviewers | Select 3 panel members | All saved and shown | P1 | Passed (automated) |
| SCH-07 | V | Interviewer cannot also be panel member | None | Add same person as interviewer and panel | Rejected | P2 | Passed (automated) |
| SCH-08 | F | Online mode needs meeting link | Mode Online | Save without link | Validation error | P1 | Passed (automated) |
| SCH-09 | F | Offline mode needs room | Mode Offline | Save without room | Validation error | P1 | Passed (automated) |
| SCH-10 | F | Interviewer conflict detected | Interviewer booked 10:00-11:00 | Schedule 10:30 for same interviewer | Rejected with conflict message | P1 | Passed (automated + browser) |
| SCH-11 | F | Panel member conflict detected | Panel member booked 10:00-11:00 | Add them to 10:30 interview | Rejected naming the person | P1 | Passed (automated) |
| SCH-12 | E | Back-to-back is allowed | Interviewer booked 10:00-11:00 | Schedule 11:00 | Accepted | P1 | Passed (automated) |
| SCH-13 | E | Interviewer as panel elsewhere conflicts | Interviewer is panel in 10:00-11:00 | Schedule as interviewer 10:30 | Rejected | P1 | Passed (automated) |
| SCH-14 | S | Admin cannot override conflict | Admin logged in | Schedule overlapping interview | Still rejected | P1 | Passed (automated) |
| SCH-15 | F | Availability check | Mixed bookings | Open availability for a date | Free and busy slots shown correctly | P1 | Passed (automated) |
| SCH-16 | V | Inactive interviewer not selectable | Inactive interviewer | Open pickers / call API | Not listed; API rejects | P1 | Passed (automated) |
| SCH-17 | F | Multiple rounds per candidate | Candidate exists | Schedule round 1 and round 2 | Both linked to candidate | P1 | Passed (automated) |
| SCH-18 | F | Reschedule keeps same record | Scheduled interview | Change time with reason | Same id; new time | P1 | Passed (automated + browser) |
| SCH-19 | F | Reschedule history stored | Interview rescheduled twice | Open history | Two entries with old/new time, reason, who, when | P1 | Passed (automated + browser) |
| SCH-20 | F | Reschedule conflict check | Target slot busy | Reschedule into busy slot | Rejected | P1 | Passed (automated + browser) |
| SCH-21 | F | Cancel with reason | Scheduled interview | Cancel with reason | Status Cancelled; reason saved; slot freed | P1 | Passed (automated) |
| SCH-22 | E | Cancelled slot can be reused | Interview cancelled | Schedule new interview same slot | Accepted | P2 | Passed (automated) |
| SCH-23 | V | Cannot reschedule completed or cancelled | Completed interview | Reschedule | Rejected | P2 | Passed (automated) |
| SCH-24 | F | Calendar day view | Interviews exist | Open day view | Interviews at correct times | P1 | Passed (automated) |
| SCH-25 | F | Calendar week and month views | Interviews exist | Switch views | Correct interviews per view; navigation works | P1 | Passed (automated) |
| SCH-26 | S | TA and Admin can schedule | Each role | Schedule | Allowed | P1 | Passed (automated) |
| SCH-27 | S | Reception and Interviewer cannot schedule | Each role | Call schedule API | 403 | P1 | Passed (automated) |
| SCH-28 | F | Notifications raised | Interview created and rescheduled | Check recipients | TA, interviewer and panel notified | P2 | Pass (automated: NTF-01 to NTF-04 in notifications.test.ts) |
| SCH-29 | F | Audit log written | Any change | Check audit log | Entries present | P2 | Passed (automated) |

