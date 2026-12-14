import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST } from '../../core/interceptors/tokens';
import { API_BASE, type Page } from '../../core/models/api';

export type Recommendation = 'SELECTED' | 'REJECTED' | 'ON_HOLD' | 'NEXT_ROUND';

export const RECOMMENDATIONS: Array<{ value: Recommendation; label: string }> = [
  { value: 'SELECTED', label: 'Selected' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'ON_HOLD', label: 'On Hold' },
  { value: 'NEXT_ROUND', label: 'Next Round' },
];

export const RATING_LABELS = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

export interface Feedback {
  id: number;
  interviewId: number;
  candidateId: number;
  candidateCode: string;
  candidateName: string;
  round: string;
  interviewStart: string | null;
  interviewerId: number;
  interviewerName: string;
  technicalRating: number;
  communicationRating: number;
  problemSolvingRating: number;
  overallRating: number;
  comments: string | null;
  recommendation: Recommendation;
  submittedAt: string;
}

export interface PendingFeedback {
  interviewId: number;
  candidateName: string;
  candidateCode: string;
  round: string;
  interviewStart: string | null;
  role: 'LEAD' | 'PANEL';
}

export interface RoundFeedback {
  interviewId: number;
  round: string;
  interviewStart: string | null;
  averageOverall: number;
  feedback: Feedback[];
}

export interface FeedbackBody {
  interviewId: number;
  technicalRating: number;
  communicationRating: number;
  problemSolvingRating: number;
  overallRating: number;
  comments: string | null;
  recommendation: Recommendation;
}

@Injectable({ providedIn: 'root' })
export class FeedbackService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE}/feedback`;

  list(query: { q?: string; recommendation?: string; from?: string; to?: string; page: number; size: number; sort?: string }): Observable<Page<Feedback>> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') params = params.set(k, String(v));
    return this.http.get<Page<Feedback>>(this.url, { params });
  }
  pending(): Observable<PendingFeedback[]> {
    return this.http.get<PendingFeedback[]>(`${this.url}/pending`);
  }
  forCandidate(candidateId: number): Observable<RoundFeedback[]> {
    return this.http.get<RoundFeedback[]>(`${this.url}/candidate/${candidateId}`);
  }
  submit(body: FeedbackBody): Observable<Feedback> {
    return this.http.post<Feedback>(this.url, body, { context: new HttpContext().set(SKIP_ERROR_TOAST, true) });
  }
}
