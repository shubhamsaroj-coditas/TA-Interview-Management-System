# Notification Module (Knowledge Base)

## Purpose
In-app notifications for important interview events; architecture must allow email later.

## Events
- Interview scheduled: notify TA.
- Interviewer assigned: notify interviewer (and panel members).
- Interview rescheduled: notify relevant users.
- Candidate arrives: notify TA.
- Candidate waiting more than 15 minutes: highlight (and alert).
- Interview cancelled: notify relevant users.

## Functional requirements
- Notification bell with unread count, list, mark as read.
- Periodic refresh of notifications.
- Delivery through a channel abstraction so email can be added without changing event code.

## Business rules
- Notifications targeted per user/role; users see only their own.
- Waiting threshold comes from Settings.

## As built

- **Events and recipients** (a person is never notified of their own action; inactive accounts and interviewers without a login are skipped):
  - Interview scheduled: all TA users ("Interview scheduled"), and the lead interviewer and each panel member ("You were assigned an interview").
  - Interview rescheduled: all TA users, interviewers who stay (new time and reason), people newly added ("assigned") and people removed ("removed from an interview").
  - Interview cancelled: all TA users, the lead interviewer and the panel, with the reason.
  - Candidate arrives (check-in or walk-in): all TA users, linking to Entry & Exit.
  - Candidate waiting longer than the threshold in Settings (default 15 minutes) with no interview started: all TA users, once per visit. A job checks every minute (server timer), so the alert is raised once and never repeated.
- **Channels:** event code calls `notifyUsers()`, which hands each notification to every registered channel (`NotificationChannel`). In-app is the only one built. To add email, write a channel and register it; no event code changes. A failing channel never breaks the action or other channels.
- **API** (every signed-in role, own notifications only; the user comes from the session): `GET /api/notifications` (page, size, unread), `GET /api/notifications/unread-count`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`. Someone else's notification gives 404.
- **UI:** a bell in the top bar with an unread badge, a panel of the latest 15 (unread in bold with a dot), Mark all as read, and click-to-open (marks read, then goes to the related page). It refreshes every 30 seconds while the app is open.
- **Deferred:** an email channel; a full notifications page with older items; notifying the candidate; per-user notification preferences.

