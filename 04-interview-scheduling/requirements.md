# Interview Scheduling Module (Knowledge Base)

## Form fields
Candidate Name, Candidate Email, Contact Number, Candidate ID, Job Title / Position, Department, Interview Date, Interview Start Time, Expected Interview Duration, Interview Round, Interviewer, Panel Members (multiple), Interview Mode (Online / Offline), Meeting Link, Interview Room / Location, Additional Notes.

## Functional requirements
- Schedule interviews for existing candidates.
- Multiple panel members.
- Reschedule (history kept) and cancel (reason required).
- Check interviewer availability.
- Detect interviewer scheduling conflicts and panel member conflicts.
- Calendar display with daily, weekly and monthly views.

## Business rules
- Overlapping time ranges for the interviewer or any panel member are rejected (including for Admin).
- A rescheduled interview keeps the same record; each change goes to schedule history (old/new time, old/new interviewer, reason, who, when).
- Meeting link relevant for Online; room/location relevant for Offline.
- Candidate fields prefill from the existing candidate record.
- Multiple rounds per candidate are supported.

## Roles
Admin and TA schedule, reschedule and cancel. Interviewers view only their own.

## Notifications triggered
Scheduled, assigned, rescheduled, cancelled.

## As built
- Admin and TA create and reschedule; every role can read, and interviewers see only their own interviews. Conflicts are rejected for Admin as well.
- A new interview must start in the future and last 5 to 480 minutes. Online needs an http(s) meeting link, Offline needs a room; the other field is cleared. The lead interviewer cannot also be on the panel; inactive interviewers cannot be assigned.
- Only Scheduled interviews can be rescheduled. The same record is kept; each change stores old and new start, old and new interviewer, reason, who and when. A reschedule must change something and needs a reason (3 to 500 characters).
- Free time in the availability view means gaps inside 09:00 to 19:00 in the display timezone.
