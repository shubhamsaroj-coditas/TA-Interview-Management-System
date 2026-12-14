import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { conflict, notFound } from '../errors/AppError.js';
import { authenticate, requireRole } from '../security/auth.js';
import { interviewCancelled } from '../services/notificationService.js';
import { recordAudit } from '../utils/audit.js';
import { idParam, ymd } from '../validation/common.js';
import { validate } from '../validation/validate.js';
import { paginationQuery, buildPage } from '../utils/pagination.js';
import { availability, calendar, createInterview, getInterview, listInterviews, rescheduleInterview, searchCandidates } from '../services/schedulingService.js';

const cancelBody = z.object({
  reason: z.string().trim().min(3, 'Enter a reason of at least 3 characters').max(500, 'Reason must be at most 500 characters'),
});

const startField = z.string().datetime({ offset: true, message: 'Enter a valid date and time' }).transform((v) => new Date(v).toISOString());
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);

const scheduleShape = {
  interviewerId: z.coerce.number().int().positive('Choose an interviewer'),
  panelIds: z.array(z.coerce.number().int().positive()).max(10, 'At most 10 panel members').default([]),
  start: startField,
  durationMin: z.coerce.number().int('Duration must be a whole number of minutes').min(5, 'Duration must be at least 5 minutes').max(480, 'Duration must be at most 8 hours'),
  mode: z.enum(['ONLINE', 'OFFLINE'], { message: 'Choose Online or Offline' }),
  meetingLink: optionalText(500),
  room: optionalText(200),
};

/** Cross-field rules: location by mode, and the lead interviewer is not also on the panel. */
const crossChecks = (v: { mode: string; meetingLink: string | null; room: string | null; interviewerId: number; panelIds: number[] }, ctx: z.RefinementCtx) => {
  if (v.mode === 'ONLINE') {
    if (!v.meetingLink) ctx.addIssue({ code: 'custom', path: ['meetingLink'], message: 'A meeting link is required for online interviews' });
    else if (!/^https?:\/\/\S+$/i.test(v.meetingLink)) ctx.addIssue({ code: 'custom', path: ['meetingLink'], message: 'Enter a link starting with http:// or https://' });
  }
  if (v.mode === 'OFFLINE' && !v.room) ctx.addIssue({ code: 'custom', path: ['room'], message: 'A room or location is required for offline interviews' });
  if (v.panelIds.includes(v.interviewerId)) ctx.addIssue({ code: 'custom', path: ['panelIds'], message: 'The interviewer cannot also be a panel member' });
};

const createBody = z
  .object({ candidateId: z.coerce.number().int().positive('Choose a candidate'), round: z.string().trim().min(1, 'Enter the interview round').max(100), notes: optionalText(1000), ...scheduleShape })
  .superRefine(crossChecks);
const rescheduleBody = z
  .object({ ...scheduleShape, reason: z.string().trim().min(3, 'Enter a reason of at least 3 characters').max(500, 'Reason must be at most 500 characters') })
  .superRefine(crossChecks);

const listQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW']).optional(),
  from: ymd.optional(),
  to: ymd.optional(),
  interviewerId: z.coerce.number().int().positive().optional(),
  candidateId: z.coerce.number().int().positive().optional(),
});
const MAX_CALENDAR_DAYS = 93;
const calendarQuery = z
  .object({ from: ymd, to: ymd })
  .refine((v) => v.from <= v.to, { message: 'from must not be after to', path: ['to'] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= MAX_CALENDAR_DAYS, { message: `Choose a range of at most ${MAX_CALENDAR_DAYS} days`, path: ['to'] });
const availabilityQuery = z.object({ interviewerId: z.coerce.number().int().positive(), date: ymd });

/**
 * Interview actions. Cancelling lives here because the dashboard needs it; scheduling and rescheduling
 * (with conflict detection and history) are added by the Interview Scheduling module.
 */
export function interviewRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db));

  // Reads: every role, automatically limited to what the user may see (interviewers: their own).
  router.get('/', validate({ query: listQuery }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof listQuery>;
    const { rows, total } = listInterviews(db, req.user!, q);
    res.json(buildPage(rows, total, q.page, q.size));
  });
  router.get('/calendar', validate({ query: calendarQuery }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof calendarQuery>;
    res.json(calendar(db, req.user!, q.from, q.to));
  });
  router.get('/availability', requireRole('ADMIN', 'TA', 'RECEPTION'), validate({ query: availabilityQuery }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof availabilityQuery>;
    res.json(availability(db, q.interviewerId, q.date));
  });
  router.get('/:id', validate({ params: idParam }), (req, res) => {
    res.json(getInterview(db, req.user!, Number(req.params.id)));
  });

  // Writes: Admin and TA only. Conflicts are rejected for everyone, Admin included.
  router.post('/', requireRole('ADMIN', 'TA'), validate({ body: createBody }), (req, res) => {
    const id = createInterview(db, req.user!, req.body);
    res.status(201).json(getInterview(db, req.user!, id));
  });
  router.post('/:id/reschedule', requireRole('ADMIN', 'TA'), validate({ params: idParam, body: rescheduleBody }), (req, res) => {
    const id = Number(req.params.id);
    rescheduleInterview(db, req.user!, id, req.body);
    res.json(getInterview(db, req.user!, id));
  });

  router.post('/:id/cancel', requireRole('ADMIN', 'TA'), validate({ params: idParam, body: cancelBody }), (req, res) => {
    const id = Number(req.params.id);
    const { reason } = req.body as z.infer<typeof cancelBody>;
    const row = db.prepare('SELECT status FROM interviews WHERE id = ?').get(id) as { status: string } | undefined;
    if (!row) throw notFound('Interview not found');
    if (row.status !== 'SCHEDULED') throw conflict('Only scheduled interviews can be cancelled');

    db.transaction(() => {
      db.prepare(`UPDATE interviews SET status = 'CANCELLED', cancel_reason = ? WHERE id = ?`).run(reason, id);
      recordAudit(db, { entityType: 'Interview', entityId: id, action: 'CANCEL', field: 'status', oldValue: row.status, newValue: 'CANCELLED', reason, performedBy: req.user!.id });
      interviewCancelled(db, id, req.user!.id, reason);
    })();
    res.json({ id, status: 'CANCELLED', cancelReason: reason });
  });

  return router;
}

/** Small read-only lists used by filter dropdowns. Full management APIs belong to their own modules. */
export function lookupRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db), requireRole('ADMIN', 'TA', 'RECEPTION'));
  router.get('/interviewers', (_req, res) => {
    res.json(db.prepare(`SELECT id, name FROM interviewers WHERE status = 'ACTIVE' ORDER BY name`).all());
  });
  router.get('/candidates', requireRole('ADMIN', 'TA'), validate({ query: z.object({ q: z.string().trim().max(100).default('') }) }), (req, res) => {
    res.json(searchCandidates(db, (req.query as { q: string }).q));
  });
  return router;
}
