import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '../../core/services/session.service';
import { DashboardComponent } from './dashboard.component';
import { DashboardService, type ScheduleRow } from './dashboard.service';

const row = (over: Partial<ScheduleRow> = {}): ScheduleRow => ({
  id: 1, scheduledStart: '2026-12-14T04:30:00.000Z', expectedDurationMin: 60, round: 'Technical Round 1', mode: 'OFFLINE',
  status: 'SCHEDULED', isWalkIn: false, candidateId: 1, candidateCode: 'CAN-2026-00001', candidateName: 'Aarav Mehta',
  contactNumber: '9876510001', position: 'Angular Developer', department: 'Engineering', interviewerId: 2,
  interviewerName: 'Vikram Singh', panelMembers: ['Anita Rao', 'Sanjay Kulkarni'], ...over,
});

function setup(roles: Array<'ADMIN' | 'TA' | 'RECEPTION' | 'INTERVIEWER'>, rows: ScheduleRow[]) {
  sessionStorage.clear();
  const service = {
    summary: vi.fn(() => of({ date: '2026-12-14', timezone: 'Asia/Kolkata', todaysInterviews: 7, upcomingInterviews: 3, completedInterviews: 1, interviewsInProgress: 1, candidatesArrived: 4, candidatesYetToArrive: 2, cancelledInterviews: 1, noShowCandidates: 1 })),
    interviews: vi.fn(() => of({ content: rows, page: 1, size: 10, totalElements: rows.length, totalPages: 1 })),
    departments: vi.fn(() => of({ content: [{ id: 1, name: 'Engineering' }], page: 1, size: 100, totalElements: 1, totalPages: 1 })),
    interviewers: vi.fn(() => of([{ id: 2, name: 'Vikram Singh' }])),
  };
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: DashboardService, useValue: service }] });
  TestBed.inject(SessionService).setSession('t', { id: 1, email: 'u@test.local', fullName: 'User', roles }, 'r');
  const fixture = TestBed.createComponent(DashboardComponent);
  fixture.detectChanges();
  return { fixture, service, el: fixture.nativeElement as HTMLElement };
}

describe('DashboardComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('shows the eight summary cards with their numbers (DSH1-01..08)', () => {
    const { el } = setup(['TA'], [row()]);
    const text = el.querySelector('.cards')!.textContent!;
    for (const label of ["Today's Interviews", 'Upcoming Interviews', 'Completed Interviews', 'Interviews In Progress', 'Candidates Arrived', 'Candidates Yet to Arrive', 'Cancelled Interviews', 'No-Show Candidates']) {
      expect(text).toContain(label);
    }
    expect(el.querySelectorAll('app-stat-card')).toHaveLength(8);
    expect([...el.querySelectorAll('.value')].map((n) => n.textContent!.trim())).toEqual(['7', '3', '1', '1', '4', '2', '1', '1']);
  });

  it('shows the 13 table columns and a row with panel members (DSH1-10, DSH1-11)', () => {
    const { el } = setup(['TA'], [row()]);
    const headers = [...el.querySelectorAll('th')].map((h) => h.textContent!.trim());
    expect(headers).toEqual(['Candidate Name', 'Candidate ID', 'Contact Number', 'Position', 'Department', 'Interview Date', 'Scheduled Time', 'Interview Round', 'Interviewer Name', 'Panel Members', 'Interview Mode', 'Interview Status', 'Action']);
    const cells = el.querySelector('tr.mat-mdc-row')!.textContent!;
    expect(cells).toContain('Aarav Mehta');
    expect(cells).toContain('Anita Rao, Sanjay Kulkarni');
    expect(cells).toContain('10:00'); // 04:30 UTC in Asia/Kolkata
    expect(cells).toContain('Scheduled'); // status badge text
  });

  it('shows a friendly empty state when nothing is scheduled (DSH1-22)', () => {
    const { el } = setup(['TA'], []);
    expect(el.textContent).toContain('No interviews scheduled today');
    expect(el.querySelector('table')).toBeNull();
  });

  it('hides the interviewer filter from interviewers and never asks for the interviewer list', () => {
    const { el, service } = setup(['INTERVIEWER'], [row({ contactNumber: null })]);
    expect(el.textContent).not.toContain('All interviewers');
    expect(service.interviewers).not.toHaveBeenCalled();
    expect(el.querySelector('tr.mat-mdc-row')!.textContent).toContain('—'); // no contact number
  });
});
