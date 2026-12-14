import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { authenticate, requireRole } from '../security/auth.js';
import { feedbackById, feedbackForCandidate, feedbackForInterview, listFeedback, pendingFeedback, submitFeedback } from '../services/feedbackService.js';
import { buildPage, paginationQuery } from '../utils/pagination.js';
import { idParam, ymd } from '../validation/common.js';
import { validate } from '../validation/validate.js';

const rating = (label: string) =>
  z.coerce.number({ error: `${label} rating is required` }).int(`${label} rating must be a whole number`).min(1, `${label} rating must be 1 to 5`).max(5, `${label} rating must be 1 to 5`);

// The submission time is never accepted from the client.
const body = z.object({
  interviewId: z.coerce.number({ error: 'Choose the interview' }).int().positive('Choose the interview'),
  technicalRating: rating('Technical skills'),
  communicationRating: rating('Communication'),
  problemSolvingRating: rating('Problem-solving'),
  overallRating: rating('Overall'),
  comments: z.string().trim().max(2000, 'Comments must be at most 2000 characters').nullable().optional(),
  recommendation: z.enum(['SELECTED', 'REJECTED', 'ON_HOLD', 'NEXT_ROUND'], { error: 'Choose a final recommendation' }),
});
const listQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  recommendation: z.enum(['SELECTED', 'REJECTED', 'ON_HOLD', 'NEXT_ROUND']).optional(),
  candidateId: z.coerce.number().int().positive().optional(),
  interviewId: z.coerce.number().int().positive().optional(),
  from: ymd.optional(),
  to: ymd.optional(),
});

/**
 * Interview feedback. Reception has no access. Admin and TA read everything; interviewers submit for interviews they
 * were on and read only what they wrote themselves. The service applies that to every read, so no filter can widen it.
 */
export function feedbackRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db), requireRole('ADMIN', 'TA', 'INTERVIEWER'));

  router.get('/', validate({ query: listQuery }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof listQuery>;
    const { rows, total } = listFeedback(db, req.user!, q);
    res.json(buildPage(rows, total, q.page, q.size));
  });
  router.get('/pending', requireRole('INTERVIEWER'), (req, res) => {
    res.json(pendingFeedback(db, req.user!));
  });
  router.get('/interview/:id', validate({ params: idParam }), (req, res) => {
    res.json(feedbackForInterview(db, req.user!, Number(req.params.id)));
  });
  router.get('/candidate/:id', validate({ params: idParam }), (req, res) => {
    res.json(feedbackForCandidate(db, req.user!, Number(req.params.id)));
  });
  router.get('/:id', validate({ params: idParam }), (req, res) => {
    res.json(feedbackById(db, req.user!, Number(req.params.id)));
  });
  router.post('/', requireRole('INTERVIEWER'), validate({ body }), (req, res) => {
    res.status(201).json(submitFeedback(db, req.user!, req.body));
  });

  return router;
}
