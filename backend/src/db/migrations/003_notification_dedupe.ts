import type { Db } from '../database.js';

/** A key that makes one alert fire once per recipient (for example a long wait for one visit). */
export function up(db: Db): void {
  db.exec(`
    ALTER TABLE notifications ADD COLUMN dedupe_key TEXT;
    CREATE UNIQUE INDEX idx_notifications_dedupe ON notifications(recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
  `);
}
