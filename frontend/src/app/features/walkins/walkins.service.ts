import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST, SKIP_LOADING } from '../../core/interceptors/tokens';
import { API_BASE, type Page } from '../../core/models/api';

export interface WalkInRow {
  visitId: number;
  date: string;
  arrivalTime: string | null;
  status: string;
  candidateId: number;
  candidateCode: string;
  candidateName: string;
  contactNumber: string;
  position: string;
  department: string | null;
  addedBy: string | null;
  interviewCount: number;
  interviewerName: string | null;
}

export interface WalkInBody {
  fullName: string;
  email: string;
  mobile: string;
  position: string;
  departmentId: number | null;
  interviewerId: number | null;
  panelIds: number[];
  round: string | null;
  notes: string | null;
}

export interface WalkInResult {
  visitId: number;
  interviewId: number | null;
  candidate: { id: number; code: string; fullName: string; existing: boolean };
  wasExpected: boolean;
  arrivedAt: string;
  status: string;
}

export interface MatchedCandidate { id: number; code: string; fullName: string; position: string }

@Injectable({ providedIn: 'root' })
export class WalkInsService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE}/walk-ins`;

  permission(): Observable<{ canAdd: boolean }> { return this.http.get<{ canAdd: boolean }>(`${this.url}/permission`, { context: new HttpContext().set(SKIP_LOADING, true) }); }

  list(query: { from: string; to: string; q?: string; page: number; size: number; sort?: string }): Observable<Page<WalkInRow>> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') params = params.set(k, String(v));
    return this.http.get<Page<WalkInRow>>(this.url, { params });
  }

  match(email: string, mobile: string): Observable<{ candidate: MatchedCandidate | null }> {
    return this.http.get<{ candidate: MatchedCandidate | null }>(`${this.url}/match`, { params: { email, mobile }, context: new HttpContext().set(SKIP_LOADING, true).set(SKIP_ERROR_TOAST, true) });
  }

  register(body: WalkInBody): Observable<WalkInResult> { return this.http.post<WalkInResult>(this.url, body, { context: new HttpContext().set(SKIP_ERROR_TOAST, true) }); }

  departments(): Observable<Page<{ id: number; name: string }>> { return this.http.get<Page<{ id: number; name: string }>>(`${API_BASE}/departments`, { params: { size: 100, active: true } }); }
}
