# Test Cases: Dashboard - Entry and Exit Tracking

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

Notes: Times below use an example visit: scheduled 10:00, entry 09:55, start 10:20, end 11:05, exit 11:10.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| TRK-01 | F | Check-in records entry time | Expected candidate | Reception clicks Check-in | Entry time = current server time; status Arrived | P1 | Passed (automated + browser) |
| TRK-02 | F | Timestamp is server-generated | Candidate expected | Try to send a custom time with check-in | Custom value ignored; server time used | P1 | Passed (automated + browser) |
| TRK-03 | F | Waiting status set automatically | Checked in, scheduled time passed, interview not started | Wait / run status job | Status becomes Waiting | P1 | Passed (automated) |
| TRK-04 | F | Start interview | Candidate Arrived or Waiting | Start interview | Start time recorded; status In Progress | P1 | Passed (automated) |
| TRK-05 | F | End interview | Interview In Progress | End interview | End time recorded; status Completed | P1 | Passed (automated) |
| TRK-06 | F | Check-out | Interview Completed | Check-out | Exit time recorded; status Checked Out | P1 | Passed (automated) |
| TRK-07 | F | Waiting time calculation | Entry 09:55 and first start 10:20 | View row | Waiting time shows 25 min | P1 | Passed (automated) |
| TRK-08 | F | Interview duration calculation | Start 10:20, end 11:05 | View row | Duration 45 min | P1 | Passed (automated) |
| TRK-09 | F | Total time in office | Entry 09:55, exit 11:10 | View row | 1 h 15 min | P1 | Passed (automated) |
| TRK-10 | F | Waiting over 15 minutes highlighted | Waiting 16 min | View table | Row highlighted | P1 | Passed (automated) |
| TRK-11 | E | Waiting exactly 15 minutes | Waiting 15 min | View table | Not highlighted (only more than 15) | P2 | Passed (automated) |
| TRK-12 | F | Highlight threshold follows setting | Threshold changed to 10 | View table | Rows over 10 min highlighted | P2 | Passed (automated) |
| TRK-13 | V | Event order enforced | Candidate Expected | Try Start before Check-in | Rejected with message | P1 | Passed (automated + browser) |
| TRK-14 | V | No duplicate check-in | Already checked in | Check in again | Rejected or ignored; entry unchanged | P1 | Passed (automated + browser) |
| TRK-15 | V | Exit before end blocked | Interview In Progress | Check-out | Rejected | P2 | Passed (automated) |
| TRK-16 | F | Multiple rounds in one visit | Two rounds same day | Run round 1 then round 2 | Each round has own start/end; one entry and one exit | P1 | Passed (automated) |
| TRK-17 | F | Admin corrects timestamp | Existing times | Admin edits entry time with reason | Time updated; durations recalculated | P1 | Passed (automated + browser) |
| TRK-18 | V | Correction needs reason | Admin editing | Save without reason | Blocked | P1 | Passed (automated) |
| TRK-19 | F | Audit history for correction | Correction made | Open audit history | Shows who, field, old and new value, reason, time | P1 | Passed (automated) |
| TRK-20 | V | Correction keeps order valid | Entry 09:55, start 10:20 | Admin sets entry after start | Rejected | P1 | Passed (automated) |
| TRK-21 | S | Non-admin cannot correct | TA, Reception, Interviewer | Call correction API | 403 | P1 | Passed (automated + browser) |
| TRK-22 | F | No Show manual | Expected candidate | Mark No Show | Status No Show | P1 | Passed (automated) |
| TRK-23 | F | No Show automatic after grace period | Grace period set | Pass grace period without arrival | Status No Show | P2 | Passed (automated) |
| TRK-24 | F | Cancelled interview updates visit status | Interview cancelled | View row | Status Cancelled | P2 | Passed (automated) |
| TRK-25 | F | Filter by date, candidate, position, status | Mixed data | Apply filters | Correct rows | P1 | Passed (automated) |
| TRK-26 | F | Added By shown | Check-in by Reception user | View row | Added By shows that user | P2 | Passed (automated + browser) |
| TRK-27 | S | Interviewer can only update progress where authorized | Interviewer not assigned | Start someone else's interview | 403 | P1 | Passed (automated) |

