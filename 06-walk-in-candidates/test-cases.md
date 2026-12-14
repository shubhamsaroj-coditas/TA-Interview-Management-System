# Test Cases: Walk-In Candidates

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| WLK-01 | F | Admin adds walk-in with new candidate | Admin logged in | Fill walk-in form and save | Candidate created with new ID; arrival time set automatically | P1 | Pass |
| WLK-02 | F | Initial status Arrived | Walk-in saved | View record | Status Arrived | P1 | Pass |
| WLK-03 | F | Appears in Entry/Exit dashboard immediately | Walk-in saved | Open tracking dashboard | Row present with entry time | P1 | Pass |
| WLK-04 | F | Existing candidate reused by email | Candidate exists | Walk-in with same email | No new candidate; existing ID used | P1 | Pass |
| WLK-05 | F | Existing candidate reused by mobile | Candidate exists | Walk-in with same mobile | Existing ID used | P1 | Pass |
| WLK-06 | V | Arrival time cannot be edited on form | None | Check form | Field read-only / server-generated | P1 | Pass |
| WLK-07 | V | Required fields enforced | None | Submit empty | Errors shown | P1 | Pass |
| WLK-08 | F | Interviewer and panel conflict checked | Interviewer busy now | Walk-in with that interviewer | Conflict reported | P1 | Pass |
| WLK-09 | F | Walk-in without interviewer | None | Save without interviewer | Allowed; TA can schedule later | P2 | Pass |
| WLK-10 | F | TA schedules after arrival | Walk-in exists | TA opens schedule form from walk-in | Interview created and linked | P1 | Pass |
| WLK-11 | F | Walk-in flag stored | Walk-in saved | Check reports | Counted as walk-in | P1 | Pass |
| WLK-12 | S | Reception blocked when setting off | Setting: Reception walk-ins off | Reception tries to add | Button hidden; API 403 | P1 | Pass |
| WLK-13 | F | Reception allowed when setting on | Setting on | Reception adds walk-in | Success | P1 | Pass |
| WLK-14 | S | TA and Interviewer cannot add walk-in | Each role | Call API | 403 | P2 | Pass |
| WLK-15 | F | Notification to TA on arrival | Walk-in saved | Check TA notifications | Arrival notification present | P2 | Pass (automated: NTF-06 in notifications.test.ts) |
| WLK-16 | F | Walk-in report lists walk-ins | Several walk-ins | Open report | Only walk-ins in date range | P1 | Pass (the walk-in list API and page, with date range and search; the full report is module 09) |
| WLK-17 | E | Candidate already checked in today | Same candidate has visit today | Add walk-in | No second visit created; user informed | P2 | Pass |
