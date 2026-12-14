import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST } from '../../core/interceptors/tokens';
import { API_BASE, type Page } from '../../core/models/api';

export interface Interviewer {
  id: number;
  employeeId: string;
  name: string;
  email: string;
  contact: string | null;
  departmentId: number | null;
  department: string | null;
  designation: string | null;
  skills: string[];
  status: 'ACTIVE' | 'INACTIVE';
  userId: number | null;
  userEmail: string | null;
  upcomingCount: number;
}

export interface InterviewerBody {
  employeeId: string;
  name: string;
  email: string;
  contact: string | null;
  departmentId: number | null;
  designation: string | null;
  skills: string[];
  userId?: number | null;
}

export interface InterviewItem {
  id: number;
  round: string;
  start: string | null;
  end: string | null;
  status: string;
  mode: string | null;
  candidateName: string;
  role: 'LEAD' | 'PANEL';
}

export interface DayAvailability {
  interviewerId: number;
  interviewerName: string;
  active: boolean;
  date: string;
  busy: Array<{ interviewId: number; start: string; end: string; round: string; candidateName: string }>;
  free: Array<{ start: string; end: string }>;
}

export interface LinkableUser {
  id: number;
  fullName: string;
  email: string;
}

@Injectable({ providedIn: 'root' })
export class InterviewersService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE}/interviewers`;
  private readonly quiet = () => new HttpContext().set(SKIP_ERROR_TOAST, true);

  list(query: { q?: string; status?: string; departmentId?: number | ''; skill?: string; page: number; size: number; sort?: string }): Observable<Page<Interviewer>> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
    return this.http.get<Page<Interviewer>>(this.url, { params });
  }
  skills(): Observable<string[]> {
    return this.http.get<string[]>(`${this.url}/skills`);
  }
  linkableUsers(forId?: number): Observable<LinkableUser[]> {
    return this.http.get<LinkableUser[]>(`${this.url}/linkable-users`, { params: forId ? { for: forId } : {} });
  }
  create(body: InterviewerBody): Observable<Interviewer> {
    return this.http.post<Interviewer>(this.url, body, { context: this.quiet() });
  }
  update(id: number, body: InterviewerBody): Observable<Interviewer> {
    return this.http.put<Interviewer>(`${this.url}/${id}`, body, { context: this.quiet() });
  }
  /** Without `acknowledge`, deactivating someone with upcoming interviews answers 409 so the UI can warn first. */
  setStatus(id: number, active: boolean, acknowledge = false): Observable<Interviewer> {
    return this.http.patch<Interviewer>(`${this.url}/${id}/status`, { active, acknowledge }, { context: this.quiet() });
  }
  availability(id: number, date: string): Observable<DayAvailability> {
    return this.http.get<DayAvailability>(`${this.url}/${id}/availability`, { params: { date } });
  }
  interviews(id: number, type: 'upcoming' | 'completed', page: number, size: number): Observable<Page<InterviewItem>> {
    return this.http.get<Page<InterviewItem>>(`${this.url}/${id}/interviews`, { params: { type, page, size } });
  }
  departments(): Observable<Page<{ id: number; name: string }>> {
    return this.http.get<Page<{ id: number; name: string }>>(`${API_BASE}/departments`, { params: { size: 100, active: true } });
  }
}
