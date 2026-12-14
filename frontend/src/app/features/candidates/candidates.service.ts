import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST } from '../../core/interceptors/tokens';
import { API_BASE, type Page } from '../../core/models/api';

export interface ResumeInfo {
  name: string;
  sizeBytes: number | null;
  contentType: string | null;
}

/** One shape for all roles: the server leaves out what the signed-in role may not see. */
export interface Candidate {
  id: number;
  code: string;
  fullName: string;
  email?: string;
  mobile?: string;
  position: string;
  departmentId?: number | null;
  department?: string | null;
  totalExperienceYears?: number | null;
  source?: string | null;
  resume?: ResumeInfo | null;
  createdAt?: string;
  createdBy?: string | null;
  interviewCount?: number;
  possibleDuplicates?: DuplicateMatch[];
}

export interface DuplicateMatch {
  id: number;
  code: string;
  fullName: string;
  email: string;
  mobile: string;
  position: string;
  reasons: string[];
}

export interface DuplicatePair {
  a: Omit<DuplicateMatch, 'reasons'>;
  b: Omit<DuplicateMatch, 'reasons'>;
  reasons: string[];
}

export interface CandidateBody {
  fullName: string;
  email: string;
  mobile: string;
  position: string;
  departmentId: number | null;
  totalExperienceYears: number | null;
  source: string | null;
}

export interface HistoryRow {
  id: number;
  round: string;
  start: string | null;
  end: string | null;
  mode: string | null;
  status: string;
  interviewerName: string | null;
}

export interface CandidateQuery {
  q?: string;
  position?: string;
  departmentId?: number | '';
  source?: string;
  minExperience?: number | '';
  maxExperience?: number | '';
  page: number;
  size: number;
  sort?: string;
}

export const RESUME_MAX_BYTES = 5 * 1024 * 1024;
export const RESUME_EXTENSIONS = ['.pdf', '.doc', '.docx'];

@Injectable({ providedIn: 'root' })
export class CandidatesService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE}/candidates`;
  private readonly quiet = () => new HttpContext().set(SKIP_ERROR_TOAST, true);

  list(query: CandidateQuery): Observable<Page<Candidate>> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
    return this.http.get<Page<Candidate>>(this.url, { params });
  }
  get(id: number): Observable<Candidate> { return this.http.get<Candidate>(`${this.url}/${id}`); }
  create(body: CandidateBody): Observable<Candidate> { return this.http.post<Candidate>(this.url, body, { context: this.quiet() }); }
  update(id: number, body: CandidateBody): Observable<Candidate> { return this.http.put<Candidate>(`${this.url}/${id}`, body, { context: this.quiet() }); }
  history(id: number): Observable<HistoryRow[]> { return this.http.get<HistoryRow[]>(`${this.url}/${id}/interviews`); }

  /** The file itself is the request body; its name travels in a header. The server checks the content, not just the name. */
  uploadResume(id: number, file: File): Observable<ResumeInfo> {
    return this.http.put<ResumeInfo>(`${this.url}/${id}/resume`, file, {
      headers: { 'X-File-Name': encodeURIComponent(file.name), 'Content-Type': 'application/octet-stream' },
      context: this.quiet(),
    });
  }
  downloadResume(id: number): Observable<Blob> { return this.http.get(`${this.url}/${id}/resume`, { responseType: 'blob' }); }

  duplicates(): Observable<DuplicatePair[]> { return this.http.get<DuplicatePair[]>(`${this.url}/duplicates`); }
  dismissDuplicate(candidateId: number, otherId: number): Observable<void> { return this.http.post<void>(`${this.url}/duplicates/dismiss`, { candidateId, otherId }); }
  merge(targetId: number, duplicateId: number): Observable<Candidate> { return this.http.post<Candidate>(`${this.url}/${targetId}/merge`, { duplicateId }); }

  departments(): Observable<Page<{ id: number; name: string }>> {
    return this.http.get<Page<{ id: number; name: string }>>(`${API_BASE}/departments`, { params: { size: 100, active: true } });
  }
}
