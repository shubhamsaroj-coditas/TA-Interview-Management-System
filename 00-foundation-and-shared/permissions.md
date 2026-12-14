# Permission Matrix

Source: REQUIREMENTS.md section 3 and the confirmed business rules. The server enforces this on every API call; the UI only hides what a role cannot use.
A = Admin, T = TA Team, R = Reception, I = Interviewer / Panel Member. Y = allowed, - = not allowed, "own" = only records assigned to them, "limited" = reduced fields.

| Area | Action | A | T | R | I |
|---|---|---|---|---|---|
| Users and roles | Create, edit, activate/deactivate, reset password | Y | - | - | - |
| Settings | View and change | Y | - | - | - |
| Dashboard | View counts and today's schedule | Y | Y | Y (read only, full dashboard) | own (contact details hidden) |
| Interview schedule | View | Y | Y | - | own |
| Interview schedule | Schedule, reschedule, cancel | Y | Y | - | - |
| Interview schedule | Calendar views | Y | Y | - | own |
| Candidates | Add, edit | Y | Y | - | - |
| Candidates | Search and view | Y | Y | limited (check-in details) | own, limited (name, position, experience, resume) |
| Candidates | Review duplicates | Y | Y | - | - |
| Resume | Upload | Y | Y | - | - |
| Resume | Download | Y | Y | - | own |
| Entry and exit | View | Y | Y | Y | own |
| Entry and exit | Record check-in and check-out | Y | Y | Y | - |
| Entry and exit | Record interview start and end | Y | Y | - | own |
| Entry and exit | Mark no-show | Y | Y | Y | - |
| Entry and exit | Correct timestamps (with reason, audited) | Y | - | - | - |
| Walk-ins | Add | Y | - | only if the setting allows | - |
| Walk-ins | View list and schedule an interview after arrival | Y | Y | view | - |
| Interviewers | Add, edit, activate/deactivate | Y | Y | - | - |
| Interviewers | View, availability | Y | Y | - | own |
| Interviewers | Link a login account | Y | - | - | - |
| Feedback | Submit | - | - | - | own (interviewer or panel member of that interview) |
| Feedback | View | all | all | - | only their own feedback |
| Reports | View and export | Y | Y | - | - |
| Notifications | Receive their own | Y | Y | Y | Y |
| Audit logs | View | Y | - | - | - |

Open points for later modules:
- Decided (module 07): TA can add and edit interviewers, following the module test cases. Linking a login account stays Admin only. Change if TA should not manage them.
- TA submitting feedback: not in the spec, so not allowed (confirmed in module 08: Admin and TA cannot submit; only the interviewer or a panel member of that interview).