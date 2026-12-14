# Dashboard, Section 2: Candidate Entry and Exit Tracking (Knowledge Base)

## Purpose
Monitor candidates visiting the office, with timing for each stage.

## Columns
Candidate Name, Candidate ID, Contact Number, Position, Scheduled Interview Time, Actual Entry Time, Interview Start Time, Interview End Time, Actual Exit Time, Total Waiting Time, Total Interview Duration, Candidate Status, Added By, Action.

## Four timestamps
1. Candidate Entry Time: enters the office.
2. Interview Start Time: interview actually begins.
3. Interview End Time: interview finishes.
4. Candidate Exit Time: leaves the office.

## Functional requirements
- Current date and time captured automatically when an authorized user records an event.
- Admin can correct timestamps; every correction recorded in audit history (who, old/new value, reason, when).
- Calculate waiting time, interview duration and total time in office automatically.
- Highlight candidates waiting more than 15 minutes (threshold configurable).
- Filter by date, candidate, position, status.

## Candidate statuses (8)
Expected, Arrived, Waiting, In Progress, Completed, Checked Out, No Show, Cancelled.

## Business rules
- Entry and exit belong to the visit; interview start/end belong to each interview round.
- Waiting time = first interview start - entry. Duration = end - start. Time in office = exit - entry.
- "Waiting" is set automatically when a checked-in candidate's scheduled time passes before the interview starts.
- "No Show" can be set by hand and is applied automatically after the grace period.
- Only Admin can correct timestamps.
- Events must follow order (entry before start before end before exit).

## Who records events
Reception (check-in/out), TA (arrival/departure, progress), Interviewer (progress where authorized), Admin (all + corrections).

## As built
- One visit per candidate per day. Visits for a date are created automatically (status Expected) for every candidate with an interview that day.
- Statuses are evaluated whenever the list is read: Arrived becomes Waiting once the scheduled time has passed; Expected becomes No Show after the grace period (setting `no_show_grace_minutes`, default 30), which also marks the candidate's scheduled interviews No Show; a visit whose interviews are all cancelled is Cancelled.
- Waiting time = entry to the first interview start (counts up live until then). Interview duration = sum of completed rounds. Time in office = exit minus entry. Highlight only when waiting is more than the threshold and no interview has started.
- Transitions: check-in from Expected or No Show (a late arrival restores the interviews); start from Arrived, Waiting or Completed (next round); end from In Progress; check-out from Arrived, Waiting or Completed, never while In Progress; mark No Show only from Expected.
- Who: check-in, check-out, No Show: Admin, TA, Reception. Start and end: Admin, TA and the assigned interviewer or panel member. Corrections: Admin. History: Admin and TA. Interviewers see only their own candidates and no contact numbers.
- Corrections keep the order entry <= start < end <= exit, cannot be in the future, need a reason (3 to 500 characters) and are audited with old and new values.
