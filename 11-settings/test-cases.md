# Test Cases: Settings

Written before implementation, from requirements.md. Stack: Node.js (backend) + Angular (frontend); database is in-memory SQLite. Types: F = functional, S = security/access, V = validation, E = edge case, U = UI. Priority: P1 must pass, P2 important, P3 nice to have.

| ID | Type | Title | Preconditions | Steps | Expected result | Pri | Status |
|---|---|---|---|---|---|---|---|
| SET-01 | F | Defaults seeded | Fresh start | Open settings | Timezone Asia/Kolkata, threshold 15, grace period default, walk-in permission default | P1 | Pass |
| SET-02 | F | Change timezone | Admin | Set another timezone | All displayed times change; stored UTC unchanged | P1 | Pass |
| SET-03 | V | Invalid timezone rejected | None | Enter invalid timezone | Rejected | P2 | Pass |
| SET-04 | F | Change waiting threshold | Admin | Set to 10 | Highlight and alerts use 10 | P1 | Pass |
| SET-05 | V | Threshold must be positive number | None | Enter 0 or text | Rejected | P1 | Pass |
| SET-06 | F | Toggle Reception walk-in permission | Admin | Turn on, then off | Reception can / cannot add walk-ins accordingly | P1 | Pass |
| SET-07 | F | Change no-show grace period | Admin | Set value | Automatic no-show uses new value | P2 | Pass |
| SET-08 | V | Grace period validation | None | Enter negative | Rejected | P2 | Pass |
| SET-09 | S | Only Admin can change settings | TA, Reception, Interviewer | Call update API | 403 | P1 | Pass |
| SET-10 | F | Changes audited | Admin changes a setting | Check audit log | Entry with old/new value and user | P1 | Pass |
| SET-11 | F | Changes apply without restart | Setting changed | Use affected feature | New value in effect immediately | P1 | Pass |
| SET-12 | E | Settings reset after restart | In-memory DB | Restart | Defaults restored (expected for in-memory SQLite) | P3 | Pass |
