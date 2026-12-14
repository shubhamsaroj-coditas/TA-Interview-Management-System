# Test Cases: Notifications

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| NTF-01 | F | TA notified on schedule | Interview scheduled | Check TA notifications | One notification with link to interview | P1 | Pass |
| NTF-02 | F | Interviewer notified on assignment | Interviewer assigned | Check their notifications | Notification received | P1 | Pass |
| NTF-03 | F | Panel members notified | Panel assigned | Check each | All notified | P2 | Pass |
| NTF-04 | F | Reschedule notification | Interview rescheduled | Check interviewer, panel, TA | Everyone relevant notified with new time | P1 | Pass |
| NTF-05 | F | Cancel notification | Interview cancelled | Check recipients | Notified with reason | P1 | Pass |
| NTF-06 | F | Arrival notification to TA | Candidate checks in | Check TA | Notification received | P1 | Pass |
| NTF-07 | F | Waiting over 15 minutes alert | Candidate waiting 16 min | Wait for job | Alert raised once, not repeated every cycle | P1 | Pass |
| NTF-08 | F | Unread badge count | 3 unread | Open app | Badge shows 3 | P1 | Pass |
| NTF-09 | F | Mark as read | Unread exists | Click notification | Marked read; badge decrements; opens linked page | P1 | Pass |
| NTF-10 | F | Mark all as read | Several unread | Click mark all | Badge 0 | P2 | Pass |
| NTF-11 | F | Periodic refresh | App open | Create event elsewhere | New notification appears without reload | P1 | Pass |
| NTF-12 | S | Users see only their own | Two users | Call list API | Only own notifications | P1 | Pass |
| NTF-13 | S | Cannot mark others' notifications | Another user's id | Call mark-read API | 403/404 | P1 | Pass |
| NTF-14 | F | Channel abstraction | None | Review design / add a test channel | New channel receives events without changing event code | P2 | Pass |
| NTF-15 | E | Inactive user not notified | Deactivated user | Trigger event | No notification created | P3 | Pass |
