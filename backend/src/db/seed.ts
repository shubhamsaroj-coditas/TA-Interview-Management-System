import crypto from 'node:crypto';
import type { Db } from './database.js';
import { hashPassword } from '../security/passwords.js';

export const ROLE_NAMES = ['ADMIN', 'TA', 'RECEPTION', 'INTERVIEWER'] as const;
export type RoleName = (typeof ROLE_NAMES)[number];

const ROLES: Array<[RoleName, string]> = [
  ['ADMIN', 'Full application access'],
  ['TA', 'Talent Acquisition team'],
  ['RECEPTION', 'Reception / Front desk'],
  ['INTERVIEWER', 'Interviewer / Panel member'],
];

const DEPARTMENTS = ['Engineering', 'Human Resources', 'Finance', 'Sales', 'Marketing', 'Operations', 'Product', 'Design'];

export const DEFAULT_SETTINGS: Record<string, string> = {
  timezone: 'Asia/Kolkata',
  waiting_threshold_minutes: '15',
  reception_can_add_walkins: 'false',
  no_show_grace_minutes: '30',
};

export interface SeedOptions {
  adminEmail: string;
  adminPassword?: string;
  timezone?: string;
}

export interface SeedResult {
  adminEmail: string;
  /** Only set when a password was generated, so it can be shown once at startup. */
  generatedAdminPassword?: string;
}

/**
 * Reference data the application cannot work without. Idempotent.
 * Runs on every start because the database is in-memory. This is not demo data.
 */
export function seedReferenceData(db: Db, options: SeedOptions): SeedResult {
  const insertRole = db.prepare('INSERT OR IGNORE INTO roles (name, description) VALUES (?, ?)');
  const insertDept = db.prepare('INSERT OR IGNORE INTO departments (name) VALUES (?)');
  const insertSetting = db.prepare('INSERT OR IGNORE INTO app_settings (setting_key, value) VALUES (?, ?)');

  const result: SeedResult = { adminEmail: options.adminEmail };

  db.transaction(() => {
    for (const [name, description] of ROLES) insertRole.run(name, description);
    for (const name of DEPARTMENTS) insertDept.run(name);
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      insertSetting.run(key, key === 'timezone' && options.timezone ? options.timezone : value);
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(options.adminEmail);
    if (!existing) {
      let password = options.adminPassword;
      if (!password) {
        password = crypto.randomBytes(12).toString('base64url');
        result.generatedAdminPassword = password;
      }
      const info = db
        .prepare('INSERT INTO users (full_name, email, password_hash) VALUES (?, ?, ?)')
        .run('System Administrator', options.adminEmail, hashPassword(password));
      const role = db.prepare("SELECT id FROM roles WHERE name = 'ADMIN'").get() as { id: number };
      db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(info.lastInsertRowid, role.id);
    }
  })();

  return result;
}
