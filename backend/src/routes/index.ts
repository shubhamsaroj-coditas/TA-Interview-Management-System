import { Router } from 'express';
import type { Db } from '../db/database.js';
import { env } from '../config/env.js';
import { LoginThrottle } from '../security/loginThrottle.js';
import { healthRoutes } from './health.routes.js';
import { departmentRoutes } from './department.routes.js';
import { authRoutes } from './auth.routes.js';
import { roleRoutes, userRoutes } from './user.routes.js';
import { dashboardRoutes } from './dashboard.routes.js';
import { interviewRoutes, lookupRoutes } from './interview.routes.js';
import { settingsRoutes } from './settings.routes.js';
import { notificationRoutes } from './notification.routes.js';
import { reportRoutes } from './report.routes.js';
import { feedbackRoutes } from './feedback.routes.js';
import { interviewerRoutes } from './interviewer.routes.js';
import { walkInRoutes } from './walkin.routes.js';
import { candidateRoutes } from './candidate.routes.js';
import { trackingRoutes } from './tracking.routes.js';

/** Mounted at /api. Each module adds its router here (candidates, interviews, ...). */
export function apiRouter(db: Db, throttle = new LoginThrottle(env.loginMaxAttempts, env.loginLockoutMinutes * 60_000)): Router {
  const router = Router();
  router.use(healthRoutes(db));
  router.use('/auth', authRoutes(db, throttle));
  router.use('/users', userRoutes(db, throttle));
  router.use('/roles', roleRoutes(db));
  router.use('/departments', departmentRoutes(db));
  router.use('/dashboard', dashboardRoutes(db));
  router.use('/interviews', interviewRoutes(db));
  router.use('/lookups', lookupRoutes(db));
  router.use('/tracking', trackingRoutes(db));
  router.use('/candidates', candidateRoutes(db));
  router.use('/walk-ins', walkInRoutes(db));
  router.use('/interviewers', interviewerRoutes(db));
  router.use('/feedback', feedbackRoutes(db));
  router.use('/reports', reportRoutes(db));
  router.use('/notifications', notificationRoutes(db));
  router.use('/settings', settingsRoutes(db));
  return router;
}
