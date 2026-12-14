import type { Db } from './database.js';
import * as m001 from './migrations/001_init_schema.js';
import * as m002 from './migrations/002_candidate_duplicate_reviews.js';
import * as m003 from './migrations/003_notification_dedupe.js';
import * as m004 from './migrations/004_refresh_token_rotation.js';

interface Migration {
  id: string;
  up: (db: Db) => void;
}

/** Add new migrations at the end. Never edit one that has already been released. */
export const migrations: Migration[] = [
  { id: '001_init_schema', up: m001.up },
  { id: '002_candidate_duplicate_reviews', up: m002.up },
  { id: '003_notification_dedupe', up: m003.up },
  { id: '004_refresh_token_rotation', up: m004.up },
];

export function runMigrations(db: Db): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`);
  const applied = new Set(
    (db.prepare('SELECT id FROM schema_migrations').all() as Array<{ id: string }>).map((r) => r.id),
  );
  const ran: string[] = [];
  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    db.transaction(() => {
      migration.up(db);
      db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run(migration.id);
    })();
    ran.push(migration.id);
  }
  return ran;
}
