# Entity-relationship diagram

Generated from the live database schema (the SQLite tables created by the migrations in `backend/src/db/migrations`), so it matches the code. Open it in any Markdown viewer that renders Mermaid (GitHub, VS Code with a Mermaid extension, and so on).

Reading the diagram: `PK` primary key, `FK` foreign key, `UK` unique. A line `parent |o--o{ child` means the child may point to one parent or to none (optional foreign key); `parent ||--o{ child` means every child row must have a parent. The label is the foreign-key column.

```mermaid
erDiagram
  app_settings {
    TEXT setting_key PK
    TEXT value
    TEXT created_at
    TEXT updated_at
  }
  audit_logs {
    INTEGER id PK
    TEXT entity_type
    TEXT entity_id
    TEXT action
    TEXT field
    TEXT old_value
    TEXT new_value
    TEXT reason
    INTEGER performed_by FK
    TEXT performed_at
    TEXT created_at
  }
  candidate_attendance {
    INTEGER id PK
    INTEGER candidate_id FK
    TEXT visit_date
    TEXT entry_time
    TEXT exit_time
    TEXT visit_status
    INTEGER is_walk_in
    INTEGER added_by FK
    TEXT created_at
    TEXT updated_at
  }
  candidate_duplicate_dismissals {
    INTEGER candidate_a PK, FK
    INTEGER candidate_b PK, FK
    INTEGER dismissed_by FK
    TEXT created_at
  }
  candidates {
    INTEGER id PK
    TEXT candidate_code UK
    TEXT full_name
    TEXT email UK
    TEXT mobile
    TEXT mobile_normalized UK
    TEXT position
    INTEGER department_id FK
    REAL total_experience_years
    TEXT source
    TEXT resume_original_name
    TEXT resume_stored_name
    TEXT resume_content_type
    INTEGER resume_size_bytes
    INTEGER created_by FK
    TEXT created_at
    TEXT updated_at
  }
  departments {
    INTEGER id PK
    TEXT name UK
    INTEGER active
    TEXT created_at
    TEXT updated_at
  }
  interview_feedback {
    INTEGER id PK
    INTEGER interview_id FK
    INTEGER interviewer_id FK
    INTEGER technical_rating
    INTEGER communication_rating
    INTEGER problem_solving_rating
    INTEGER overall_rating
    TEXT comments
    TEXT recommendation
    TEXT submitted_at
    TEXT created_at
    TEXT updated_at
  }
  interview_panel_members {
    INTEGER interview_id PK, FK
    INTEGER interviewer_id PK, FK
    TEXT created_at
  }
  interview_schedule_history {
    INTEGER id PK
    INTEGER interview_id FK
    TEXT old_start
    TEXT new_start
    INTEGER old_interviewer_id FK
    INTEGER new_interviewer_id FK
    TEXT reason
    INTEGER changed_by FK
    TEXT created_at
  }
  interviewers {
    INTEGER id PK
    TEXT employee_id UK
    INTEGER user_id FK, UK
    TEXT name
    TEXT email UK
    TEXT contact
    INTEGER department_id FK
    TEXT designation
    TEXT skills
    TEXT status
    TEXT created_at
    TEXT updated_at
  }
  interviews {
    INTEGER id PK
    INTEGER candidate_id FK
    TEXT round_name
    INTEGER interviewer_id FK
    TEXT scheduled_start
    INTEGER expected_duration_min
    TEXT scheduled_end
    TEXT mode
    TEXT meeting_link
    TEXT room
    TEXT notes
    TEXT status
    TEXT actual_start
    TEXT actual_end
    INTEGER is_walk_in
    TEXT cancel_reason
    INTEGER created_by FK
    TEXT created_at
    TEXT updated_at
  }
  notifications {
    INTEGER id PK
    INTEGER recipient_user_id FK
    TEXT type
    TEXT title
    TEXT message
    TEXT link
    TEXT read_at
    TEXT created_at
    TEXT updated_at
    TEXT dedupe_key
  }
  refresh_tokens {
    INTEGER id PK
    INTEGER user_id FK
    TEXT token_hash UK
    TEXT expires_at
    TEXT revoked_at
    TEXT created_at
  }
  roles {
    INTEGER id PK
    TEXT name UK
    TEXT description
    TEXT created_at
    TEXT updated_at
  }
  user_roles {
    INTEGER user_id PK, FK
    INTEGER role_id PK, FK
    TEXT created_at
  }
  users {
    INTEGER id PK
    TEXT full_name
    TEXT email UK
    TEXT password_hash
    INTEGER active
    TEXT last_login_at
    TEXT created_at
    TEXT updated_at
  }
  users |o--o{ audit_logs : "performed_by"
  users |o--o{ candidate_attendance : "added_by"
  candidates ||--o{ candidate_attendance : "candidate_id"
  users |o--o{ candidate_duplicate_dismissals : "dismissed_by"
  candidates ||--o{ candidate_duplicate_dismissals : "candidate_b"
  candidates ||--o{ candidate_duplicate_dismissals : "candidate_a"
  users |o--o{ candidates : "created_by"
  departments |o--o{ candidates : "department_id"
  interviewers ||--o{ interview_feedback : "interviewer_id"
  interviews ||--o{ interview_feedback : "interview_id"
  interviewers ||--o{ interview_panel_members : "interviewer_id"
  interviews ||--o{ interview_panel_members : "interview_id"
  users |o--o{ interview_schedule_history : "changed_by"
  interviewers |o--o{ interview_schedule_history : "new_interviewer_id"
  interviewers |o--o{ interview_schedule_history : "old_interviewer_id"
  interviews ||--o{ interview_schedule_history : "interview_id"
  departments |o--o{ interviewers : "department_id"
  users |o--o{ interviewers : "user_id"
  users |o--o{ interviews : "created_by"
  interviewers |o--o{ interviews : "interviewer_id"
  candidates ||--o{ interviews : "candidate_id"
  users ||--o{ notifications : "recipient_user_id"
  users ||--o{ refresh_tokens : "user_id"
  roles ||--o{ user_roles : "role_id"
  users ||--o{ user_roles : "user_id"
```

