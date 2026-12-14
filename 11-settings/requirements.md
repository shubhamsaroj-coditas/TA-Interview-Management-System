

## As built

| Setting | API field | Default | Allowed values | Used by |
|---|---|---|---|---|
| Display timezone | `timezone` | Asia/Kolkata | An IANA region name (Asia/Kolkata, America/New_York) or UTC. Abbreviations such as IST and lowercase spellings are refused | Every displayed time, the meaning of "today", reports, tracking, the dashboard |
| Waiting-time threshold | `waitingThresholdMinutes` | 15 | Whole number, 1 to 240 | The Entry & Exit highlight and the long-wait alert to TA |
| Reception can add walk-ins | `receptionCanAddWalkIns` | Off | On or off (a real boolean) | Whether Reception may register walk-ins (Admin and TA always may) |
| No-show grace period | `noShowGraceMinutes` | 30 | Whole number, 0 to 480 (0 means as soon as the time passes) | The automatic No Show |

- **API:** `GET /api/settings/public` for every signed-in role (timezone, threshold and the walk-in flag, which every screen needs). `GET /api/settings` (with labels, types, limits, defaults and last-changed time) and `PUT /api/settings` are Admin only. Others get 403.
- **Update rules:** send any of the four fields; unknown fields and an empty body are 400. The update is all-or-nothing: if one field is invalid, none are applied. A value equal to the stored one is not a change and is not audited.
- **Audit:** each changed setting writes one entry (entity "Setting", the key, old value, new value, who, when).
- **Effect without restart:** values are read from the database on each use. The app shell loads the public settings when it opens, so every screen shows the configured timezone; saving on the Settings screen updates it at once.
- **Screen:** Admin only (menu item Settings). Validation beside each field, a confirmation that lists each change as old to new (with a note about the timezone), Discard changes, and Restore defaults (fills the form; it still needs Save and the confirmation).
- **Fixed while building:** a grace period of 0 was being replaced by the default of 30. It is now honoured.
- **Known limitation:** changing the timezone does not rewrite visit dates already recorded. Each visit keeps the date it was created on, while all UTC times are untouched.
- **Restart:** the database is in memory, so settings return to the defaults on every restart (expected).

