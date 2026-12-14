import type { Db } from '../database.js';

/** All timestamps are ISO-8601 UTC strings, e.g. 2026-12-14T09:30:00.000Z. */
const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
const TS = `TEXT NOT NULL DEFAULT ${NOW}`;

/** Tables that carry updated_at and need an automatic update trigger: [table, primary key column]. */
const UPDATED_AT_TABLES: Array<[string, string]> = [
  ['roles', 'id'],
  ['users', 'id'],
  ['departments', 'id'],
  ['candidates', 'id'],
  ['interviewers', 'id'],
  ['interviews', 'id'],
  ['candidate_attendance', 'id'],
  ['interview_feedback', 'id'],
  ['notifications', 'id'],
  ['app_settings', 'setting_key'],
];

const SCHEMA = `
CREATE TABLE roles (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE CHECK (name IN ('ADMIN','TA','RECEPTION','INTERVIEWER')),
  description TEXT,
  created_at  ${TS},
  updated_at  ${TS}
);

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  last_login_at TEXT,
  created_at    ${TS},
  updated_at    ${TS}
);

CREATE TABLE user_roles (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id    INTEGER NOT NULL REFERENCES roles(id),
  created_at ${TS},
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX idx_user_roles_role ON user_roles(role_id);

CREATE TABLE refresh_tokens (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at ${TS}
);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens(user_id);

CREATE TABLE departments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL COLLATE NOCASE UNIQUE,
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at ${TS},
  updated_at ${TS}
);

CREATE TABLE candidates (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_code         TEXT NOT NULL UNIQUE,
  full_name              TEXT NOT NULL,
  email                  TEXT NOT NULL COLLATE NOCASE UNIQUE,
  mobile                 TEXT NOT NULL,
  mobile_normalized      TEXT NOT NULL UNIQUE,
  position               TEXT NOT NULL,
  department_id          INTEGER REFERENCES departments(id),
  total_experience_years REAL CHECK (total_experience_years IS NULL OR total_experience_years >= 0),
  source                 TEXT,
  resume_original_name   TEXT,
  resume_stored_name     TEXT,
  resume_content_type    TEXT,
  resume_size_bytes      INTEGER,
  created_by             INTEGER REFERENCES users(id),
  created_at             ${TS},
  updated_at             ${TS}
);
CREATE INDEX idx_candidates_name       ON candidates(full_name);
CREATE INDEX idx_candidates_position   ON candidates(position);
CREATE INDEX idx_candidates_department ON candidates(department_id);

CREATE TABLE interviewers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id   TEXT NOT NULL UNIQUE,
  user_id       INTEGER UNIQUE REFERENCES users(id),
  name          TEXT NOT NULL,
  email         TEXT NOT NULL COLLATE NOCASE UNIQUE,
  contact       TEXT,
  department_id INTEGER REFERENCES departments(id),
  designation   TEXT,
  skills        TEXT,
  status        TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at    ${TS},
  updated_at    ${TS}
);
CREATE INDEX idx_interviewers_department ON interviewers(department_id);
CREATE INDEX idx_interviewers_status     ON interviewers(status);

CREATE TABLE interviews (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id          INTEGER NOT NULL REFERENCES candidates(id),
  round_name            TEXT NOT NULL,
  interviewer_id        INTEGER REFERENCES interviewers(id),
  scheduled_start       TEXT,
  expected_duration_min INTEGER CHECK (expected_duration_min IS NULL OR expected_duration_min > 0),
  scheduled_end         TEXT,
  mode                  TEXT CHECK (mode IS NULL OR mode IN ('ONLINE','OFFLINE')),
  meeting_link          TEXT,
  room                  TEXT,
  notes                 TEXT,
  status                TEXT NOT NULL DEFAULT 'SCHEDULED'
                        CHECK (status IN ('SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED','NO_SHOW')),
  actual_start          TEXT,
  actual_end            TEXT,
  is_walk_in            INTEGER NOT NULL DEFAULT 0 CHECK (is_walk_in IN (0,1)),
  cancel_reason         TEXT,
  created_by            INTEGER REFERENCES users(id),
  created_at            ${TS},
  updated_at            ${TS}
);
CREATE INDEX idx_interviews_interviewer_start ON interviews(interviewer_id, scheduled_start);
CREATE INDEX idx_interviews_start             ON interviews(scheduled_start);
CREATE INDEX idx_interviews_candidate         ON interviews(candidate_id);
CREATE INDEX idx_interviews_status            ON interviews(status);

CREATE TABLE interview_panel_members (
  interview_id   INTEGER NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  interviewer_id INTEGER NOT NULL REFERENCES interviewers(id),
  created_at     ${TS},
  PRIMARY KEY (interview_id, interviewer_id)
);
CREATE INDEX idx_panel_interviewer ON interview_panel_members(interviewer_id);

CREATE TABLE interview_schedule_history (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  interview_id       INTEGER NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  old_start          TEXT,
  new_start          TEXT,
  old_interviewer_id INTEGER REFERENCES interviewers(id),
  new_interviewer_id INTEGER REFERENCES interviewers(id),
  reason             TEXT,
  changed_by         INTEGER REFERENCES users(id),
  created_at         ${TS}
);
CREATE INDEX idx_schedule_history_interview ON interview_schedule_history(interview_id);

CREATE TABLE candidate_attendance (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id),
  visit_date   TEXT NOT NULL,
  entry_time   TEXT,
  exit_time    TEXT,
  visit_status TEXT NOT NULL DEFAULT 'EXPECTED'
               CHECK (visit_status IN ('EXPECTED','ARRIVED','WAITING','IN_PROGRESS','COMPLETED','CHECKED_OUT','NO_SHOW','CANCELLED')),
  is_walk_in   INTEGER NOT NULL DEFAULT 0 CHECK (is_walk_in IN (0,1)),
  added_by     INTEGER REFERENCES users(id),
  created_at   ${TS},
  updated_at   ${TS},
  UNIQUE (candidate_id, visit_date)
);
CREATE INDEX idx_attendance_date   ON candidate_attendance(visit_date);
CREATE INDEX idx_attendance_status ON candidate_attendance(visit_status);

CREATE TABLE interview_feedback (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  interview_id       INTEGER NOT NULL REFERENCES interviews(id),
  interviewer_id     INTEGER NOT NULL REFERENCES interviewers(id),
  technical_rating   INTEGER NOT NULL CHECK (technical_rating BETWEEN 1 AND 5),
  communication_rating INTEGER NOT NULL CHECK (communication_rating BETWEEN 1 AND 5),
  problem_solving_rating INTEGER NOT NULL CHECK (problem_solving_rating BETWEEN 1 AND 5),
  overall_rating     INTEGER NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
  comments           TEXT,
  recommendation     TEXT NOT NULL CHECK (recommendation IN ('SELECTED','REJECTED','ON_HOLD','NEXT_ROUND')),
  submitted_at       ${TS},
  created_at         ${TS},
  updated_at         ${TS},
  UNIQUE (interview_id, interviewer_id)
);
CREATE INDEX idx_feedback_interview ON interview_feedback(interview_id);

CREATE TABLE notifications (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type              TEXT NOT NULL,
  title             TEXT NOT NULL,
  message           TEXT NOT NULL,
  link              TEXT,
  read_at           TEXT,
  created_at        ${TS},
  updated_at        ${TS}
);
CREATE INDEX idx_notifications_recipient ON notifications(recipient_user_id, read_at);

CREATE TABLE audit_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT,
  action       TEXT NOT NULL,
  field        TEXT,
  old_value    TEXT,
  new_value    TEXT,
  reason       TEXT,
  performed_by INTEGER REFERENCES users(id),
  performed_at ${TS},
  created_at   ${TS}
);
CREATE INDEX idx_audit_entity    ON audit_logs(entity_type, entity_id);
CREATE INDEX idx_audit_performed ON audit_logs(performed_at);

CREATE TABLE app_settings (
  setting_key TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  created_at  ${TS},
  updated_at  ${TS}
);
`;

export function up(db: Db): void {
  db.exec(SCHEMA);
  for (const [table, pk] of UPDATED_AT_TABLES) {
    // recursive_triggers is off by default, so this does not loop.
    db.exec(`
      CREATE TRIGGER trg_${table}_updated_at AFTER UPDATE ON ${table}
      FOR EACH ROW WHEN NEW.updated_at = OLD.updated_at
      BEGIN
        UPDATE ${table} SET updated_at = ${NOW} WHERE ${pk} = NEW.${pk};
      END;
    `);
  }
}
