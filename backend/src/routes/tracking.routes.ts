import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { authenticate, requireRole } from '../security/auth.js';
import {
  checkIn, checkOut, correctTime, endInterview, listTracking, markNoShow, startInterview, trackingRow, visitHistory,
} from '../services/trackingService.js';
import { buildPage, paginationQuery } from '../utils/pagination.js';
import { idParam } from '../validation/common.js';
import { validate } from '../validation/validate.js';

const listQuery = paginationQuery.extend({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format yyyy-mm-dd').optional(),
  q: z.string().trim().max(100).optional(),
  position: z.string().trim().max(100).optional(),
  status: z.enum(['EXPECTED', 'ARRIVED', 'WAITING', 'IN_PROGRESS', 'COMPLETED', 'CHECKED_OUT', 'NO_SHOW', 'CANCELLED']).optional(),
});

const interviewBody = z.object({ interviewId: z.coerce.number().int().positive() });

// No time is accepted in the event bodies: the server clock is the only source of timestamps.
const correctionBody = z.object({
  field: z.enum(['entryTime', 'exitTime', 'interviewStart', 'interviewEnd']),
  value: z
    .string()
    .datetime({ message: 'Enter a valid date and time' })
    .transform((v) => new Date(v).toISOString()),
  interviewId: z.coerce.number().int().positive().optional(),
  reason: z.string().trim().min(3, 'Enter a reason of at least 3 characters').max(500, 'Reason must be at most 500 characters'),
});

/**
 * Entry and exit tracking. Check-in/out and No Show: Admin, TA, Reception. Start/end of an interview: Admin, TA, and
 * an interviewer assigned to it. Corrections: Admin only. Everything is also enforced server-side per record.
 */
export function trackingRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db));
  const front = requireRole('ADMIN', 'TA', 'RECEPTION');

  router.get('/', validate({ query: listQuery }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof listQuery>;
    const { rows, total, date, threshold, timezone } = listTracking(db, req.user!, q);
    res.json({ ...buildPage(rows, total, q.page, q.size), date, waitingThresholdMinutes: threshold, timezone });
  });

  router.post('/:id/check-in', front, validate({ params: idParam }), (req, res) => {
    const v = checkIn(db, req.user!, Number(req.params.id));
    res.json(trackingRow(db, req.user!, v.id));
  });
  router.post('/:id/check-out', front, validate({ params: idParam }), (req, res) => {
    const v = checkOut(db, req.user!, Number(req.params.id));
    res.json(trackingRow(db, req.user!, v.id));
  });
  router.post('/:id/no-show', front, validate({ params: idParam }), (req, res) => {
    const v = markNoShow(db, req.user!, Number(req.params.id));
    res.json(trackingRow(db, req.user!, v.id));
  });
  router.post('/:id/start', requireRole('ADMIN', 'TA', 'INTERVIEWER'), validate({ params: idParam, body: interviewBody }), (req, res) => {
    const v = startInterview(db, req.user!, Number(req.params.id), req.body.interviewId);
    res.json(trackingRow(db, req.user!, v.id));
  });
  router.post('/:id/end', requireRole('ADMIN', 'TA', 'INTERVIEWER'), validate({ params: idParam, body: interviewBody }), (req, res) => {
    const v = endInterview(db, req.user!, Number(req.params.id), req.body.interviewId);
    res.json(trackingRow(db, req.user!, v.id));
  });

  router.patch('/:id/times', requireRole('ADMIN'), validate({ params: idParam, body: correctionBody }), (req, res) => {
    const v = correctTime(db, req.user!, Number(req.params.id), req.body);
    res.json(trackingRow(db, req.user!, v.id));
  });
  router.get('/:id/history', requireRole('ADMIN', 'TA'), validate({ params: idParam }), (req, res) => {
    res.json(visitHistory(db, Number(req.params.id)));
  });

  return router;
}
