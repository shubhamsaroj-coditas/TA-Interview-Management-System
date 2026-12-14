import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { notFound } from '../errors/AppError.js';
import { authenticate } from '../security/auth.js';
import { interviewDetail, listInterviews, summary } from '../services/dashboardService.js';
import { buildPage, paginationQuery } from '../utils/pagination.js';
import { idParam } from '../validation/common.js';
import { validate } from '../validation/validate.js';

const listQuery = paginationQuery.extend({
  scope: z.enum(['today', 'upcoming']).default('today'),
  q: z.string().trim().max(100).optional(),
  status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW']).optional(),
  departmentId: z.coerce.number().int().positive().optional(),
  interviewerId: z.coerce.number().int().positive().optional(),
  mode: z.enum(['ONLINE', 'OFFLINE']).optional(),
});

/** Dashboard data for every signed-in role. Interviewers automatically get only their own interviews. */
export function dashboardRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db));

  router.get('/summary', (req, res) => {
    res.json(summary(db, req.user!));
  });

  router.get('/interviews', validate({ query: listQuery }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof listQuery>;
    const { rows, total } = listInterviews(db, req.user!, q);
    res.json(buildPage(rows, total, q.page, q.size));
  });

  router.get('/interviews/:id', validate({ params: idParam }), (req, res) => {
    const detail = interviewDetail(db, req.user!, Number(req.params.id));
    if (!detail) throw notFound('Interview not found');
    res.json(detail);
  });

  return router;
}
