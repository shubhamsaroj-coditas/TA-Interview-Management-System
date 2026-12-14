import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { badRequest } from '../errors/AppError.js';
import { authenticate, requireRole } from '../security/auth.js';
import { buildReport, INTERVIEW_STATUSES, REPORT_KEYS, toCsv, toXlsx, type ReportKey } from '../services/reportService.js';
import { recordAudit } from '../utils/audit.js';
import { buildPage } from '../utils/pagination.js';
import { ymd } from '../validation/common.js';
import { validate } from '../validation/validate.js';
import { VISIT_STATUSES } from '../services/reportService.js';

const query = z.object({
  from: ymd.optional(),
  to: ymd.optional(),
  date: ymd.optional(),
  departmentId: z.coerce.number().int().positive().optional(),
  interviewerId: z.coerce.number().int().positive().optional(),
  status: z.enum([...INTERVIEW_STATUSES, ...VISIT_STATUSES] as [string, ...string[]]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
});
const params = z.object({ key: z.enum(REPORT_KEYS) });
const MAX_DAYS = 366;

/** Reports are for Admin and TA only. Exports use the same filters, so they match what is on screen. */
export function reportRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db), requireRole('ADMIN', 'TA'));

  router.get('/', (_req, res) => {
    res.json(REPORT_KEYS.map((key) => ({ key, group: group(key) })));
  });

  const run = (q: z.infer<typeof query>, key: ReportKey) => {
    if (q.from && q.to && q.from > q.to) throw badRequest('The start date must be on or before the end date');
    if (q.from && (Date.parse(q.to ?? new Date().toISOString().slice(0, 10)) - Date.parse(q.from)) / 86_400_000 > MAX_DAYS) throw badRequest(`Choose a range of at most ${MAX_DAYS} days`);
    return buildReport(db, key, q);
  };

  router.get('/:key', validate({ params, query }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof query>;
    const r = run(q, req.params.key as ReportKey);
    const start = (q.page - 1) * q.size;
    res.json({ ...r, rows: undefined, page: buildPage(r.rows.slice(start, start + q.size), r.rows.length, q.page, q.size) });
  });

  router.get('/:key/export', validate({ params, query: query.extend({ format: z.enum(['csv', 'xlsx']).default('csv') }) }), async (req, res) => {
    const q = req.query as unknown as z.infer<typeof query> & { format: 'csv' | 'xlsx' };
    const key = req.params.key as ReportKey;
    const r = run(q, key);
    recordAudit(db, { entityType: 'Report', entityId: 0, action: 'EXPORT', field: key, newValue: `${q.format}; ${r.from}..${r.to}; ${r.rows.length} rows`, performedBy: req.user!.id });
    const name = `${key}-${r.from}_to_${r.to}.${q.format}`;
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    if (q.format === 'csv') {
      res.type('text/csv; charset=utf-8').send(toCsv(r));
    } else {
      res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(await toXlsx(r));
    }
  });

  return router;
}

function group(key: ReportKey): string {
  if (['daily', 'weekly', 'monthly'].includes(key)) return 'Interviews';
  if (['attendance', 'no-show', 'walk-in'].includes(key)) return 'Candidates';
  if (['interviewer-wise', 'department-wise', 'round-wise'].includes(key)) return 'Breakdowns';
  return 'Time';
}
