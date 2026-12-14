import { Router } from 'express';
import type { Db } from '../db/database.js';
import { env } from '../config/env.js';
import { getTimezone, nowUtc } from '../utils/time.js';

export function healthRoutes(db: Db): Router {
  const router = Router();
  router.get('/health', (_req, res) => {
    const dbOk = (db.prepare('SELECT 1 AS ok').get() as { ok: number }).ok === 1;
    res.json({
      status: dbOk ? 'UP' : 'DOWN',
      database: { name: env.databaseName, engine: 'sqlite-in-memory', status: dbOk ? 'UP' : 'DOWN' },
      timezone: getTimezone(db),
      serverTimeUtc: nowUtc(),
    });
  });
  return router;
}
