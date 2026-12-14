# Test Cases: Authentication and User Management

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| AUTH-01 | F | Successful login | Active user | Submit valid credentials | Token issued, user lands on dashboard | P1 | Passed (automated + browser) |
| AUTH-02 | V | Wrong password | Active user | Submit wrong password | 401, generic message, no hint which field is wrong | P1 | Passed (automated + browser) |
| AUTH-03 | V | Unknown user | None | Login with unknown email | Same generic error as wrong password | P1 | Passed (automated) |
| AUTH-04 | S | Inactive user cannot log in | Deactivated user | Login with valid credentials | Login refused | P1 | Passed (automated) |
| AUTH-05 | F | Logout invalidates session | Logged in | Logout, reuse old token | Token rejected | P1 | Passed (automated; sign-out button checked in browser) |
| AUTH-06 | S | Expired token rejected | Expired token | Call a protected API | 401; UI redirects to login | P1 | Passed (automated: API rejection and silent token refresh) |
| AUTH-07 | S | Passwords stored hashed | User exists | Inspect stored password | Not plain text; not reversible | P1 | Passed (automated) |
| AUTH-08 | V | Login form validation | None | Submit empty form | Inline required-field errors | P2 | Partly (server validation tested; empty-form messages not exercised in browser) |
| AUTH-09 | S | Brute force protection | None | Repeat failed logins many times | Throttled or temporarily locked | P2 | Passed (automated) |
| AUTH-10 | F | Admin creates user with role | Admin | Create user with TA role | User created, can log in with TA access | P1 | Passed (automated + browser) |
| AUTH-11 | V | Duplicate user email blocked | User exists | Create user with same email | Rejected with clear message | P1 | Passed (automated + browser) |
| AUTH-12 | F | Admin edits user and role | User exists | Change role | New role applies immediately, even to a signed-in session (roles are re-read on every request) | P1 | Passed (automated; edit dialog not exercised in browser) |
| AUTH-13 | F | Admin deactivates user | Active user | Deactivate | User cannot log in; existing token refused | P1 | Passed (automated + browser) |
| AUTH-14 | F | Admin resets password | User exists | Reset password | New password works; old one does not | P2 | Passed (automated; reset dialog not exercised in browser) |
| AUTH-15 | S | Non-admin cannot manage users | Logged in as TA | Call user APIs | 403 on all | P1 | Passed (automated) |
| AUTH-16 | S | Menu visibility per role | Each role | Log in as each role | Only permitted menu items shown | P1 | Passed (automated + browser) |
| AUTH-17 | S | Route guard blocks direct URL | Reception logged in | Open /users by URL | Redirected to unauthorized page | P1 | Passed (automated + browser) |
| AUTH-18 | F | Interviewer linked to user | Interviewer exists | Link user account | Interviewer can log in and see assigned interviews only | P2 | Pass (link in module 07 tests INT-18; assigned-only view in dashboard, tracking and feedback tests) |
| AUTH-19 | F | First admin seeded on startup | Fresh start | Login as seeded admin | Success | P1 | Passed (automated + browser) |
| AUTH-20 | F | Admin unlocks a locked account | User locked by 5 failed sign-ins | Admin clicks Unlock on the Users screen | Badge disappears; user signs in at once; audited | P2 | Passed (automated + browser) |
| AUTH-21 | F | Unlock is Admin only | User locked | Non-admin calls unlock | 403 and account stays locked | P1 | Passed (automated) |
| AUTH-22 | F | Change own password | Signed in | User menu → Change password with right current password | All sessions end; sign-in page says password changed; old password refused, new one works | P1 | Passed (automated + browser) |
| AUTH-23 | V | Change password validation | Dialog open | Wrong current / weak new / mismatch / same as current | Clear message each; wrong current shown on that field; nothing changes | P1 | Passed (automated + browser) |
| AUTH-24 | S | Refresh token reuse ends all sessions | Token already exchanged | Replay it after the grace period | 401 and every session of that user ends; a quick retry does not | P1 | Passed (automated) |
| AUTH-25 | S | A session cannot be renewed forever | Signed in | Refresh repeatedly | Expiry stays at the original sign-in lifetime | P2 | Passed (automated) |
| AUTH-26 | S | Throttle covers many addresses, deactivated accounts and change-password | Guessing | Spread guesses; guess a deactivated account; guess current password | Locked after the limit in each case | P1 | Passed (automated) |
