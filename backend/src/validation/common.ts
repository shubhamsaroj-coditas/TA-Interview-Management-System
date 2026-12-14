import { DateTime } from 'luxon';
import { z } from 'zod';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

/** Digits only, keeping a leading country code: "+91 98765-43210" -> "919876543210"; used for duplicate checks. */
export function normalizeMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  // Treat a 10-digit national number the same as the same number with a 91 prefix (default country: India).
  return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
}

export const emailField = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
export const mobileField = z
  .string()
  .trim()
  // Digits with an optional leading + and the usual separators only: "call 9876543210 now" is not a mobile number.
  .refine((v) => /^\+?[\d\s\-().]+$/.test(v), 'Enter a valid mobile number')
  .refine((v) => {
    const n = normalizeMobile(v);
    return n.length >= 10 && n.length <= 15;
  }, 'Enter a valid mobile number');

/**
 * A number from JSON or a query string. Unlike z.coerce.number() alone, an empty string, a boolean or an array is an error
 * instead of silently becoming 0 or 1.
 */
export const strictNumber = (message = 'Enter a number') =>
  z.preprocess((v) => ((typeof v === 'string' && v.trim() === '') || typeof v === 'boolean' || Array.isArray(v) ? Number.NaN : v), z.coerce.number({ error: message }));

/** A real calendar date as yyyy-mm-dd. "2023-02-31" matches the shape but is not a date, and is refused. */
export const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format yyyy-mm-dd')
  .refine((s) => DateTime.fromISO(s, { zone: 'utc' }).isValid, 'Enter a real calendar date');
