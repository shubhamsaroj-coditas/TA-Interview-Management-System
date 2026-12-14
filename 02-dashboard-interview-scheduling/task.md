# Tasks: Dashboard - Interview Scheduling

Status: built, including Schedule New and Reschedule (from module 04). Backend 83 tests and frontend 24 tests pass; checked in the browser with demo data.

- [x] Define how each of the 8 cards is calculated (see requirements.md, "Card definitions")
- [x] Summary statistics API (role-aware): `GET /api/dashboard/summary`
- [x] Today's schedule API with search, filter, pagination, sorting: `GET /api/dashboard/interviews?scope=today`
- [x] Upcoming interviews API: same endpoint with `scope=upcoming`
- [x] Summary cards UI (rounded, responsive)
- [x] Today's schedule table UI (13 columns)
- [x] Status badges with consistent colors
- [x] Search and filters (status, department, interviewer, mode). A separate round filter was not added: rounds are free text until module 04 defines the list
- [x] Candidate details view (dialog; the server hides contact details from interviewers)
- [x] "Schedule New Interview" button (Admin and TA) opens the scheduling form from module 04
- [x] Reschedule action (Admin and TA) opens the reschedule form from module 04
- [x] Cancel action with mandatory reason and confirmation dialog (Admin and TA only, enforced on the server; audit entry written)
- [x] Loading indicators and empty states; 60 second silent auto-refresh
- [x] Mobile and tablet layout (table scrolls horizontally). Checked at a real 375px viewport (DSH1-23)
- [x] Tests: card counts, role-limited data, cancel permissions (backend/tests/dashboard.test.ts, dashboard.component.spec.ts). Reschedule permission tests come with module 04

## Demo data
Set `SEED_DEMO_DATA=true` (and optionally `DEMO_PASSWORD`) when starting the backend to load sample users, interviewers, candidates and interviews so the screens can be tried before modules 04 to 07 exist. It is off by default, ignored in production, and the database is in memory so nothing persists.
Demo users: `ta@ta-ims.local`, `reception@ta-ims.local`, `interviewer@ta-ims.local`.

