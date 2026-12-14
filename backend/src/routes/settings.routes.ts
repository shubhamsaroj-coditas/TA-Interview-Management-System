import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db/database.js';
import { validationError } from '../errors/AppError.js';
import { authenticate, requireRole } from '../security/auth.js';
import { listSettings, publicSettings, SETTING_DEFS, updateSettings } from '../services/settingsService.js';
import { isValidTimezone } from '../utils/time.js';
import { validate } from '../validation/validate.js';

/**
 * Region names in the IANA form (Asia/Kolkata, America/New_York, Etc/GMT+5) or UTC. Abbreviations such as IST or EST are
 * ambiguous and lowercase spellings are not canonical, so both are refused. The runtime's own list cannot be used because
 * it names some zones by their older alias (it lists Asia/Calcutta, not Asia/Kolkata).
 */
const IANA_SHAPE = /^[A-Z][A-Za-z_]*(\/[A-Z][A-Za-z0-9_+-]*)+$/;
const looksCanonical = (tz: string): boolean => tz === 'UTC' || IANA_SHAPE.test(tz);
const def = (field: string) => SETTING_DEFS.find((d) => d.field === field)!;
const whole = (field: 'waitingThresholdMinutes' | 'noShowGraceMinutes', label: string) => {
  const { min, max } = def(field);
  return z
    .number({ error: `${label} must be a number` })
    .int(`${label} must be a whole number`)
    .min(min!, min! === 0 ? `${label} cannot be negative` : `${label} must be at least ${min}`)
    .max(max!, `${label} must be at most ${max}`);
};

// strict(): an unknown field is an error, so nothing outside the four settings can be written.
const body = z
  .object({
    timezone: z.string({ error: 'Timezone must be text' }).trim().max(64).refine((tz) => looksCanonical(tz) && isValidTimezone(tz), 'Enter a valid timezone such as Asia/Kolkata').optional(),
    waitingThresholdMinutes: whole('waitingThresholdMinutes', 'Waiting threshold').optional(),
    receptionCanAddWalkIns: z.boolean({ error: 'Choose on or off' }).optional(),
    noShowGraceMinutes: whole('noShowGraceMinutes', 'Grace period').optional(),
  })
  .strict();

/** Reading the display settings is open to every signed-in user; the full list and every change are Admin only. */
export function settingsRoutes(db: Db): Router {
  const router = Router();
  router.use(authenticate(db));

  router.get('/public', (_req, res) => {
    res.json(publicSettings(db));
  });
  router.get('/', requireRole('ADMIN'), (_req, res) => {
    res.json(listSettings(db));
  });
  router.put('/', requireRole('ADMIN'), validate({ body }), (req, res) => {
    if (Object.keys(req.body).length === 0) throw validationError([{ field: 'body', message: 'Send at least one setting to change' }]);
    const changed = updateSettings(db, req.user!, req.body);
    res.json({ changed, settings: listSettings(db) });
  });
  return router;
}
