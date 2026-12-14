import type { Db } from '../database.js';

/** When a refresh token was exchanged for a new one. Presenting it again later means it leaked (reuse detection). */
export function up(db: Db): void {
  db.exec(`ALTER TABLE refresh_tokens ADD COLUMN rotated_at TEXT;`);
}
