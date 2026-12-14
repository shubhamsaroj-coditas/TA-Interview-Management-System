import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '../../core/services/session.service';
import { FeedbackFormDialogComponent } from './feedback-form-dialog.component';
import { FeedbackComponent } from './feedback.component';
import { FeedbackService, RECOMMENDATIONS, type Feedback, type PendingFeedback } from './feedback.service';

type R = 'ADMIN' | 'TA' | 'RECEPTION' | 'INTERVIEWER';
const fb = (over: Partial<Feedback> = {}): Feedback => ({
  id: 1, interviewId: 4, candidateId: 7, candidateCode: 'CAN-1', candidateName: 'Aarav Mehta', round: 'Technical', interviewStart: '2026-12-14T04:00:00.000Z', interviewerId: 2,
  interviewerName: 'Anita Rao', technicalRating: 4, communicationRating: 5, problemSolvingRating: 3, overallRating: 4, comments: 'Solid', recommendation: 'NEXT_ROUND', submittedAt: '2026-12-14T06:00:00.000Z', ...over,
});
const pending: PendingFeedback = { interviewId: 4, candidateName: 'Aarav Mehta', candidateCode: 'CAN-1', round: 'Technical', interviewStart: '2026-12-14T04:00:00.000Z', role: 'LEAD' };
const page = (rows: Feedback[]) => ({ content: rows, page: 1, size: 10, totalElements: rows.length, totalPages: 1 });

function svc(over: Record<string, unknown> = {}): Record<string, any> {
  return {
    list: vi.fn(() => of(page([fb()]))),
    pending: vi.fn(() => of([pending])),
    submit: vi.fn(() => of(fb())),
    ...over,
  };
}
function login(roles: R[]) {
  sessionStorage.clear();
  TestBed.inject(SessionService).setSession('t', { id: 1, email: 'u@test.local', fullName: 'U', roles }, 'r');
}
const text = (f: { nativeElement: unknown }) => (f.nativeElement as HTMLElement).textContent ?? '';

describe('FeedbackComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('an interviewer sees what is waiting for them and a Give feedback button', () => {
    const s = svc();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: FeedbackService, useValue: s }] });
    login(['INTERVIEWER']);
    const f = TestBed.createComponent(FeedbackComponent);
    f.detectChanges();
    expect(s['pending']).toHaveBeenCalled();
    expect(text(f)).toContain('Waiting for your feedback');
    expect(text(f)).toContain('Give feedback');
    expect(text(f)).toContain('My feedback');
  });

  it('Admin and TA see all feedback with the interviewer column, and no submit controls or pending call', () => {
    for (const role of ['ADMIN', 'TA'] as const) {
      TestBed.resetTestingModule();
      const s = svc();
      TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: FeedbackService, useValue: s }] });
      login([role]);
      const f = TestBed.createComponent(FeedbackComponent);
      f.detectChanges();
      expect(s['pending']).not.toHaveBeenCalled();
      expect(text(f)).not.toContain('Give feedback');
      expect(text(f)).not.toContain('Waiting for your feedback');
      const headers = Array.from((f.nativeElement as HTMLElement).querySelectorAll('th')).map((h) => h.textContent!.trim());
      expect(headers).toContain('Interviewer');
      expect(text(f)).toContain('Aarav Mehta');
    }
  });

  it('an interviewer’s table has no interviewer column (it is always themselves)', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: FeedbackService, useValue: svc() }] });
    login(['INTERVIEWER']);
    const f = TestBed.createComponent(FeedbackComponent);
    f.detectChanges();
    const headers = Array.from((f.nativeElement as HTMLElement).querySelectorAll('th')).map((h) => h.textContent!.trim());
    expect(headers).not.toContain('Interviewer');
  });

  it('sends filters to the API from page 1 and offers the four recommendations', () => {
    const s = svc();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: FeedbackService, useValue: s }] });
    login(['TA']);
    const f = TestBed.createComponent(FeedbackComponent);
    f.detectChanges();
    const cmp = f.componentInstance as any;
    cmp.page.set(2);
    cmp.recommendation.setValue('REJECTED');
    expect(s['list'].mock.calls.at(-1)[0]).toMatchObject({ page: 1, recommendation: 'REJECTED', sort: 'submittedAt,desc' });
    expect(RECOMMENDATIONS.map((o) => o.label)).toEqual(['Selected', 'Rejected', 'On Hold', 'Next Round']);
  });

  it('shows empty and error states', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: FeedbackService, useValue: svc({ list: vi.fn(() => of(page([]))) }) }] });
    login(['TA']);
    const f = TestBed.createComponent(FeedbackComponent);
    f.detectChanges();
    expect(text(f)).toContain('No feedback yet');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: FeedbackService, useValue: svc({ list: vi.fn(() => throwError(() => new Error('x'))) }) }] });
    login(['TA']);
    const g = TestBed.createComponent(FeedbackComponent);
    g.detectChanges();
    expect(text(g)).toContain('Could not load feedback');
  });
});

describe('FeedbackFormDialogComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());
  const setup = (s = svc()) => {
    const close = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: FeedbackService, useValue: s }, { provide: MatDialogRef, useValue: { close } }, { provide: MAT_DIALOG_DATA, useValue: pending }] });
    const f = TestBed.createComponent(FeedbackFormDialogComponent);
    f.detectChanges();
    return { f, cmp: f.componentInstance as any, close, s };
  };
  const filled = { technicalRating: 4, communicationRating: 5, problemSolvingRating: 3, overallRating: 4, recommendation: 'SELECTED' };

  it('shows the candidate and round, with a 1 to 5 scale', () => {
    const { f, cmp } = setup();
    expect(text(f)).toContain('Aarav Mehta');
    expect(text(f)).toContain('Technical');
    expect(cmp.scale).toEqual([1, 2, 3, 4, 5]);
  });

  it('blocks an empty form: every rating and the recommendation are required', () => {
    const { cmp, s } = setup();
    cmp.save();
    expect(s['submit']).not.toHaveBeenCalled();
    expect(cmp.err('technicalRating')).toBe('Choose a rating from 1 to 5');
    expect(cmp.form.controls.recommendation.invalid).toBe(true);
  });

  it('rejects ratings outside 1 to 5', () => {
    const { cmp, s } = setup();
    cmp.form.patchValue({ ...filled, technicalRating: 6 });
    cmp.save();
    expect(s['submit']).not.toHaveBeenCalled();
    cmp.form.patchValue({ technicalRating: 0 });
    cmp.save();
    expect(s['submit']).not.toHaveBeenCalled();
  });

  it('submits with the interview ID, trimmed comments, and no time field', () => {
    const { cmp, s, close } = setup();
    cmp.form.patchValue({ ...filled, comments: '  Strong candidate  ' });
    cmp.save();
    expect(s['submit']).toHaveBeenCalledWith({ interviewId: 4, technicalRating: 4, communicationRating: 5, problemSolvingRating: 3, overallRating: 4, comments: 'Strong candidate', recommendation: 'SELECTED' });
    expect(close).toHaveBeenCalled();
  });

  it('shows the server’s message when it is refused (for example already submitted) and stays open', () => {
    const error = new HttpErrorResponse({ status: 409, error: { message: 'You have already submitted feedback for this interview' } });
    const { cmp, close } = setup(svc({ submit: vi.fn(() => throwError(() => error)) }));
    cmp.form.patchValue(filled);
    cmp.save();
    expect(close).not.toHaveBeenCalled();
    expect(cmp.formError()).toMatch(/already submitted/);
    expect(cmp.saving()).toBe(false);
  });
});
