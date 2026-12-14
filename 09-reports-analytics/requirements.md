# Reports and Analytics (Knowledge Base)

## Reports
Daily Interview, Weekly Interview, Monthly Interview, Candidate Attendance, No-Show Candidate, Walk-In Candidate, Interviewer-Wise, Department-Wise, Interview Round-Wise, Average Candidate Waiting Time, Average Interview Duration, Total Candidate Visit Duration.

## Functional requirements
- Filter by date range, department, interviewer, candidate status.
- Export to Excel or CSV.
- Charts and summary statistics.

## Business rules
- Data comes from live records, with time shown in the configured timezone.
- Access for Admin and TA; other roles limited or none.
- Export respects the same filters and role access.
- Averages exclude incomplete records (document the rule).

## As built

- **Access:** Admin and TA only. Reception and Interviewers get 403 on every report and export.
- **Reports (12):** Daily, Weekly (Monday to Sunday), Monthly (one row per day), Candidate Attendance, No-Show, Walk-In, Interviewer-Wise, Department-Wise, Round-Wise, Average Waiting Time, Average Interview Duration, Total Visit Duration.
- **Ranges:** Daily, Weekly and Monthly take one date (`date`) and cover the day, week or month containing it. The others take `from` and `to` (local dates, both inclusive); the default is the last 30 days and the maximum is 366 days. Dates are days in the configured timezone, and times are shown in that timezone.
- **Filters:** department (the candidate's), interviewer, and status (an interview status for interview reports, a visit status for attendance, walk-in, waiting-time and visit-duration reports). For attendance-based reports the interviewer filter keeps visits of candidates that interviewer saw in the range.
- **Formulas:**
  - Waiting time = minutes from check-in to the start of the candidate's first interview that day. Visits with no check-in or no interview start are excluded and counted separately.
  - Interview duration = actual end minus actual start, for Completed interviews that have both. Others are excluded and counted.
  - Visit duration = check-out minus check-in. Visits not checked out are excluded and counted.
  - The exclusion rule is shown on each report page.
- **Charts and summaries:** every report returns summary figures and one chart (counts by status, per day, per group, or a distribution). Numbers come from the same rows as the table.
- **Export:** CSV (UTF-8 with BOM, commas and quotes escaped) and Excel (.xlsx). Exports use the same filters, contain every row (not one page), and are audited. Cells starting with `=`, `+`, `-` or `@` are prefixed with an apostrophe so spreadsheets do not run them as formulas.
- **Deferred:** saved or scheduled reports and a feedback report (feedback figures are not part of the twelve required reports).

