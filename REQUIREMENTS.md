# TA Interview Management System: Requirements

Status: requirements complete; test cases written; implementation not started. Technology stack: **Node.js (backend) and Angular (frontend)**.

## 1. Overview
One centralized, responsive web application for the Talent Acquisition (TA) team to schedule interviews, manage interviewers and panel members, track candidate entry and exit times, and monitor the complete interview process.

## 2. Decisions so far
| Item | Decision |
|---|---|
| Database name | `ta_ims` |
| Feedback visibility | Interviewers and panel members see only their own feedback; Admin and TA see all |
| Database engine | SQLite, in-memory (data resets on restart; for development and demo) |
| Tech stack | Node.js (backend), Angular (frontend) |
| Architecture | Frontend and backend as separate, modular applications |

## 3. User roles
| Role | Capabilities |
|---|---|
| **Admin** | Full application access. Manages users and permissions, candidates, scheduling and rescheduling, walk-ins, interviewers and panels. Sees all dashboards and reports. Only role that can correct entry and exit timestamps (with audit history). |
| **TA Team** | Schedules interviews, manages candidate info, assigns interviewers and panels, views daily and upcoming schedules, tracks arrival and departure, monitors progress, accesses reports. |
| **Reception / Front Desk** | Views expected candidate list, searches candidates, registers arrival, records check-in and check-out, views visit status, adds walk-ins if permitted. |
| **Interviewer / Panel Member** | Views assigned interviews and schedules, accesses relevant candidate info, updates progress where authorized, submits feedback. |

## 4. Modules and functional requirements

### 4.1 Dashboard, Section 1: Interview scheduling
- **Summary cards (8):** Today's Interviews, Upcoming Interviews, Completed Interviews, Interviews In Progress, Candidates Arrived, Candidates Yet to Arrive, Cancelled Interviews, No-Show Candidates.
- **Today's Interview Schedule table columns:** Candidate Name, Candidate ID, Contact Number, Position, Department, Interview Date, Scheduled Interview Time, Interview Round, Interviewer Name, Panel Members, Interview Mode, Interview Status, Action.
- **Behaviour:**
  - Display all of today's interviews and upcoming interviews.
  - Search and filtering.
  - View candidate details.
  - "Schedule New Interview" button.
  - Authorized users can reschedule, and cancel with a reason.
  - Interview status shown with clear visual indicators.

### 4.2 Dashboard, Section 2: Candidate entry and exit tracking
- **Columns:** Candidate Name, Candidate ID, Contact Number, Position, Scheduled Interview Time, Actual Entry Time, Interview Start Time, Interview End Time, Actual Exit Time, Total Waiting Time, Total Interview Duration, Candidate Status, Added By, Action.
- **Four separate timestamps:**
  - Candidate Entry Time: candidate enters the office.
  - Interview Start Time: interview actually begins.
  - Interview End Time: interview finishes.
  - Candidate Exit Time: candidate leaves the office.
- **Behaviour:**
  - Current date and time captured automatically when an authorized user records an event.
  - Admin can correct timestamps; every correction is kept in an audit history.
  - Waiting time, interview duration and total time in office are calculated automatically.
  - Candidates waiting more than 15 minutes are highlighted.
  - Filter by date, candidate, position and status.
- **Candidate statuses (8):** Expected, Arrived, Waiting, In Progress, Completed, Checked Out, No Show, Cancelled.

### 4.3 Interview Scheduling module
- **Form fields:** Candidate Name, Candidate Email, Contact Number, Candidate ID, Job Title / Position, Department, Interview Date, Interview Start Time, Expected Interview Duration, Interview Round, Interviewer, Panel Members (multiple), Interview Mode (Online / Offline), Meeting Link, Interview Room / Location, Additional Notes.
- **Behaviour:**
  - Schedule interviews for existing candidates, with multiple panel members.
  - Rescheduling (with history) and cancellation.
  - Check interviewer availability.
  - Detect interviewer and panel member scheduling conflicts.
  - Calendar display with daily, weekly and monthly views.

### 4.4 Candidate Management module
- **Fields:** Candidate ID (auto-generated), Full Name, Email, Mobile Number, Position Applied For, Department, Total Experience, Resume Attachment, Candidate Source, Created Date, Created By.
- **Behaviour:**
  - Add, edit, view, search and filter candidates.
  - View complete interview history; link candidates to multiple interview rounds.
  - Prevent duplicates based on email or mobile number; authorized users can review potential duplicates.
  - Resume upload and download with appropriate access control.

### 4.5 Walk-In Candidate Management
- **Who:** Admin registers candidates who arrive without a scheduled interview, via an "Add Walk-In Candidate" button.
- **Form fields:** Candidate Name, Email, Contact Number, Position, Department, Interviewer, Panel Members, Interview Round, Arrival Time (auto-captured), Additional Notes.
- **Behaviour:**
  - Check for an existing candidate record before creating a new one; generate a Candidate ID only if the candidate is new.
  - Arrival time is registered automatically and the initial status is Arrived.
  - The candidate appears immediately in the Entry and Exit Tracking dashboard.
  - TA can schedule an interview after arrival.
  - A separate Walk-In Candidate report is maintained.

### 4.6 Interviewer and Panel Management
- **Fields:** Employee ID, Name, Email, Contact Number, Department, Designation, Skills / Expertise, Account Status.
- **Behaviour:**
  - Add and edit interviewers; activate or deactivate them.
  - Assign interviewers to interviews; add multiple panel members.
  - View availability, upcoming interviews and completed interview history.

