import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST } from '../../core/interceptors/tokens';
import { API_BASE } from '../../core/models/api';

export type SettingField = 'timezone' | 'waitingThresholdMinutes' | 'receptionCanAddWalkIns' | 'noShowGraceMinutes';

export interface SettingItem {
  field: SettingField;
  label: string;
  description: string;
  type: 'timezone' | 'integer' | 'boolean';
  min?: number;
  max?: number;
  value: string | number | boolean;
  default: string | number | boolean;
  updatedAt: string | null;
}

export type SettingsChange = Partial<Record<SettingField, string | number | boolean>>;

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE}/settings`;

  list(): Observable<SettingItem[]> {
    return this.http.get<SettingItem[]>(this.url);
  }

  /** The form shows server messages beside the fields, so the global error toast is skipped. */
  update(changes: SettingsChange): Observable<{ changed: SettingField[]; settings: SettingItem[] }> {
    return this.http.put<{ changed: SettingField[]; settings: SettingItem[] }>(this.url, changes, { context: new HttpContext().set(SKIP_ERROR_TOAST, true) });
  }
}
