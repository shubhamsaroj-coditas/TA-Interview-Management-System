/** Helpers for editing a stored UTC instant as wall-clock time in the display timezone. */

const parts = (date: Date, timeZone: string): Record<string, string> =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );

/** UTC ISO string -> "yyyy-MM-ddTHH:mm" in the zone, the format of <input type="datetime-local">. */
export function toZonedInput(iso: string, timeZone: string): string {
  const p = parts(new Date(iso), timeZone);
  const hour = p['hour'] === '24' ? '00' : p['hour'];
  return `${p['year']}-${p['month']}-${p['day']}T${hour}:${p['minute']}`;
}

/** "yyyy-MM-ddTHH:mm" read as wall-clock time in the zone -> UTC ISO string (null if invalid). */
export function fromZonedInput(value: string, timeZone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // Find the zone's offset at that moment (two passes handles daylight-saving edges).
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const p = parts(new Date(guess), timeZone);
    const shown = Date.UTC(+p['year'], +p['month'] - 1, +p['day'], p['hour'] === '24' ? 0 : +p['hour'], +p['minute'], +p['second']);
    guess = asUtc - (shown - guess);
  }
  const date = new Date(guess);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** 75 -> "1 h 15 min", 45 -> "45 min", null -> "—". */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** The calendar date (yyyy-MM-dd) of an instant in the zone. */
export function dateInZone(iso: string, timeZone: string): string {
  const p = parts(new Date(iso), timeZone);
  return `${p['year']}-${p['month']}-${p['day']}`;
}

/** Adds whole days to a yyyy-MM-dd date (timezone-free calendar arithmetic). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
