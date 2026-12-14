# Test Cases: Interviewer and Panel Management

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| INT-01 | F | Add interviewer | Admin | Fill form and save | Interviewer created | P1 | Pass |
| INT-02 | V | Required fields enforced | None | Submit empty | Errors shown | P1 | Pass |
| INT-03 | V | Employee ID unique | Interviewer exists | Add same employee ID | Rejected | P1 | Pass |
| INT-04 | V | Email format validated | None | Invalid email | Rejected | P2 | Pass |
| INT-05 | F | Edit interviewer | Interviewer exists | Change designation | Saved; audit log | P1 | Pass |
| INT-06 | F | Deactivate interviewer | Active interviewer | Deactivate | Status Inactive | P1 | Pass |
| INT-07 | F | Inactive cannot be assigned | Inactive interviewer | Try to assign to new interview | Not available / rejected | P1 | Pass |
| INT-08 | E | Deactivate with future interviews | Interviewer has upcoming interviews | Deactivate | Warning shown listing affected interviews | P2 | Pass |
| INT-09 | F | Reactivate interviewer | Inactive | Activate | Available again | P2 | Pass |
| INT-10 | F | Skills/expertise saved and filterable | Several interviewers | Filter by skill | Correct list | P2 | Pass |
| INT-11 | F | Search and filter list | Many interviewers | Search by name, department | Correct | P1 | Pass |
| INT-12 | F | Availability view | Bookings exist | Open availability | Correct free/busy slots | P1 | Pass |
| INT-13 | F | Upcoming interviews | Future interviews | Open tab | Only that person's upcoming interviews (interviewer and panel roles) | P1 | Pass |
| INT-14 | F | Completed history | Completed interviews | Open tab | Only completed ones | P1 | Pass |
| INT-15 | F | Multiple panel members assignable | 3 interviewers | Assign to an interview | All stored | P1 | Pass |
| INT-16 | S | Only Admin and TA manage interviewers | Reception, Interviewer | Call create/edit API | 403 | P1 | Pass |
| INT-17 | S | Interviewer sees own data only | Interviewer logged in | Open another interviewer's schedule | 403 | P1 | Pass |
| INT-18 | F | Link to user account | User exists | Link and log in | Interviewer sees assigned interviews | P2 | Pass |
