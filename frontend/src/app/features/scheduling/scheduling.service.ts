import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST, SKIP_LOADING } from '../../core/interceptors/tokens';
import { API_BASE, type Page } from '../../core/models/api';

export type Mode = 'ONLINE' | 'OFFLINE';

export interface CandidateOption {
  id: number;
  code: string;
  fullName: string;
  email: string;
  mobile: string;
  position: string;
  department: string | null;
}

export interface Person {
  id: number;
  name: string;
}

export interface ScheduleHistoryEntry {
  id: number;
  oldStart: string | null;
  newStart: string | null;
  oldInterviewer: string | null;
  newInterviewer: string | null;
  reason: string | null;
  changedBy: string | null;
  changedAt: string;
}

export interface InterviewFull {
  id: number;
  candidateId: number;
  candidateCode: string;
  candidateName: string;
  position: string;
  round: string;
  interviewerId: number | null;
  interviewerName: string | null;
  panel: Person[];
  start: string | null;
  end: string | null;
  durationMin: number | null;
  mode: Mode | null;
  meetingLink: string | null;
  room: string | null;
  notes: string | null;
  status: string;
  cancelReason: string | null;
  history: ScheduleHistoryEntry[];
}

export interface CalendarItem {
  id: number;
  start: string;
  end: string;
  candidateName: string;
  round: string;
  interviewerName: string | null;
  mode: Mode | null;
  status: string;
}

export interface ListRow {
  id: number;
  start: string;
  end: string;
  durationMin: number | null;
  candidateId: number;
  candidateCode: string;
  candidateName: string;
  position: string;
  round: string;
  interviewerName: string | null;
  mode: Mode | null;
  status: string;
}

export interface Availability {
  interviewerName: string;
  busy: Array<{ interviewId: number; start: string; end: string; round: string; candidateName: string }>;
  free: Array<{ start: string; end: string }>;
}

export interface ScheduleBody {
  interviewerId: number;
  panelIds: number[];
  start: string;
  durationMin: number;
  mode: Mode;
  meetingLink: string | null;
  room: string | null;
}
export interface CreateBody extends ScheduleBody {
  candidateId: number;
  round: string;
  notes: string | null;
}
export interface RescheduleBody extends ScheduleBody {
  reason: string;
}

export interface ListQuery {
  q?: string;
  status?: string;
  from?: string;
  to?: string;
  page: number;
  size: number;
  sort?: string;
}

@Injectable({ providedIn: 'root' })
export class SchedulingService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE}/interviews`;
  private readonly noToast = () => new HttpContext().set(SKIP_ERROR_TOAST, true);

  create(body: CreateBody): Observable<InterviewFull> { return this.http.post<InterviewFull>(this.url, body, { context: this.noToast() }); }
  reschedule(id: number, body: RescheduleBody): Observable<InterviewFull> { return this.http.post<InterviewFull>(`${this.url}/${id}/reschedule`, body, { context: this.noToast() }); }
  get(id: number): Observable<InterviewFull> { return this.http.get<InterviewFull>(`${this.url}/${id}`); }

  calendar(from: string, to: string): Observable<CalendarItem[]> {
    return this.http.get<CalendarItem[]>(`${this.url}/calendar`, { params: { from, to } });
  }

  list(query: ListQuery): Observable<Page<ListRow>> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
    return this.http.get<Page<ListRow>>(this.url, { params });
  }

  /** Quiet: it runs while the user picks a date, so no progress bar or error toast. */
  availability(interviewerId: number, date: string): Observable<Availability> {
    return this.http.get<Availability>(`${this.url}/availability`, { params: { interviewerId, date }, context: new HttpContext().set(SKIP_LOADING, true).set(SKIP_ERROR_TOAST, true) });
  }

  candidates(q: string): Observable<CandidateOption[]> {
    return this.http.get<CandidateOption[]>(`${API_BASE}/lookups/candidates`, { params: { q }, context: new HttpContext().set(SKIP_LOADING, true) });
  }
  interviewers(): Observable<Person[]> { return this.http.get<Person[]>(`${API_BASE}/lookups/interviewers`); }
}
