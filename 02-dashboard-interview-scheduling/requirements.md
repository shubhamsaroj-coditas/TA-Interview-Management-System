# Dashboard, Section 1: Interview Scheduling (Knowledge Base)

## Purpose
Main dashboard showing interview counts and today's schedule.

## Summary cards (8)
Today's Interviews, Upcoming Interviews, Completed Interviews, Interviews In Progress, Candidates Arrived, Candidates Yet to Arrive, Cancelled Interviews, No-Show Candidates.

## Today's Interview Schedule table
Candidate Name, Candidate ID, Contact Number, Position, Department, Interview Date, Scheduled Interview Time, Interview Round, Interviewer Name, Panel Members, Interview Mode, Interview Status, Action.

## Functional requirements
- Show all of today's interviews and upcoming interviews.
- Search and filtering.
- View candidate details.
- "Schedule New Interview" button.
- Authorized users can reschedule interviews.
- Authorized users can cancel interviews with a reason.
- Interview status shown with clear visual indicators (badges).

## Business rules
- Interview status: Scheduled, In Progress, Completed, Cancelled, No Show.
- Card figures come from real data, never hardcoded.
- Interviewers see only their assigned interviews.

## Dependencies
Interview Scheduling, Candidate Management, Entry/Exit Tracking.

## Card definitions (as built)
- Today's Interviews: every interview whose scheduled start falls on today's date in the display timezone, any status.
- Upcoming Interviews: Scheduled interviews starting after today.
- Completed, In Progress, Cancelled, No-Show: today's interviews in that status.
- Candidates Arrived: candidates with an entry time today (interviewers: only candidates who have one of their interviews).
- Candidates Yet to Arrive: distinct candidates with a Scheduled interview today and no entry today.
- Interviewers see counts and rows for interviews where they are the interviewer or a panel member; contact details are hidden from them.
- Reception sees the same dashboard as Admin and TA (read only), because arrivals are their main task.
- Cancelling is for Admin and TA only; only Scheduled interviews can be cancelled; a reason of 3 to 500 characters is required and audited.
- "Schedule New Interview" and "Reschedule" arrive with module 04.
