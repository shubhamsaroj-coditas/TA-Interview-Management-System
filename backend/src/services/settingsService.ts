import type { Db } from '../db/database.js';
import { DEFAULT_SETTINGS } from '../db/seed.js';
import type { AuthUser } from '../security/auth.js';
import { recordAudit } from '../utils/audit.js';
import { getSetting } from '../utils/time.js';

export type SettingType = 'timezone' | 'integer' | 'boolean';

export interface SettingDef {
  /** Key in app_settings. */
  key: string;
  /** Name used by the API. */
  field: 'timezone' | 'waitingThresholdMinutes' | 'receptionCanAddWalkIns' | 'noShowGraceMinutes';
  label: string;
  description: string;
  type: SettingType;
  min?: number;
  max?: number;
}

/** The only settings that exist. Anything not listed here cannot be read or changed through the API. */
export const SETTING_DEFS: readonly SettingDef[] = [
  { key: 'timezone', field: 'timezone', label: 'Display timezone', description: 'Times are stored in UTC and shown in this timezone, and "today" means a day in this timezone.', type: 'timezone' },
  { key: 'waiting_threshold_minutes', field: 'waitingThresholdMinutes', label: 'Waiting-time threshold (minutes)', description: 'A checked-in candidate who waits longer than this is highlighted and TA is alerted.', type: 'integer', min: 1, max: 240 },
  { key: 'reception_can_add_walkins', field: 'receptionCanAddWalkIns', label: 'Reception can add walk-ins', description: 'When off, only Admin registers walk-in candidates.', type: 'boolean' },
  { key: 'no_show_grace_minutes', field: 'noShowGraceMinutes', label: 'No-show grace period (minutes)', description: 'A candidate who has not arrived this long after the first scheduled interview is marked No Show automatically. 0 means as soon as the time passes.', type: 'integer', min: 0, max: 480 },
];

export type SettingValue = string | number | boolean;

const parse = (def: SettingDef, raw: string): SettingValue => {
  if (def.type === 'boolean') return raw === 'true';
  if (def.type === 'integer') return Number(raw);
  return raw;
};
const store = (v: SettingValue): string => String(v);

export interface SettingView extends Omit<SettingDef, 'key'> { value: SettingValue; default: SettingValue; updatedAt: string | null }

export function listSettings(db: Db): SettingView[] {
  return SETTING_DEFS.map(({ key, ...def }) => {
    const row = db.prepare('SELECT updated_at AS updatedAt FROM app_settings WHERE setting_key = ?').get(key) as { updatedAt: string } | undefined;
    return { ...def, value: parse({ key, ...def }, getSetting(db, key)), default: parse({ key, ...def }, DEFAULT_SETTINGS[key]), updatedAt: row?.updatedAt ?? null };
  });
}

/** What every signed-in screen needs to display things correctly. Contains no secrets. */
export function publicSettings(db: Db) {
  return {
    timezone: getSetting(db, 'timezone'),
    waitingThresholdMinutes: Number(getSetting(db, 'waiting_threshold_minutes')),
    receptionCanAddWalkIns: getSetting(db, 'reception_can_add_walkins') === 'true',
  };
}

/** A whole-number setting read for use in the app; falls back to the default only if the stored value is not a number. */
export function intSetting(db: Db, key: string, fallback: number): number {
  const n = Number(getSetting(db, key));
  return Number.isFinite(n) ? n : fallback;
}

/** Applies the changes that differ from the stored values, each audited with old and new value. Returns the keys changed. */
export function updateSettings(db: Db, user: AuthUser, changes: Partial<Record<SettingDef['field'], SettingValue>>): string[] {
  const changed: string[] = [];
  db.transaction(() => {
    for (const def of SETTING_DEFS) {
      const next = changes[def.field];
      if (next === undefined) continue;
      const oldRaw = getSetting(db, def.key);
      if (oldRaw === store(next)) continue;
      db.prepare(
        `INSERT INTO app_settings (setting_key, value) VALUES (?, ?)
         ON CONFLICT(setting_key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      ).run(def.key, store(next));
      recordAudit(db, { entityType: 'Setting', entityId: def.key, action: 'UPDATE', field: def.key, oldValue: oldRaw, newValue: store(next), performedBy: user.id });
      changed.push(def.field);
    }
  })();
  return changed;
}
