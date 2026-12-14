# Test Cases: Foundation and Shared

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

Notes: Cross-cutting behaviour that every module relies on.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| FND-01 | F | App starts with in-memory SQLite and seeds reference data | Fresh start | Start backend | Roles, departments, default settings and first admin exist | P1 | Passed (automated) |
| FND-02 | F | Data resets on restart | Records created | Restart backend | Created records gone; seed data present again | P2 | Passed (automated) |
| FND-03 | F | created_at and updated_at set | Any entity | Create then update a record | created_at set once; updated_at changes on update | P1 | Passed (automated) |
| FND-04 | V | Timestamps stored in UTC | Timezone setting Asia/Kolkata | Record an event; inspect DB | Stored value is UTC | P1 | Passed (automated) |
| FND-05 | U | Timestamps shown in configured timezone | Timezone Asia/Kolkata | View an event in UI | Displayed in IST | P1 | Passed (automated) |
| FND-06 | V | Request validation returns structured errors | None | Send invalid payload to any create API | 400 with field-level messages, no stack trace | P1 | Passed (automated) |
| FND-07 | S | Unauthenticated request rejected | None | Call a protected API without a token | 401 | P1 | Passed (automated) |
| FND-08 | S | Server enforces roles regardless of UI | Logged in as Reception | Call an Admin-only API directly | 403 | P1 | Passed (automated) |
| FND-09 | F | Pagination and sorting on list APIs | 30+ records | Request page 2, size 10, sorted by name | Correct page, order and total count | P2 | Passed (automated) |
| FND-10 | F | Unknown record returns not found | None | GET a non-existent id | 404 with clear message | P2 | Passed (automated) |
| FND-11 | S | Sensitive data not exposed | Any user | Inspect API responses | No password hashes, tokens or internal errors returned | P1 | Passed (automated) |
| FND-12 | F | Audit log written for important changes | Admin logged in | Change a tracked field | Audit entry with who, what, old/new value, time | P1 | Passed (automated) |
| FND-13 | U | Responsive layout | None | Open on desktop, tablet and mobile widths | Sidebar collapses, tables scroll, no overlap | P2 | Passed (manual; re-checked at 375x812: dashboard, schedule, candidates, entry and exit, walk-ins, interviewers, feedback, reports, settings, users, bell panel and dialogs have no page overflow) |
| FND-14 | U | Loading, toast and confirm patterns | None | Trigger a save and a delete | Spinner shown, toast on result, confirm dialog before delete | P2 | Partly (loading bar and error toasts tested; confirm dialog built, not yet exercised) |
| FND-15 | F | API documentation available | Backend running | Open API docs page | All endpoints listed | P3 | Passed (automated) |
