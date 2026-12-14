import { Injectable, signal } from '@angular/core';

/**
 * The display timezone. The backend stores UTC; the UI shows times in this zone.
 * The Settings module will load the configured value from the API and call set().
 */
@Injectable({ providedIn: 'root' })
export class TimezoneService {
  readonly timezone = signal('Asia/Kolkata');

  set(timezone: string): void {
    this.timezone.set(timezone);
  }
}
