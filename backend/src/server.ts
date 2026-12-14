import { createApp } from './app.js';
import { bootstrapDatabase } from './bootstrap.js';
import { env } from './config/env.js';
import { raiseLongWaitAlerts } from './services/notificationService.js';
import { purgeUploads } from './services/candidateService.js';

purgeUploads(); // the database is in memory, so resumes from a previous run are orphans
const { db, seed, demo } = bootstrapDatabase();
const app = createApp({ db });

// Long-wait alerts: checked every minute; each visit alerts once.
setInterval(() => {
  try { raiseLongWaitAlerts(db); } catch (e) { console.error('Long-wait check failed:', (e as Error).message); }
}, 60_000).unref();

app.listen(env.port, () => {
  console.log(`TA-IMS API listening on http://localhost:${env.port}  (docs: /api/docs)`);
  console.log(`Database: ${env.databaseName} (SQLite, in-memory: data is lost on restart)`);
  console.log(`Admin login: ${seed.adminEmail}`);
  if (seed.generatedAdminPassword) {
    console.log(`Generated admin password (shown once): ${seed.generatedAdminPassword}`);
  }
  if (demo) {
    console.log('DEMO DATA loaded (SEED_DEMO_DATA=true). Demo users: ' + demo.users.map((u) => `${u.email} (${u.role})`).join(', '));
    if (demo.generatedPassword) console.log(`Demo users password (shown once): ${demo.generatedPassword}`);
  }
});
