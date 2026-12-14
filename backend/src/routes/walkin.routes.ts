import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { forbidden } from '../errors/AppError.js';
import { authenticate, requireRole } from '../security/auth.js';
import { canAddWalkIn, findExisting, listWalkIns, registerWalkIn } from '../services/walkInService.js';
import { buildPage, paginationQuery } from '../utils/pagination.js';
import { emailField, mobileField, ymd } from '../validation/common.js';
import { validate } from '../validation/validate.js';

const text = (label: string, max: number) => z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`).max(max, `${label} must be at most ${max} characters`);
const id = z.coerce.number().int().positive();

// No arrival time is accepted: the server clock is the only source.
const body = z.object({
  fullName: text('Full name', 100).min(2, 'Enter the full name'),
  email: emailField,
  mobile: mobileField,
  position: text('Position', 100),
  departmentId: id.nullable().optional(),
  interviewerId: id.nullable().optional(),
  panelIds: z.array(id).max(10, 'At most 10 panel members').default([]),
  round: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(1000, 'Notes must be at most 1000 characters').nullable().optional(),
}).superRefine((v, ctx) => {
  if (v.interviewerId && v.panelIds.includes(v.interviewerId)) ctx.addIssue({ code: 'custom', path: ['panelIds'], message: 'The interviewer cannot also be a panel member' });
});

const listQuery = paginationQuery.extend({ from: ymd.optional(), to: ymd.optional(), q: z.string().trim().max(100).optional() });
const matchQuery = z.object({ email: z.string().trim().max(200).default(''), mobile: z.string().trim().max(30).default('') });

export function walkInRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db));

  /** Lets the UI show or hide the button; the POST enforces the same rule. */
  router.get('/permission', (req, res) => {
    res.json({ canAdd: canAddWalkIn(db, req.user!) });
  });

  router.get('/', requireRole('ADMIN', 'TA', 'RECEPTION'), validate({ query: listQuery }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof listQuery>;
    const { content, total } = listWalkIns(db, q);
    res.json(buildPage(content, total, q.page, q.size));
  });

  /** "Is this person already in the system?" Only for users who may register walk-ins, and only name, ID and position come back. */
  router.get('/match', validate({ query: matchQuery }), (req, res) => {
    if (!canAddWalkIn(db, req.user!)) throw forbidden('You are not allowed to register walk-in candidates');
    const { email, mobile } = req.query as unknown as z.infer<typeof matchQuery>;
    const emailOk = emailField.safeParse(email).success;
    const mobileOk = mobileField.safeParse(mobile).success;
    res.json({ candidate: emailOk || mobileOk ? findExisting(db, emailOk ? email.toLowerCase() : '', mobileOk ? mobile : '') : null });
  });

  router.post('/', validate({ body }), (req, res) => {
    res.status(201).json(registerWalkIn(db, req.user!, req.body));
  });

  return router;
}
