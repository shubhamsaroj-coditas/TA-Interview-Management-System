import { env } from './config/env.js';
import { createDatabase, type Db } from './db/database.js';
import { runMigrations } from './db/migrate.js';
import { seedReferenceData, type SeedResult } from './db/seed.js';
import { seedDemoData, type DemoResult } from './db/demoData.js';

/**
 * Builds a ready-to-use database: schema + reference data (+ optional demo data).
 * Used by the server and by tests.
 */
export function bootstrapDatabase(
  overrides: { adminPassword?: string; adminEmail?: string; demoData?: boolean; demoPassword?: string } = {},
): { db: Db; seed: SeedResult; demo?: DemoResult } {
  const db = createDatabase();
  runMigrations(db);
  const seed = seedReferenceData(db, {
    adminEmail: overrides.adminEmail ?? env.adminEmail,
    adminPassword: overrides.adminPassword ?? env.adminPassword,
    timezone: env.defaultTimezone,
  });
  const wantDemo = overrides.demoData ?? env.seedDemoData;
  const demo = wantDemo ? seedDemoData(db, env.defaultTimezone, overrides.demoPassword ?? env.demoPassword) : undefined;
  return { db, seed, demo };
}
