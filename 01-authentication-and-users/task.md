# Tasks: Authentication and User Management

Status: built and verified (backend `backend/src/routes/auth.routes.ts`, `user.routes.ts`; frontend `frontend/src/app/features/auth` and `features/users`).

- [x] Define permission matrix (role x module x action) - see ../00-foundation-and-shared/permissions.md
- [x] Design users, roles, user-role tables (foundation migration)
- [x] Login and logout
- [x] Password hashing (bcrypt) and password rules (8-72 characters, a letter and a number)
- [x] Token issue, expiry, refresh with rotation, and revoke on logout (15 minute access token, 7 day refresh token)
- [x] Role-based authorization on all endpoints (roles and active state re-read on every request)
- [x] First Admin seeding on startup (password from ADMIN_PASSWORD or generated once)
- [x] User CRUD (Admin only): create, edit, activate/deactivate (no delete: deactivation keeps history)
- [x] Assign roles to users (one or more)
- [x] Admin password reset (ends the user's sessions)
- [x] Own password change (extra)
- [x] Protect the last active Admin and prevent self-deactivation (extra)
- [x] Brute-force protection: lock after 5 failed attempts per email and address for 15 minutes
- [x] Login page UI with validation and error messages
- [x] Route guards and unauthorized (403) page
- [x] HTTP interceptor: attach token, refresh on 401, sign out when refresh fails
- [x] Role-based sidebar menu visibility
- [x] User management UI (list, search, role and status filters, sort, pagination, add/edit dialog, reset dialog, confirmation dialogs)
- [x] Audit log entries for user and role changes
- [x] Tests: 31 backend (auth.test.ts) and 20 frontend (foundation.spec.ts)
- [x] Link user to interviewer record (done in module 07: Admin links a login on the interviewer form)
- [x] Own-password change screen in the UI (user menu → Change password; ends all sessions and returns to sign-in)
- [x] Admin can unlock a locked-out account (Locked badge and Unlock button on the Users screen)
- [x] Interviewer view of assigned interviews only (AUTH-18; scoping tested in modules 03, 04, 07 and 08)

## Notes
- Sessions live in the in-memory database, so a backend restart signs everyone out (by design).
- Locked-out accounts unlock by waiting, or an Admin clicks Unlock (`POST /api/users/{id}/unlock`, audited). The lock list is in memory, so a restart also clears it.