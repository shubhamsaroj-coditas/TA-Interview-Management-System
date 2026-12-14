import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST, SKIP_LOADING } from '../../core/interceptors/tokens';
import { API_BASE, type Page } from '../../core/models/api';

export type CorrectableField = 'entryTime' | 'exitTime' | 'interviewStart' | 'interviewEnd';

export interface TrackingInterview {
  id: number;
  round: string;
  scheduledStart: string | null;
  status: string;
  actualStart: string | null;
  actualEnd: string | null;
  interviewerName: string | null;
  canProgress: boolean;
}

export interface TrackingRow {
  visitId: number;
  date: string;
  candidateId: number;
  candidateCode: string;
  candidateName: string;
  contactNumber: string | null;
  position: string;
  scheduledStart: string | null;
  entryTime: string | null;
  interviewStart: string | null;
  interviewEnd: string | null;
  exitTime: string | null;
  waitingMinutes: number | null;
  interviewMinutes: number | null;
  officeMinutes: number | null;
  waitingExceeded: boolean;
  status: string;
  isWalkIn: boolean;
  addedBy: string | null;
  interviews: TrackingInterview[];
}

export interface TrackingPage extends Page<TrackingRow> {
  date: string;
  waitingThresholdMinutes: number;
  timezone: string;
}

export interface TrackingQuery {
  date?: string;
  q?: string;
  position?: string;
  status?: string;
  page: number;
  size: number;
  sort?: string;
}

export interface HistoryEntry {
  id: number;
  action: string;
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  performedBy: string | null;
  performedAt: string;
}

@Injectable({ providedIn: 'root' })
export class TrackingService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE}/tracking`;

  /** `silent` is used by the automatic refresh: no progress bar and no error toast. */
  list(query: TrackingQuery, silent = false): Observable<TrackingPage> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
    return this.http.get<TrackingPage>(this.url, { params, context: new HttpContext().set(SKIP_LOADING, silent).set(SKIP_ERROR_TOAST, silent) });
  }

  // No timestamp is ever sent: the server records its own clock.
  checkIn(id: number): Observable<TrackingRow> { return this.http.post<TrackingRow>(`${this.url}/${id}/check-in`, {}); }
  checkOut(id: number): Observable<TrackingRow> { return this.http.post<TrackingRow>(`${this.url}/${id}/check-out`, {}); }
  noShow(id: number): Observable<TrackingRow> { return this.http.post<TrackingRow>(`${this.url}/${id}/no-show`, {}); }
  start(id: number, interviewId: number): Observable<TrackingRow> { return this.http.post<TrackingRow>(`${this.url}/${id}/start`, { interviewId }); }
  end(id: number, interviewId: number): Observable<TrackingRow> { return this.http.post<TrackingRow>(`${this.url}/${id}/end`, { interviewId }); }

  correct(id: number, body: { field: CorrectableField; value: string; reason: string; interviewId?: number }): Observable<TrackingRow> {
    return this.http.patch<TrackingRow>(`${this.url}/${id}/times`, body, { context: new HttpContext().set(SKIP_ERROR_TOAST, true) });
  }

  history(id: number): Observable<HistoryEntry[]> { return this.http.get<HistoryEntry[]>(`${this.url}/${id}/history`); }
}
