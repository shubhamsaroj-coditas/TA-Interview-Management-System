# Module Knowledge Base and Tasks

Each folder holds `requirements.md` (knowledge base) and `task.md` (checklist).
Full requirements: REQUIREMENTS.md

| Folder | Module |
|---|---|
| 00-foundation-and-shared | Database, security, UI/UX and cross-cutting rules |
| 01-authentication-and-users | Login, users, roles, permissions |
| 02-dashboard-interview-scheduling | Summary cards, today's schedule |
| 03-dashboard-entry-exit-tracking | Entry/exit timestamps, waiting and duration |
| 04-interview-scheduling | Scheduling, conflicts, calendar, history |
| 05-candidate-management | Candidate database, duplicates, resumes |
| 06-walk-in-candidates | Walk-in registration |
| 07-interviewer-panel-management | Interviewers and panels |
| 08-interview-feedback | Ratings and recommendations |
| 09-reports-analytics | Reports, charts, export |
| 10-notifications | In-app notifications |
| 11-settings | Timezone, thresholds, permissions |

## Running the project

Requirements: Node.js 22+ and npm. No database server is needed: the database is SQLite, in memory, created on every start (data is lost on restart by design).

Backend (http://localhost:3000, API docs at http://localhost:3000/api/docs):

```powershell
cd backend
npm install
npm run dev
```

On start the first admin (`admin@ta-ims.local`, or `ADMIN_EMAIL`) is created. If `ADMIN_PASSWORD` is not set, a random password is printed once in the console. Copy `.env.example` to `.env` to change settings.

Frontend (http://localhost:4200, calls the backend through a dev proxy):

```powershell
cd frontend
npm install
npm start
```

Tests:

```powershell
cd backend;  npm test
cd frontend; npx ng test --no-watch
```

## Status

| Module | State |
|---|---|
| 00 Foundation | Built: schema, seed data, security primitives, error handling, pagination, API docs, Angular shell and design system. tests included in the totals below |
| 01 Authentication and users | Built: sign-in/out, refresh tokens, lockout with Admin unlock, change own password, Admin user management |
| 02 Dashboard | Built, including Schedule New and Reschedule. 83 backend and 24 frontend tests passed when built; demo data via SEED_DEMO_DATA=true |
| 03 Entry and exit tracking | Built: check-in/out, interview start/end, waiting and duration, admin corrections with history. 104 backend and 32 frontend tests passed when built. Arrival notifications added in module 10 |
| 04 Interview scheduling | Built: schedule, conflict detection, availability, reschedule with history, calendar (day, week, month) and list. 131 backend and 40 frontend tests passed when built. Notifications added in module 10 |
| 05 Candidate management | Built: add/edit, duplicate prevention and review (keep both, Admin merge), resume upload/download with content checks, history, role-based field visibility. 158 backend and 53 frontend tests passed when built |
| 06 Walk-in candidates | Built: register arrival (new or existing candidate), optional interviewer and panel with conflict checks, Admin always and Reception by setting, list, schedule-after-arrival. 177 backend and 64 frontend tests passed when built. Arrival notification and Walk-In report added in modules 10 and 09 |
| 07 Interviewer and panel management | Built: add/edit, skills, activate/deactivate with upcoming-interview warning, availability, upcoming and history, account linking. 191 backend and 76 frontend tests passed when built |
| 08 Interview feedback | Built: submit once per person after completion, role-based visibility (interviewers see only their own), per-round view on the candidate profile, Admin and TA list. 206 backend and 87 frontend tests passed when built |
| 09 Reports and analytics | Built: 12 reports with filters, summaries, charts, CSV and Excel export, Admin and TA only. 231 backend and 96 frontend tests passed when built |
| 10 Notifications | Built: in-app bell with unread badge and 30-second refresh, events for schedule, assign, reschedule, cancel, arrival and long wait (alerted once), channel abstraction for email later. 253 backend and 104 frontend tests passed when built |
| 11 Settings | Built: Admin screen and API for timezone, waiting threshold, Reception walk-ins and no-show grace period; validated, confirmed, audited, effective immediately. 271 backend and 114 frontend tests pass at that point |
| All modules | Implemented and verified: 312 backend and 134 frontend tests pass, production build succeeds, all 74 API endpoints documented at /api/docs, ER diagram in `00-foundation-and-shared/er-diagram.md`. See the deferred lists in each module's requirements.md |



## Final review

Backend, frontend and documentation were reviewed independently after all modules were built, and every finding was fixed.

- **Server safety:** a calendar-invalid date (a weekly report on `2023-02-31`) could hang the server; all date inputs are now checked as real dates, sort and page parameters are hardened, and reports and the calendar have bounded ranges.
- **Data exposure:** Reception no longer gets candidate email, experience or source through dashboard detail; interviewers cannot find hidden mobile numbers by searching, cannot probe candidate ids through feedback, and do not see TA's internal notes or reschedule history.
- **Rules:** check-in, check-out and No Show apply to today's visit only; a late check-in no longer double-books an interviewer; day ranges are right in every timezone (including +12 and above); merging keeps the visit that holds the real arrival and removes files only after the commit.
- **Sessions and sign-in:** a session has one absolute lifetime; replaying an already used refresh token ends all of that user's sessions (with a 15-second grace for a lost response); the login throttle also counts per email across addresses, counts attempts on deactivated accounts, forgets idle entries, and guards change-password; `TRUST_PROXY` makes the throttle see real client addresses behind a proxy.
- **Input checks:** strict mobile format, empty or boolean numbers rejected instead of becoming 0 or 1.
- **Frontend:** the display timezone is loaded before any page is built and times follow later changes; a retried request after a token refresh shows its errors; a network blip does not sign the user out; open dialogs close when the session ends; report exports use the applied filters; every list screen shows only its newest response and keeps its open row menus during background refresh; a failed background refresh is shown; the report chart has a text alternative.

Still true by design: a tab left open across midnight keeps showing the day it was opened on until the filters are changed.
