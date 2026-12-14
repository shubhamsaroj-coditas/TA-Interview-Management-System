import { Pipe, type PipeTransform, inject } from '@angular/core';
import { TimezoneService } from '../core/services/timezone.service';

/** Formats a stored UTC instant (ISO string) in the configured display timezone: {{ iso | localDateTime }}. */
/**
 * Impure on purpose: the output depends on the timezone signal, and a pure pipe would keep showing the old zone for
 * unchanged values after Settings change it (or after it finishes loading). The work per call is small.
 */
@Pipe({ name: 'localDateTime', pure: false })
export class LocalDateTimePipe implements PipeTransform {
  private readonly tz = inject(TimezoneService);

  transform(value: string | null | undefined, mode: 'datetime' | 'date' | 'time' = 'datetime'): string {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const options: Intl.DateTimeFormatOptions = { timeZone: this.tz.timezone(), hour12: false };
    if (mode !== 'time') Object.assign(options, { year: 'numeric', month: 'short', day: '2-digit' });
    if (mode !== 'date') Object.assign(options, { hour: '2-digit', minute: '2-digit' });
    return new Intl.DateTimeFormat('en-GB', options).format(date);
  }
}
