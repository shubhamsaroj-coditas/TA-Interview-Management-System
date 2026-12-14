import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { ROLE_NAMES, type RoleName } from '../db/seed.js';
import { conflict, notFound } from '../errors/AppError.js';
import type { LoginThrottle } from '../security/loginThrottle.js';
import { authenticate, requireRole } from '../security/auth.js';
import { hashPassword } from '../security/passwords.js';
import { revokeAllSessions } from '../security/sessions.js';
import { recordAudit } from '../utils/audit.js';
import { buildPage, orderBy, paginationQuery } from '../utils/pagination.js';
import { emailField, idParam } from '../validation/common.js';
import { passwordField } from '../validation/passwords.js';
import { validate } from '../validation/validate.js';

const rolesField = z
  .array(z.enum(ROLE_NAMES, { message: 'Unknown role' }))
  .min(1, 'Select at least one role')
  .refine((r) => new Set(r).size === r.length, 'Roles must not repeat');

const nameField = z.string().trim().min(2, 'Full name is required').max(120);

const createBody = z.object({
  fullName: nameField,
  email: emailField,
  password: passwordField,
  roles: rolesField,
  active: z.boolean().default(true),
});
const updateBody = z.object({ fullName: nameField, email: emailField, roles: rolesField });
const statusBody = z.object({ active: z.boolean() });
const resetBody = z.object({ newPassword: passwordField });

