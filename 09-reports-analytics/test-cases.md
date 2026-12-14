# Test Cases: Reports and Analytics

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

Notes: Use a fixed seed data set so expected numbers can be calculated by hand.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| RPT-01 | F | Daily Interview Report | Interviews on a day | Select date | Lists that day's interviews with correct counts | P1 | Pass |
| RPT-02 | F | Weekly Interview Report | Interviews across a week | Select week | Correct totals per day | P1 | Pass |
| RPT-03 | F | Monthly Interview Report | Interviews across a month | Select month | Correct totals | P1 | Pass |
| RPT-04 | F | Candidate Attendance Report | Visits with entry/exit | Open report | Entry, exit and totals correct | P1 | Pass |
| RPT-05 | F | No-Show Report | No-shows exist | Open report | Only no-show candidates | P1 | Pass |
| RPT-06 | F | Walk-In Report | Walk-ins exist | Open report | Only walk-ins | P1 | Pass |
| RPT-07 | F | Interviewer-Wise Report | Several interviewers | Open report | Counts per interviewer correct | P1 | Pass |
| RPT-08 | F | Department-Wise Report | Several departments | Open report | Counts per department correct | P1 | Pass |
| RPT-09 | F | Round-Wise Report | Multiple rounds | Open report | Counts per round correct | P1 | Pass |
| RPT-10 | F | Average waiting time | Known waits 10, 20, 30 | Open report | 20 min | P1 | Pass |
| RPT-11 | F | Average interview duration | Known durations 30, 60 | Open report | 45 min | P1 | Pass |
| RPT-12 | F | Total visit duration | Known visits | Open report | Correct totals | P2 | Pass |
| RPT-13 | E | Incomplete records excluded from averages | Visit without end time | Open average report | Excluded; rule shown on page | P2 | Pass |
| RPT-14 | F | Date range filter | Data across months | Apply range | Only in-range data; inclusive boundaries | P1 | Pass |
| RPT-15 | F | Department, interviewer, status filters | Mixed data | Apply each and combined | Correct | P1 | Pass |
| RPT-16 | F | Export CSV | Report shown | Export | File matches on-screen data and filters | P1 | Pass |
| RPT-17 | F | Export Excel | Report shown | Export | Valid file opens; matches data | P1 | Pass |
| RPT-18 | E | Special characters in export | Name with comma and quotes | Export CSV | Correctly escaped | P2 | Pass |
| RPT-19 | F | Charts and summaries | Data exists | Open reports | Charts render; numbers match tables | P2 | Pass |
| RPT-20 | E | Empty result | No data in range | Open report | Empty state; export gives header only | P3 | Pass |
| RPT-21 | S | Report access by role | Each role | Open reports | Admin and TA allowed; others denied or limited per design | P1 | Pass |
| RPT-22 | S | Timezone in reports | Timezone setting | View report | Dates and times in configured timezone | P2 | Pass |
