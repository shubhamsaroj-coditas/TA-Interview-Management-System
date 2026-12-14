# Tasks: Foundation and Shared

Status: foundation built and verified (see backend/ and frontend/). All items are done.

- [x] Confirm technology stack: Node.js (Express, TypeScript) backend, Angular + Angular Material frontend, in-memory SQLite database `ta_ims`
- [x] Define project structure (separate `backend/` and `frontend/` apps)
- [x] Design database schema (all required entities plus user_roles, interview_schedule_history, app_settings, refresh_tokens) - `backend/src/db/migrations/001_init_schema.ts`
- [x] Draw an ER diagram (generated from the live schema: `er-diagram.md`)
- [x] Define keys, foreign keys, unique constraints, CHECK constraints and indexes
- [x] Define migration approach (ordered migrations, tracked in `schema_migrations`, idempotent)
- [x] Define in-memory SQLite configuration and startup seeding (roles, departments, settings, first admin)
- [x] Define timezone handling (store UTC ISO strings; display in configured timezone, backend and frontend)
- [x] Define authentication and authorization primitives (JWT verify, active-user and role re-check on every request, `requireRole`)
- [x] Write the full permission matrix (role x module x action) - permissions.md
- [x] Login, logout, refresh tokens, user CRUD - module 01 (done)
- [x] Define global error handling and request validation conventions (zod, one error shape, no leaked internals)
- [x] Define audit log design and `recordAudit` helper
- [x] Define API conventions (1-based pagination, whitelisted sort, response page shape) and publish OpenAPI docs (all 74 endpoints documented; `tests/openapi.test.ts` fails if a route is added without docs) at `/api/docs`
- [x] Define UI design system (azure/blue theme, cards, status badges, responsive shell, role-based menu, toasts, confirm dialog, loading bar)
- [x] Define testing strategy (backend: vitest + supertest on in-memory DB; frontend: vitest via `ng test`; test case IDs map to `test-cases.md`)
- [x] Write run instructions (root README.md)
- [x] Confirm the form of the notification channel abstraction - module 10 (done: NotificationChannel interface, in-app channel, registerChannel)