const listQuery = paginationQuery.extend({
  q: z.string().trim().max(100).optional(),
  role: z.enum(ROLE_NAMES).optional(),
  active: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

const SORTABLE = { fullName: 'u.full_name', email: 'u.email', createdAt: 'u.created_at', lastLoginAt: 'u.last_login_at', id: 'u.id' };

interface UserRow {
  id: number;
  fullName: string;
  email: string;
  active: number;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface UserDto extends Omit<UserRow, 'active'> {
  active: boolean;
  roles: RoleName[];
}

const USER_COLUMNS = `u.id, u.full_name AS fullName, u.email, u.active, u.last_login_at AS lastLoginAt,
  u.created_at AS createdAt, u.updated_at AS updatedAt`;

function rolesByUser(db: Db, ids: number[]): Map<number, RoleName[]> {
  const map = new Map<number, RoleName[]>();
  if (ids.length === 0) return map;
  const rows = db
    .prepare(
      `SELECT ur.user_id AS userId, r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id IN (${ids.map(() => '?').join(',')}) ORDER BY r.id`,
    )
    .all(...ids) as Array<{ userId: number; name: RoleName }>;
  for (const r of rows) map.set(r.userId, [...(map.get(r.userId) ?? []), r.name]);
  return map;
}

const toDto = (row: UserRow, roles: RoleName[] | undefined): UserDto => ({ ...row, active: !!row.active, roles: roles ?? [] });

function getUser(db: Db, id: number): UserDto {
  const row = db.prepare(`SELECT ${USER_COLUMNS} FROM users u WHERE u.id = ?`).get(id) as UserRow | undefined;
  if (!row) throw notFound('User not found');
  return toDto(row, rolesByUser(db, [id]).get(id));
}

function setRoles(db: Db, userId: number, roles: RoleName[]): void {
  db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(userId);
  const insert = db.prepare('INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = ?');
  for (const role of roles) insert.run(userId, role);
}

/** Number of other active Admins: the system must never be left without one. */
function otherActiveAdmins(db: Db, excludeUserId: number): number {
  return (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
         WHERE r.name = 'ADMIN' AND u.active = 1 AND u.id <> ?`,
      )
      .get(excludeUserId) as { n: number }
  ).n;
}

function assertEmailFree(db: Db, email: string, exceptId?: number): void {
  const row = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  if (row && row.id !== exceptId) {
    throw conflict('A user with this email already exists', [{ field: 'email', message: 'A user with this email already exists' }]);
  }
}

/** Admin-only user management. */
export function userRoutes(db: Db, throttle: LoginThrottle): Router {
  const router = Router();
  /** Adds whether sign-in is currently locked after repeated failures. */
  const withLock = (u: UserDto): UserDto & { locked: boolean } => ({ ...u, locked: throttle.isEmailLocked(u.email) });
  router.use(authenticate(db), requireRole('ADMIN'));

  router.get('/', validate({ query: listQuery }), (req, res) => {
    const { page, size, sort, q, role, active } = req.query as unknown as z.infer<typeof listQuery>;
    const where: string[] = [];
    const params: unknown[] = [];
    if (q) {
      where.push('(u.full_name LIKE ? OR u.email LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
    if (active !== undefined) {
      where.push('u.active = ?');
      params.push(active ? 1 : 0);
    }
    if (role) {
      where.push('EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.name = ?)');
      params.push(role);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM users u ${clause}`).get(...params) as { n: number }).n;
    const rows = db
      .prepare(
        `SELECT ${USER_COLUMNS} FROM users u ${clause}
         ORDER BY ${orderBy(sort, SORTABLE, { field: 'fullName', dir: 'ASC' })} LIMIT ? OFFSET ?`,
      )
      .all(...params, size, (page - 1) * size) as UserRow[];
    const roles = rolesByUser(db, rows.map((r) => r.id));
    res.json(buildPage(rows.map((r) => withLock(toDto(r, roles.get(r.id)))), total, page, size));
  });

  router.get('/:id', validate({ params: idParam }), (req, res) => {
    res.json(withLock(getUser(db, Number(req.params.id))));
  });

  router.post('/', validate({ body: createBody }), (req, res) => {
    const body = req.body as z.infer<typeof createBody>;
    assertEmailFree(db, body.email);
    const id = db.transaction(() => {
      const info = db
        .prepare('INSERT INTO users (full_name, email, password_hash, active) VALUES (?, ?, ?, ?)')
        .run(body.fullName, body.email, hashPassword(body.password), body.active ? 1 : 0);
      const userId = Number(info.lastInsertRowid);
      setRoles(db, userId, body.roles);
      recordAudit(db, { entityType: 'User', entityId: userId, action: 'CREATE', newValue: { email: body.email, roles: body.roles, active: body.active }, performedBy: req.user!.id });
      return userId;
    })();
    res.status(201).json(getUser(db, id));
  });

  router.put('/:id', validate({ params: idParam, body: updateBody }), (req, res) => {
    const id = Number(req.params.id);
    const body = req.body as z.infer<typeof updateBody>;
    const before = getUser(db, id);
    assertEmailFree(db, body.email, id);
    if (before.roles.includes('ADMIN') && !body.roles.includes('ADMIN') && before.active && otherActiveAdmins(db, id) === 0) {
      throw conflict('At least one active administrator is required', [{ field: 'roles', message: 'This is the last active administrator' }]);
    }
    db.transaction(() => {
      db.prepare('UPDATE users SET full_name = ?, email = ? WHERE id = ?').run(body.fullName, body.email, id);
      setRoles(db, id, body.roles);
      const actor = req.user!.id;
      if (before.fullName !== body.fullName) recordAudit(db, { entityType: 'User', entityId: id, action: 'UPDATE', field: 'fullName', oldValue: before.fullName, newValue: body.fullName, performedBy: actor });
      if (before.email !== body.email) recordAudit(db, { entityType: 'User', entityId: id, action: 'UPDATE', field: 'email', oldValue: before.email, newValue: body.email, performedBy: actor });
      if (before.roles.join() !== [...body.roles].sort((a, b) => ROLE_NAMES.indexOf(a) - ROLE_NAMES.indexOf(b)).join()) {
        recordAudit(db, { entityType: 'User', entityId: id, action: 'ROLES_CHANGED', field: 'roles', oldValue: before.roles, newValue: body.roles, performedBy: actor });
      }
    })();
    res.json(getUser(db, id));
  });

  router.patch('/:id/status', validate({ params: idParam, body: statusBody }), (req, res) => {
    const id = Number(req.params.id);
    const { active } = req.body as z.infer<typeof statusBody>;
    const before = getUser(db, id);
    if (!active) {
      if (id === req.user!.id) throw conflict('You cannot deactivate your own account');
      if (before.roles.includes('ADMIN') && before.active && otherActiveAdmins(db, id) === 0) {
        throw conflict('At least one active administrator is required');
      }
    }
    db.transaction(() => {
      db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
      // Deactivation ends every session immediately: existing tokens are refused on their next request.
      if (!active) revokeAllSessions(db, id);
      recordAudit(db, { entityType: 'User', entityId: id, action: active ? 'ACTIVATE' : 'DEACTIVATE', field: 'active', oldValue: before.active, newValue: active, performedBy: req.user!.id });
    })();
    res.json(getUser(db, id));
  });

  /** Lifts a sign-in lock after repeated failed attempts, without waiting for it to expire. Harmless if there is none. */
  router.post('/:id/unlock', validate({ params: idParam }), (req, res) => {
    const id = Number(req.params.id);
    const user = getUser(db, id);
    const cleared = throttle.unlockEmail(user.email);
    if (cleared > 0) recordAudit(db, { entityType: 'User', entityId: id, action: 'ACCOUNT_UNLOCKED', performedBy: req.user!.id });
    res.json(withLock(getUser(db, id)));
  });

  router.post('/:id/reset-password', validate({ params: idParam, body: resetBody }), (req, res) => {
    const id = Number(req.params.id);
    getUser(db, id);
    const { newPassword } = req.body as z.infer<typeof resetBody>;
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), id);
      revokeAllSessions(db, id);
      recordAudit(db, { entityType: 'User', entityId: id, action: 'PASSWORD_RESET', performedBy: req.user!.id });
    })();
    res.status(204).end();
  });

  return router;
}

/** Role list for forms. */
export function roleRoutes(db: Db): Router {
  const router = Router();
  router.get('/', authenticate(db), requireRole('ADMIN'), (_req, res) => {
    res.json(db.prepare('SELECT id, name, description FROM roles ORDER BY id').all());
  });
  return router;
}
