# Authentication and User Management (Knowledge Base)

## Purpose
Secure login/logout and Admin management of users, roles and permissions.

## Roles
| Role | Key access |
|---|---|
| Admin | Full access; manages users and permissions |
| TA Team | Scheduling, candidates, assignments, tracking, reports |
| Reception | Expected list, search, arrival, check-in/out, walk-ins if permitted |
| Interviewer / Panel Member | Assigned interviews, limited candidate info, feedback |

## Functional requirements
- Secure login and logout; passwords hashed.
- Token-based authentication; backend role-based authorization on every endpoint.
- Admin: create, edit, activate/deactivate users, assign roles, reset passwords.
- Role-based menu visibility in the UI (in addition to, never instead of, server checks).
- Route guards for unauthorized pages.
- A user may be linked to an interviewer record so an interviewer can log in.

## Business rules
- Frontend permissions are never the only protection.
- First Admin account is created on startup (in-memory DB resets each run).
- Deactivated users cannot log in.

## Dependencies
Foundation (security, seed data); Interviewer Management (user link).
