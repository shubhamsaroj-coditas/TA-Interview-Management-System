import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST } from '../../core/interceptors/tokens';
import { API_BASE, type Page } from '../../core/models/api';

export type ReportKey =
  | 'daily' | 'weekly' | 'monthly' | 'attendance' | 'no-show' | 'walk-in'
  | 'interviewer-wise' | 'department-wise' | 'round-wise' | 'waiting-time' | 'interview-duration' | 'visit-duration';

export interface ReportDef {
  key: ReportKey;
  title: string;
  group: 'Interviews' | 'Candidates' | 'Breakdowns' | 'Time';
  /** Daily, weekly and monthly reports are driven by one date; the rest by a from–to range. */
  period: 'day' | 'week' | 'month' | null;
  /** Which status list the Status filter offers. */
  statusKind: 'interview' | 'visit';
}

export const REPORTS: ReportDef[] = [
  { key: 'daily', title: 'Daily Interview', group: 'Interviews', period: 'day', statusKind: 'interview' },
  { key: 'weekly', title: 'Weekly Interview', group: 'Interviews', period: 'week', statusKind: 'interview' },
  { key: 'monthly', title: 'Monthly Interview', group: 'Interviews', period: 'month', statusKind: 'interview' },
  { key: 'attendance', title: 'Candidate Attendance', group: 'Candidates', period: null, statusKind: 'visit' },
  { key: 'no-show', title: 'No-Show Candidate', group: 'Candidates', period: null, statusKind: 'interview' },
  { key: 'walk-in', title: 'Walk-In Candidate', group: 'Candidates', period: null, statusKind: 'visit' },
  { key: 'interviewer-wise', title: 'Interviewer-Wise', group: 'Breakdowns', period: null, statusKind: 'interview' },
  { key: 'department-wise', title: 'Department-Wise', group: 'Breakdowns', period: null, statusKind: 'interview' },
  { key: 'round-wise', title: 'Interview Round-Wise', group: 'Breakdowns', period: null, statusKind: 'interview' },
  { key: 'waiting-time', title: 'Average Candidate Waiting Time', group: 'Time', period: null, statusKind: 'visit' },
  { key: 'interview-duration', title: 'Average Interview Duration', group: 'Time', period: null, statusKind: 'interview' },
  { key: 'visit-duration', title: 'Total Candidate Visit Duration', group: 'Time', period: null, statusKind: 'visit' },
];

export const INTERVIEW_STATUS_OPTIONS = [
  { value: 'SCHEDULED', label: 'Scheduled' }, { value: 'IN_PROGRESS', label: 'In Progress' }, { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' }, { value: 'NO_SHOW', label: 'No Show' },
];
export const VISIT_STATUS_OPTIONS = [
  { value: 'EXPECTED', label: 'Expected' }, { value: 'ARRIVED', label: 'Arrived' }, { value: 'WAITING', label: 'Waiting' }, { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'COMPLETED', label: 'Completed' }, { value: 'CHECKED_OUT', label: 'Checked Out' }, { value: 'NO_SHOW', label: 'No Show' }, { value: 'CANCELLED', label: 'Cancelled' },
];

export interface ReportFilters {
  from?: string;
  to?: string;
  date?: string;
  departmentId?: number | null;
  interviewerId?: number | null;
  status?: string;
}

export interface ReportData {
  key: ReportKey;
  title: string;
  timezone: string;
  from: string;
  to: string;
  columns: Array<{ key: string; label: string }>;
  summary: Array<{ label: string; value: string | number }>;
  chart: { title: string; labels: string[]; values: number[]; unit: string } | null;
  rule: string | null;
  page: Page<Record<string, string | number | null>>;
}

@Injectable({ providedIn: 'root' })
export class ReportsService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE}/reports`;

  private params(f: ReportFilters, extra: Record<string, string | number> = {}): HttpParams {
    let p = new HttpParams();
    for (const [k, v] of Object.entries({ ...f, ...extra })) if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
    return p;
  }

  run(key: ReportKey, f: ReportFilters, page: number, size: number): Observable<ReportData> {
    return this.http.get<ReportData>(`${this.url}/${key}`, { params: this.params(f, { page, size }), context: new HttpContext().set(SKIP_ERROR_TOAST, true) });
  }

  /** The file for the current filters, fetched with the signed-in session. */
  export(key: ReportKey, f: ReportFilters, format: 'csv' | 'xlsx'): Observable<Blob> {
    return this.http.get(`${this.url}/${key}/export`, { params: this.params(f, { format }), responseType: 'blob', context: new HttpContext().set(SKIP_ERROR_TOAST, true) });
  }

  departments(): Observable<Page<{ id: number; name: string }>> {
    return this.http.get<Page<{ id: number; name: string }>>(`${API_BASE}/departments`, { params: { size: 100, active: true } });
  }
  interviewers(): Observable<Page<{ id: number; name: string }>> {
    return this.http.get<Page<{ id: number; name: string }>>(`${API_BASE}/interviewers`, { params: { size: 100 } });
  }
}
