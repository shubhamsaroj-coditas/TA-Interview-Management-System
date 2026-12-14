# Interviewer and Panel Management (Knowledge Base)

## Fields
Employee ID, Name, Email, Contact Number, Department, Designation, Skills / Expertise, Account Status.

## Functional requirements
- Add and edit interviewers.
- Activate or deactivate interviewers.
- Assign interviewers to interviews; add multiple panel members.
- View interviewer availability.
- View upcoming interviews per interviewer.
- View completed interview history.

## Business rules
- Employee ID is unique.
- Inactive interviewers cannot be assigned to new interviews.
- Availability is derived from scheduled interviews (conflict rules shared with Interview Scheduling).
- An interviewer may be linked to a user account to log in.

## As built

- **Who can do what:** Admin and TA add, edit, activate and deactivate interviewers (this follows the test cases; the earlier permissions note said Admin only). Linking or unlinking a login account is Admin only. Reception cannot use the module. An interviewer can read only their own record, availability, upcoming interviews and history (403 for anyone else's).
- **Fields:** employee ID (letters, numbers, dot, dash, underscore; unique ignoring case), name, email (unique), contact (optional, 10 to 15 digits), department (active only), designation, skills, linked user. Skills are a list (up to 20, each up to 40 characters, no commas, repeats ignored) and are filtered by whole skill, ignoring case.
- **Status:** Inactive interviewers disappear from the scheduling pick list and the scheduling API refuses them for new interviews. Deactivating someone with upcoming interviews first answers 409 listing them; the UI shows that list and asks to confirm, then sends `acknowledge`. They keep those interviews until TA reschedules.
- **Availability:** same rules as scheduling (booked as lead or panel member, free gaps within 09:00 to 19:00 local time) for any chosen day.
- **Upcoming and history:** paged lists of scheduled-from-now and completed interviews, each marked Lead or Panel.
- **Linking:** only users who are active, have the Interviewer role and are not linked elsewhere can be chosen. Once linked, that person signs in and sees their own interviews through the existing scoping.
- **Audit:** create, each changed field, activate and deactivate.
- **Panels:** panel members are chosen when scheduling (module 04); the module 07 screens show each person's panel work.
- **Deferred:** a personal "my schedule" page for interviewers (they already see their interviews on the dashboard and calendar); the menu entry stays Admin and TA.

