import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { authenticate } from '../security/auth.js';
import { validate } from '../validation/validate.js';
import { buildPage, orderBy, paginationQuery } from '../utils/pagination.js';
import { getTimezone, formatInZone } from '../utils/time.js';

const listQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

const SORTABLE = { name: 'name', createdAt: 'created_at', id: 'id' };

/** Departments are reference data used by many modules; this read-only list is the shared lookup. */
export function departmentRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db));

  router.get('/', validate({ query: listQuery }), (req, res) => {
    const { page, size, sort, q, active } = req.query as unknown as z.infer<typeof listQuery>;
    const where: string[] = [];
    const params: unknown[] = [];
    if (q) {
      where.push('name LIKE ?');
      params.push(`%${q}%`);
    }
    if (active !== undefined) {
      where.push('active = ?');
      params.push(active ? 1 : 0);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM departments ${clause}`).get(...params) as { n: number }).n;
    const rows = db
      .prepare(
        `SELECT id, name, active, created_at AS createdAt, updated_at AS updatedAt FROM departments ${clause}
         ORDER BY ${orderBy(sort, SORTABLE, { field: 'name', dir: 'ASC' })} LIMIT ? OFFSET ?`,
      )
      .all(...params, size, (page - 1) * size) as Array<{ id: number; name: string; active: number; createdAt: string; updatedAt: string }>;
    const tz = getTimezone(db);
    res.json(
      buildPage(
        rows.map((r) => ({ ...r, active: !!r.active, createdAtLocal: formatInZone(r.createdAt, tz) })),
        total,
        page,
        size,
      ),
    );
  });

  return router;
}
