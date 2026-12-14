# Test Cases: Dashboard - Interview Scheduling

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

Notes: Seed test data: interviews today in every status, plus past and future ones.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| DSH1-01 | F | Today's Interviews card | Interviews today and other days | Open dashboard | Count equals interviews scheduled for today only | P1 | Passed (automated + browser) |
| DSH1-02 | F | Upcoming Interviews card | Future interviews exist | Open dashboard | Count equals future scheduled interviews | P1 | Passed (automated + browser) |
| DSH1-03 | F | Completed card | Completed interviews exist | Open dashboard | Count matches completed | P1 | Passed (automated + browser) |
| DSH1-04 | F | In Progress card | One interview started, not ended | Open dashboard | Count is 1 | P1 | Passed (automated + browser) |
| DSH1-05 | F | Candidates Arrived card | Some candidates checked in | Open dashboard | Count matches arrived candidates | P1 | Passed (automated + browser) |
| DSH1-06 | F | Candidates Yet to Arrive card | Expected candidates not checked in | Open dashboard | Count matches | P1 | Passed (automated + browser) |
| DSH1-07 | F | Cancelled card | A cancelled interview exists | Open dashboard | Count matches | P2 | Passed (automated + browser) |
| DSH1-08 | F | No-Show card | A no-show exists | Open dashboard | Count matches | P2 | Passed (automated + browser) |
| DSH1-09 | F | Cards update after an action | Dashboard open | Cancel an interview, refresh | Cancelled up, Today's/Upcoming adjusted | P1 | Passed (automated + browser) |
| DSH1-10 | F | Today's table shows all 13 columns | Interview today | Open dashboard | All columns present with correct data | P1 | Passed (automated + browser) |
| DSH1-11 | F | Panel members shown | Interview with 3 panel members | View row | All panel names displayed | P2 | Passed (automated + browser) |
| DSH1-12 | F | Search by candidate name or ID | Multiple rows | Search a name | Only matching rows | P1 | Passed (automated + browser) |
| DSH1-13 | F | Filter by status, department, interviewer, mode | Mixed data | Apply each filter | Rows narrow correctly; filters combine | P2 | Passed (automated + browser) |
| DSH1-14 | U | Status badges | Rows in each status | View table | Distinct colours and labels per status | P2 | Passed (browser) |
| DSH1-15 | F | View candidate details | Row exists | Click candidate | Details shown (permitted fields only) | P1 | Passed (automated + browser) |
| DSH1-16 | F | Schedule New Interview button | TA logged in | Click button | Opens scheduling form | P1 | Passed (module 04, browser) |
| DSH1-17 | F | Reschedule from dashboard | Scheduled interview | Reschedule to a new time | Row updates; history saved | P1 | Passed (module 04, browser) |
| DSH1-18 | V | Cancel requires reason | Scheduled interview | Cancel with empty reason | Blocked with validation message | P1 | Passed (automated + browser) |
| DSH1-19 | F | Cancel with reason | Scheduled interview | Cancel with reason | Status Cancelled; reason stored | P1 | Passed (automated + browser) |
| DSH1-20 | S | Interviewer sees only own interviews | Interviewer logged in | Open dashboard | Only assigned interviews and counts for them | P1 | Passed (automated + browser) |
| DSH1-21 | S | Reception cannot cancel or reschedule | Reception logged in | Look for actions / call API | Actions hidden; API returns 403 | P1 | Passed (automated + browser) |
| DSH1-22 | E | No interviews today | None scheduled today | Open dashboard | Zero cards and friendly empty state | P3 | Passed (automated + browser) |
| DSH1-23 | U | Dashboard on mobile | None | Open at 375px width | Cards stack, table scrolls | P3 | Passed (browser at a real 375x812 viewport: no page overflow) |


