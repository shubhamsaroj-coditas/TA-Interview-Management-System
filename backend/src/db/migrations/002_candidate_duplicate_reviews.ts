import type { Db } from '../database.js';

/** Pairs of candidates a reviewer has decided are NOT duplicates, so they stop being flagged. */
export function up(db: Db): void {
  db.exec(`
    CREATE TABLE candidate_duplicate_dismissals (
      candidate_a  INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      candidate_b  INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
      dismissed_by INTEGER REFERENCES users(id),
      created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (candidate_a, candidate_b),
      CHECK (candidate_a < candidate_b)
    );
  `);
}
