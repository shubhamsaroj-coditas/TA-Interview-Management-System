import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { SKIP_ERROR_TOAST, SKIP_LOADING } from '../interceptors/tokens';
import { API_BASE } from '../models/api';
import { ToastService } from './toast.service';
import { TimezoneService } from './timezone.service';

export interface PublicSettings {
  timezone: string;
  waitingThresholdMinutes: number;
  receptionCanAddWalkIns: boolean;
}

/**
 * The display settings every signed-in screen depends on. Loaded when the app shell opens, so the whole UI shows times
 * in the configured timezone; the Settings screen calls apply() after a save so the change is visible without a reload.
 */
@Injectable({ providedIn: 'root' })
export class AppSettingsService {
  private readonly http = inject(HttpClient);
  private readonly tz = inject(TimezoneService);
  private readonly toast = inject(ToastService);

  /** False until the first load has finished (or failed), so screens are not built with the default timezone. */
  readonly ready = signal(false);

  load(): void {
    this.http
      .get<PublicSettings>(`${API_BASE}/settings/public`, { context: new HttpContext().set(SKIP_LOADING, true).set(SKIP_ERROR_TOAST, true) })
      .subscribe({
        next: (s) => {
          this.apply(s);
          this.ready.set(true);
        },
        error: () => {
          this.toast.error('Could not load the display settings. Times may show in the default timezone.');
          this.ready.set(true);
        },
      });
  }

  apply(s: PublicSettings): void {
    this.tz.set(s.timezone);
  }
}
