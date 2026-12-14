import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { authenticate, requireRole } from '../security/auth.js';
import {
  allSkills, assertCanView, availability, cleanSkills, createInterviewer, getInterviewer, interviewsOf, linkableUsers, listInterviewers, setInterviewerStatus, updateInterviewer,
} from '../services/interviewerService.js';
import { buildPage, paginationQuery } from '../utils/pagination.js';
import { emailField, idParam, mobileField, ymd } from '../validation/common.js';
import { validate } from '../validation/validate.js';

const text = (label: string, max: number) => z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`).max(max, `${label} must be at most ${max} characters`);
const opt = (max: number) => z.string().trim().max(max, `Must be at most ${max} characters`).nullable().optional().transform((v) => v || null);

const body = z.object({
  employeeId: text('Employee ID', 30).regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dot, dash or underscore'),
  name: text('Name', 100).min(2, 'Enter the full name'),
  email: emailField,
  contact: z.union([mobileField, z.literal(''), z.null()]).optional().transform((v) => v || null),
  departmentId: z.coerce.number().int().positive().nullable().optional(),
  designation: opt(100),
  skills: z.array(z.string().trim().max(40, 'A skill must be at most 40 characters').refine((s) => !s.includes(','), 'A skill cannot contain a comma')).max(20, 'At most 20 skills').default([]).transform(cleanSkills),
  userId: z.coerce.number().int().positive().nullable().optional(),
});
const statusBody = z.object({ active: z.boolean({ error: 'active must be true or false' }), acknowledge: z.boolean().optional() });
const listQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  departmentId: z.coerce.number().int().positive().optional(),
  skill: z.string().trim().max(40).optional(),
});
const interviewsQuery = paginationQuery.extend({ type: z.enum(['upcoming', 'completed']).default('upcoming') });
const availQuery = z.object({ date: ymd });

/**
 * Interviewer and panel management. Admin and TA manage; linking a login account is Admin only. An interviewer can read
 * only their own record, schedule and history.
 */
export function interviewerRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db));
  const manage = requireRole('ADMIN', 'TA');

  router.get('/', manage, validate({ query: listQuery }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof listQuery>;
    const { rows, total } = listInterviewers(db, q);
    res.json(buildPage(rows, total, q.page, q.size));
  });
  router.get('/skills', manage, (_req, res) => { res.json(allSkills(db)); });
  router.get('/linkable-users', requireRole('ADMIN'), (req, res) => {
    res.json(linkableUsers(db, req.query['for'] ? Number(req.query['for']) : undefined));
  });
  router.post('/', manage, validate({ body }), (req, res) => {
    const id = createInterviewer(db, req.user!, req.body);
    res.status(201).json(getInterviewer(db, id));
  });

  router.get('/:id', validate({ params: idParam }), (req, res) => {
    const id = Number(req.params.id);
    assertCanView(db, req.user!, id);
    res.json(getInterviewer(db, id));
  });
  router.put('/:id', manage, validate({ params: idParam, body }), (req, res) => {
    const id = Number(req.params.id);
    updateInterviewer(db, req.user!, id, req.body);
    res.json(getInterviewer(db, id));
  });
  router.patch('/:id/status', manage, validate({ params: idParam, body: statusBody }), (req, res) => {
    res.json(setInterviewerStatus(db, req.user!, Number(req.params.id), req.body.active, !!req.body.acknowledge));
  });
  router.get('/:id/availability', validate({ params: idParam, query: availQuery }), (req, res) => {
    const id = Number(req.params.id);
    assertCanView(db, req.user!, id);
    res.json(availability(db, id, (req.query as { date: string }).date));
  });
  router.get('/:id/interviews', validate({ params: idParam, query: interviewsQuery }), (req, res) => {
    const id = Number(req.params.id);
    assertCanView(db, req.user!, id);
    const q = req.query as unknown as z.infer<typeof interviewsQuery>;
    const { rows, total } = interviewsOf(db, id, q.type, q.page, q.size);
    res.json(buildPage(rows, total, q.page, q.size));
  });

  return router;
}
