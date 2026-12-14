# Test Cases: Interview Feedback

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

Notes: rating scale 1-5 (confirmed). Decided: interviewers see only their own feedback.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| FDB-01 | F | Interviewer submits feedback | Interview completed, interviewer assigned | Fill all fields and submit | Saved with timestamp | P1 | Pass |
| FDB-02 | F | Panel member submits feedback | Panel member of interview | Submit | Saved separately from interviewer's | P1 | Pass |
| FDB-03 | S | Non-assigned interviewer cannot submit | Interviewer not on interview | Submit via API | 403 | P1 | Pass |
| FDB-04 | V | One feedback per person per interview | Feedback exists | Submit again | Rejected (or edit flow if allowed) | P1 | Pass |
| FDB-05 | V | Ratings within range | None | Enter 0 and 6 | Rejected | P1 | Pass |
| FDB-06 | V | Required fields enforced | None | Submit without recommendation | Rejected | P1 | Pass |
| FDB-07 | F | Recommendation options | None | Open dropdown | Selected, Rejected, On Hold, Next Round | P1 | Pass |
| FDB-08 | F | Feedback separate per round | Two rounds | View candidate feedback | Grouped by round | P1 | Pass |
| FDB-09 | F | Submission timestamp shown | Feedback saved | View feedback | Timestamp present and in configured timezone | P1 | Pass |
| FDB-10 | E | Feedback before interview completed | Interview not completed | Submit | Rejected or allowed per decision; documented | P2 | Pass |
| FDB-11 | S | Admin views all feedback | Admin | Open feedback | All visible | P1 | Pass |
| FDB-12 | S | TA views feedback | TA | Open feedback | Visible | P1 | Pass |
| FDB-13 | S | Reception cannot view feedback | Reception | Call feedback API | 403; no data returned | P1 | Pass |
| FDB-14 | S | Interviewer sees only own feedback | Two panelists submitted feedback on same interview | Panelist A opens feedback | Only A's feedback returned; B's absent in UI and API | P1 | Pass |
| FDB-15 | S | Interviewer cannot see other interviews' feedback | Interviewer | Open feedback of an interview they were not on | 403 | P1 | Pass |
| FDB-17 | U | Feedback form usability | None | Fill on mobile | Usable; validation messages clear | P3 | Pass (checked at a real 375x812 viewport) |
| FDB-16 | S | Interviewer sees own feedback after submit | Feedback submitted | Open My Feedback | Own submitted feedback visible with timestamp | P1 | Pass |
