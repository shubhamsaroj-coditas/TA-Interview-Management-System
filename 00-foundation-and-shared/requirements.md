# Foundation and Shared Requirements (Knowledge Base)

Cross-cutting rules every module must follow. Source: REQUIREMENTS.md sections 2, 5, 6, 7, 8.

## Decisions
- Database name: `ta_ims`. Engine: SQLite, in-memory (data resets on restart).
- Tech stack: undecided (Node.js + Angular under consideration). Keep requirements stack-neutral.
- Frontend and backend are separate, modular applications.

## Data rules
- Entities: users, roles, candidates, departments, interviewers, interviews, interview panel members, candidate attendance, interview feedback, notifications, audit logs.
- Supporting: user-role mapping, interview schedule history, application settings, refresh tokens (if token login is used).
- Primary and foreign keys, relational integrity, appropriate indexes, no duplicate records.
- created_at and updated_at on every record.
- Separate timestamps: candidate entry, interview start, interview end, candidate exit.
- Store timestamps in UTC; display in the configured timezone (default Asia/Kolkata).
- Scheduling history and audit logs for important changes.
- In-memory DB: reference data (roles, departments, default settings, first admin) must be re-seeded on every start.

## Security rules
- Secure login/logout, hashed passwords, token-based authentication.
- Role-based access enforced on the server; never rely only on frontend permissions.
- Validate all incoming requests; protect candidate personal data; restrict feedback; secure resume uploads; keep audit logs.

## Quality and UX rules
- Pagination and sorting on lists; API documentation; unit and integration tests.
- Professional HR enterprise look: blue primary, white/light-grey background, rounded cards, clean tables, status badges, responsive sidebar; desktop, tablet, mobile.
- Loading indicators, toast messages, confirmation dialogs, role-based menu visibility.
- No hardcoded data for real functionality; no non-functional buttons or forms.

## Confirmed business rules (global)
1. Candidate visit status (8 values) is separate from interview status (Scheduled, In Progress, Completed, Cancelled, No Show).
2. Interviewers see only candidates assigned to them, and only name, position, experience, resume.
3. Admin can always add walk-ins; Reception only when the setting allows.
4. A rescheduled interview keeps the same record; changes go to a history table.
