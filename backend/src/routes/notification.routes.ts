import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { authenticate } from '../security/auth.js';
import { listNotifications, markAllRead, markRead, unreadCount } from '../services/notificationService.js';
import { idParam } from '../validation/common.js';
import { validate } from '../validation/validate.js';

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(50).default(15),
  unread: z.enum(['true', 'false']).default('false'),
});

/** Every signed-in user, and only ever their own notifications: the user id comes from the session, never from the request. */
export function notificationRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db));
  router.get('/', validate({ query: listQuery }), (req, res) => {
    const q = req.query as unknown as z.infer<typeof listQuery>;
    res.json(listNotifications(db, req.user!, { unreadOnly: q.unread === 'true', page: q.page, size: q.size }));
  });
  router.get('/unread-count', (req, res) => {
    res.json({ count: unreadCount(db, req.user!) });
  });
  router.post('/read-all', (req, res) => {
    res.json({ updated: markAllRead(db, req.user!) });
  });
  router.post('/:id/read', validate({ params: idParam }), (req, res) => {
    res.json(markRead(db, req.user!, Number(req.params.id)));
  });
  return router;
}
