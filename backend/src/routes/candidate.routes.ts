import fs from 'node:fs';
import express, { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { Db } from '../db/database.js';
import { badRequest } from '../errors/AppError.js';
import { authenticate, requireRole } from '../security/auth.js';
import {
  candidateInterviews, createCandidate, dismissDuplicate, duplicatePairs, getCandidate, listCandidates, mergeCandidates, resumeForDownload, saveResume, updateCandidate,
} from '../services/candidateService.js';
import { buildPage, paginationQuery } from '../utils/pagination.js';
import { emailField, idParam, mobileField, strictNumber } from '../validation/common.js';
import { validate } from '../validation/validate.js';

const text = (label: string, min: number, max: number) =>
  z.string({ error: `${label} is required` }).trim().min(min, `${label} is required`).max(max, `${label} must be at most ${max} characters`);

const candidateBody = z.object({
  fullName: text('Full name', 2, 100),
  email: emailField,
  mobile: mobileField,
  position: text('Position', 1, 100),
  departmentId: z.coerce.number().int().positive().nullable().optional(),
  totalExperienceYears: strictNumber('Experience must be a number').pipe(z.number().min(0, 'Experience cannot be negative').max(60, 'Experience must be at most 60 years')).nullable().optional(),
  source: z.string().trim().max(50).nullable().optional().transform((v) => v || null),
});

const listQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  position: z.string().trim().max(100).optional(),
  departmentId: z.coerce.number().int().positive().optional(),
  source: z.string().trim().max(50).optional(),
  minExperience: strictNumber().pipe(z.number().min(0)).optional(),
  maxExperience: strictNumber().pipe(z.number().min(0)).optional(),
});
const pairBody = z.object({ candidateId: z.coerce.number().int().positive(), otherId: z.coerce.number().int().positive() });
const mergeBody = z.object({ duplicateId: z.coerce.number().int().positive() });

/**
 * Candidate management. Admin and TA manage everything; Reception sees a short record for check-in; interviewers see
 * only candidates they interview, without contact details. The service applies the same rules to every response.
 */
export function candidateRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db));
  const manage = requireRole('ADMIN', 'TA');

  router.get('/', validate({ query: listQuery }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof listQuery>;
    const { rows, total } = listCandidates(db, req.user!, q);
    res.json(buildPage(rows, total, q.page, q.size));
  });

  router.get('/duplicates', manage, (_req, res) => {
    res.json(duplicatePairs(db));
  });
  router.post('/duplicates/dismiss', manage, validate({ body: pairBody }), (req, res) => {
    dismissDuplicate(db, req.user!, req.body.candidateId, req.body.otherId);
    res.status(204).end();
  });

  router.post('/', manage, validate({ body: candidateBody }), (req, res) => {
    const id = createCandidate(db, req.user!, req.body);
    res.status(201).json(getCandidate(db, req.user!, id));
  });
  router.get('/:id', validate({ params: idParam }), (req, res) => {
    res.json(getCandidate(db, req.user!, Number(req.params.id)));
  });
  router.put('/:id', manage, validate({ params: idParam, body: candidateBody }), (req, res) => {
    updateCandidate(db, req.user!, Number(req.params.id), req.body);
    res.json(getCandidate(db, req.user!, Number(req.params.id)));
  });
  router.get('/:id/interviews', validate({ params: idParam }), (req, res) => {
    res.json(candidateInterviews(db, req.user!, Number(req.params.id)));
  });
  router.post('/:id/merge', requireRole('ADMIN'), validate({ params: idParam, body: mergeBody }), (req, res) => {
    mergeCandidates(db, req.user!, Number(req.params.id), req.body.duplicateId);
    res.json(getCandidate(db, req.user!, Number(req.params.id)));
  });

  // Resume: the raw file is the request body (no multipart), with its name in X-File-Name. Content is verified, not trusted.
  router.put('/:id/resume', manage, validate({ params: idParam }), express.raw({ type: () => true, limit: env.maxResumeBytes }), (req, res) => {
    const header = req.header('x-file-name');
    if (!header) throw badRequest('Send the file name in the X-File-Name header');
    let name: string;
    try { name = decodeURIComponent(header); } catch { throw badRequest('X-File-Name is not valid'); }
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    res.json(saveResume(db, req.user!, Number(req.params.id), name, body));
  });
  router.get('/:id/resume', validate({ params: idParam }), (req, res) => {
    const { file, name, contentType } = resumeForDownload(db, req.user!, Number(req.params.id));
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="resume${name.slice(name.lastIndexOf('.'))}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(fs.readFileSync(file));
  });

  return router;
}
