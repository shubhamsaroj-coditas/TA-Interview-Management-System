import { DateTime, IANAZone } from 'luxon';
import type { Db } from '../db/database.js';
import { DEFAULT_SETTINGS } from '../db/seed.js';

/** Current instant as an ISO-8601 UTC string. This is the only form stored in the database. */
export const nowUtc = (): string => new Date().toISOString();

export const isValidTimezone = (tz: string): boolean => IANAZone.isValidZone(tz);

export function getSetting(db: Db, key: string): string {
  const row = db.prepare('SELECT value FROM app_settings WHERE setting_key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? DEFAULT_SETTINGS[key] ?? '';
}

export const getTimezone = (db: Db): string => getSetting(db, 'timezone');

/** Formats a stored UTC instant in the configured display timezone. */
export function formatInZone(utcIso: string | null | undefined, timezone: string, pattern = 'yyyy-LL-dd HH:mm:ss'): string | null {
  if (!utcIso) return null;
  const dt = DateTime.fromISO(utcIso, { zone: 'utc' }).setZone(timezone);
  return dt.isValid ? dt.toFormat(pattern) : null;
}

/** The calendar date (yyyy-MM-dd) of an instant in the given timezone: what "today" means for users. */
export const dateInZone = (utcIso: string, timezone: string): string =>
  DateTime.fromISO(utcIso, { zone: 'utc' }).setZone(timezone).toFormat('yyyy-LL-dd');

export interface DayRange {
  /** Local calendar date, yyyy-MM-dd. */
  date: string;
  /** Start of the local day as a UTC instant (inclusive) and start of the next local day (exclusive). */
  startUtc: string;
  endUtc: string;
}

/** The local day containing `instant` in the given timezone, expressed as a UTC range for querying. */
export function localDayRange(timezone: string, instant: Date = new Date()): DayRange {
  const start = DateTime.fromJSDate(instant, { zone: timezone }).startOf('day');
  const end = start.plus({ days: 1 });
  return {
    date: start.toFormat('yyyy-LL-dd'),
    startUtc: start.toUTC().toISO()!,
    endUtc: end.toUTC().toISO()!,
  };
}

/**
 * The UTC range of a local calendar date ("2026-12-15") in the given timezone. Built from the date itself, so it is right
 * for every zone (an anchor such as noon UTC falls on the next local day in zones at +12 or more).
 */
export function dayRangeOfDate(timezone: string, date: string): DayRange {
  const start = DateTime.fromISO(date, { zone: timezone }).startOf('day');
  const end = start.plus({ days: 1 });
  return { date: start.toFormat('yyyy-LL-dd'), startUtc: start.toUTC().toISO()!, endUtc: end.toUTC().toISO()! };
}

/** Whole minutes between two instants; null if either is missing. Never negative. */
export function minutesBetween(startIso: string | null | undefined, endIso: string | null | undefined): number | null {
  if (!startIso || !endIso) return null;
  const ms = Date.parse(endIso) - Date.parse(startIso);
  return Number.isNaN(ms) ? null : Math.max(0, Math.floor(ms / 60000));
}