### 4.7 Interview Feedback module
- **Fields:** Candidate Name, Interviewer Name, Interview Round, Technical Skills Rating, Communication Rating, Problem-Solving Rating, Overall Rating, Feedback Comments, Final Recommendation.
- **Recommendations:** Selected, Rejected, On Hold, Next Round.
- **Behaviour:**
  - Authorized interviewers submit feedback; feedback is kept separately for each round.
  - Access is restricted by role; Admin and authorized TA users can view feedback.
  - Submission timestamps are maintained.

### 4.8 Reports and Analytics
- **Reports:** Daily, Weekly and Monthly Interview; Candidate Attendance; No-Show Candidate; Walk-In Candidate; Interviewer-Wise; Department-Wise; Interview Round-Wise; Average Candidate Waiting Time; Average Interview Duration; Total Candidate Visit Duration.
- **Behaviour:**
  - Filter by date range, department, interviewer and candidate status.
  - Export to Excel or CSV.
  - Charts and summary statistics.

### 4.9 Notifications
- In-app notifications first; the design should stay extensible for email later.
- **Events that notify:**
  - TA when an interview is scheduled.
  - Interviewers when assigned to an interview.
  - Relevant users when an interview is rescheduled.
  - TA when a candidate arrives.
  - Users when an interview is cancelled.
  - Candidates waiting over 15 minutes are highlighted.

### 4.10 User Management and Settings
- Admin manages users, roles and permissions.
- **Configurable settings:** timezone, waiting threshold (default 15 minutes), whether Reception can add walk-ins, no-show grace period.

## 5. Confirmed business rules
1. **Statuses:** a candidate's visit status (the 8 values) is tracked separately from an interview's status (Scheduled, In Progress, Completed, Cancelled, No Show).
   - "Waiting" is set automatically when a checked-in candidate's scheduled time passes before the interview starts.
   - "No Show" can be marked by hand and is also applied automatically after the grace period.
2. **Interviewer access to candidate data:** interviewers see only candidates assigned to them, and only name, position, experience and resume. Contact details are hidden from them.
3. **Walk-ins:** Admin can always add walk-ins. Reception can add them only when the setting allows it.
4. **Rescheduling:** a rescheduled interview keeps the same record, and each change is stored in a history table.
5. **Where the timestamps live:** entry and exit belong to the visit; interview start and end belong to each interview round, so a candidate with several rounds in one visit is tracked correctly.
   - Waiting time = first interview start minus entry.
   - Interview duration = end minus start.
   - Time in office = exit minus entry.

## 6. Data requirements
- **Required entities:** users, roles, candidates, departments, interviewers, interviews, interview panel members, candidate attendance, interview feedback, notifications, audit logs.
- **Supporting entities proposed:** user-role mapping, interview schedule history, application settings, refresh tokens (only if token-based login is used).
- **Rules:**
  - Primary and foreign keys with relational integrity, and appropriate indexes.
  - No duplicate records.
  - Created and updated timestamps on every record.
  - Separate timestamps for candidate entry, interview start, interview end and exit.
  - Timestamps stored consistently (UTC) and displayed in the configured local timezone (default Asia/Kolkata).
  - Scheduling history and audit logs for important changes.
  - Schema managed through migrations.
- **Note:** with in-memory SQLite all data is lost on restart, so reference data (roles, departments, default settings, first admin) must be re-seeded on every start.

## 7. Non-functional requirements

### Security
- Secure login and logout, with securely hashed passwords.
- Authentication tokens and role-based access control enforced on the server; never rely only on frontend permissions.
- Validate all incoming requests.
- Protect candidate personal information, restrict access to feedback, and secure resume uploads.
- Maintain audit logs.

### UI/UX
- Professional HR enterprise style: clean and modern, white and light-grey background, professional blue primary colour, consistent typography.
- Rounded dashboard cards, clean data tables, professional status badges, proper spacing and alignment.
- Responsive sidebar navigation; works on desktop, tablet and mobile.
- **Sidebar menu:** Dashboard, Interview Schedule, Candidate Management, Candidate Entry & Exit, Walk-In Candidates, Interviewer & Panel Management, Interview Feedback, Reports, User Management, Settings.
- Role-based menu visibility, search, filtering, pagination, sorting, loading indicators, toast notifications, confirmation dialogs.

### Quality
- Pagination and sorting on lists; API documentation; unit and integration tests.
- Clean, reusable, maintainable code following industry practice.

## 8. Development rules
- No static-only UI and no hardcoded data for real functionality.
- No non-functional buttons or forms, and no skipping backend integration.
- Do not expose sensitive information.
- Do not overwrite existing working files unnecessarily.
- Present a plan and get it reviewed before any large architectural change; then implement module by module.

## 9. Expected final application
The TA team must be able to:
- Schedule interviews with interviewers and panel members.
- View today's schedule and upcoming interviews.
- Manage candidates and add walk-in candidates.
- Record actual candidate entry, interview start, interview end and candidate exit times.
- Have waiting time and interview duration calculated automatically.
- Track multiple interview rounds.
- Manage interviewers and panel members.
- Collect interview feedback.
- Generate daily, weekly and monthly reports.
- Manage users through role-based access.

## 10. Open questions
1. Whether email notifications, multiple offices or locations, or specific interview scoring rules are needed.

Resolved: the feedback rating scale is 1-5; the database is in-memory SQLite (H2 is Java-only); interviewers and panel members see only their own feedback.

