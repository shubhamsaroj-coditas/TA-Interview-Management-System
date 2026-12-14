import Database from 'better-sqlite3';

export type Db = Database.Database;

/**
 * Creates the application database: SQLite, in-memory.
 * All data is lost when the process stops, so schema and reference data are rebuilt on every start.
 */
export function createDatabase(): Db {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  return db;
}