## What each table holds

| Table | Purpose |
|---|---|
| `users`, `roles`, `user_roles` | Login accounts and their roles (Admin, TA, Reception, Interviewer). A user can hold several roles |
| `refresh_tokens` | Rotating refresh tokens so a session can be ended |
| `departments` | Reference list used by candidates and interviewers |
| `candidates` | People being interviewed; resume file details; unique email and normalised mobile |
| `candidate_duplicate_dismissals` | Pairs a reviewer decided are not duplicates |
| `interviewers` | Interviewer profiles; `user_id` optionally links a login |
| `interviews` | One row per round for a candidate; lead interviewer; planned and actual times; status |
| `interview_panel_members` | Extra interviewers on an interview (many to many) |
| `interview_schedule_history` | Every reschedule with the old and new time or interviewer and the reason |
| `candidate_attendance` | One visit per candidate per day: entry, exit, visit status, walk-in flag |
| `interview_feedback` | Ratings, comments and recommendation; one row per interviewer per interview (unique pair) |
| `notifications` | In-app notifications per user; `dedupe_key` makes an alert fire once |
| `audit_logs` | Append-only record of who changed what, with old and new values |
| `app_settings` | Key-value settings (timezone, thresholds, Reception walk-in switch, no-show grace) |

## Rules the schema enforces

- All timestamps are stored as UTC text (`YYYY-MM-DDTHH:MM:SS.sssZ`); display timezone is a setting.
- Foreign keys are switched on. Ratings are limited to 1 to 5, statuses and recommendations to fixed lists (`CHECK` constraints).
- `UNIQUE(candidate_id, visit_date)` allows one visit per candidate per day. `UNIQUE(interview_id, interviewer_id)` allows one feedback per person per interview.
- The database is in memory (SQLite), so it is recreated empty on every start.
