import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST, SKIP_LOADING } from '../../core/interceptors/tokens';
import { API_BASE, type Page, type PageQuery } from '../../core/models/api';

export interface DashboardSummary {
  date: string;
  timezone: string;
  todaysInterviews: number;
  upcomingInterviews: number;
  completedInterviews: number;
  interviewsInProgress: number;
  candidatesArrived: number;
  candidatesYetToArrive: number;
  cancelledInterviews: number;
  noShowCandidates: number;
}

export interface ScheduleRow {
  id: number;
  scheduledStart: string | null;
  expectedDurationMin: number | null;
  round: string;
  mode: 'ONLINE' | 'OFFLINE' | null;
  status: string;
  isWalkIn: boolean;
  candidateId: number;
  candidateCode: string;
  candidateName: string;
  contactNumber: string | null;
  position: string;
  department: string | null;
  interviewerId: number | null;
  interviewerName: string | null;
  panelMembers: string[];
}

export interface InterviewDetail extends ScheduleRow {
  notes: string | null;
  room: string | null;
  meetingLink: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  cancelReason: string | null;
  candidate: {
    id: number;
    code: string;
    fullName: string;
    email: string | null;
    mobile: string | null;
    position: string;
    department: string | null;
    totalExperienceYears: number | null;
    source: string | null;
  };
}

export interface ScheduleQuery extends PageQuery {
  scope: 'today' | 'upcoming';
  q?: string;
  status?: string;
  departmentId?: number | '';
  interviewerId?: number | '';
  mode?: string;
}

export interface Option {
  id: number;
  name: string;
}

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly http = inject(HttpClient);

  /** `silent` is used by the automatic refresh so the progress bar does not flash every minute. */
  summary(silent = false): Observable<DashboardSummary> {
    return this.http.get<DashboardSummary>(`${API_BASE}/dashboard/summary`, { context: new HttpContext().set(SKIP_LOADING, silent).set(SKIP_ERROR_TOAST, silent) });
  }

  interviews(query: ScheduleQuery, silent = false): Observable<Page<ScheduleRow>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    }
    return this.http.get<Page<ScheduleRow>>(`${API_BASE}/dashboard/interviews`, { params, context: new HttpContext().set(SKIP_LOADING, silent).set(SKIP_ERROR_TOAST, silent) });
  }

  detail(id: number): Observable<InterviewDetail> {
    return this.http.get<InterviewDetail>(`${API_BASE}/dashboard/interviews/${id}`);
  }

  cancel(id: number, reason: string): Observable<{ id: number; status: string; cancelReason: string }> {
    return this.http.post<{ id: number; status: string; cancelReason: string }>(`${API_BASE}/interviews/${id}/cancel`, { reason }, { context: new HttpContext().set(SKIP_ERROR_TOAST, true) });
  }

  departments(): Observable<Page<Option>> {
    return this.http.get<Page<Option>>(`${API_BASE}/departments`, { params: { size: 100, active: true } });
  }

  interviewers(): Observable<Option[]> {
    return this.http.get<Option[]>(`${API_BASE}/lookups/interviewers`);
  }
}
