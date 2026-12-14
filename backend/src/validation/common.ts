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
  .refine((v) => {
    const n = normalizeMobile(v);
    return n.length >= 10 && n.length <= 15;
  }, 'Enter a valid mobile number');

/** A real calendar date as yyyy-mm-dd. "2023-02-31" matches the shape but is not a date, and is refused. */
export const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format yyyy-mm-dd')
  .refine((s) => DateTime.fromISO(s, { zone: 'utc' }).isValid, 'Enter a real calendar date');
