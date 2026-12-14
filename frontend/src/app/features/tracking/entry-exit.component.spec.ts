import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '../../core/services/session.service';
import { EntryExitComponent } from './entry-exit.component';
import { TrackingService, type TrackingRow } from './tracking.service';
import { formatMinutes, fromZonedInput, toZonedInput } from './zoned-time';

const row = (over: Partial<TrackingRow> = {}): TrackingRow => ({
  visitId: 1, date: '2026-12-14', candidateId: 1, candidateCode: 'CAN-2026-00001', candidateName: 'Aarav Mehta', contactNumber: '9876510001',
  position: 'Engineer', scheduledStart: '2026-12-14T04:30:00.000Z', entryTime: '2026-12-14T04:25:00.000Z', interviewStart: null, interviewEnd: null,
  exitTime: null, waitingMinutes: 21, interviewMinutes: null, officeMinutes: null, waitingExceeded: true, status: 'WAITING', isWalkIn: false,
  addedBy: 'Priya Sharma', interviews: [{ id: 5, round: 'Round 1', scheduledStart: '2026-12-14T04:30:00.000Z', status: 'SCHEDULED', actualStart: null, actualEnd: null, interviewerName: 'Anita', canProgress: true }], ...over,
});

function setup(roles: Array<'ADMIN' | 'TA' | 'RECEPTION' | 'INTERVIEWER'>, rows: TrackingRow[]) {
  sessionStorage.clear();
  const service = { list: vi.fn(() => of({ content: rows, page: 1, size: 10, totalElements: rows.length, totalPages: 1, date: '2026-12-14', waitingThresholdMinutes: 15, timezone: 'Asia/Kolkata' })) };
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: TrackingService, useValue: service }] });
  TestBed.inject(SessionService).setSession('t', { id: 1, email: 'u@test.local', fullName: 'User', roles }, 'r');
  const fixture = TestBed.createComponent(EntryExitComponent);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, cmp: fixture.componentInstance as any };
}

describe('EntryExitComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('shows the 14 columns and highlights a candidate waiting too long (TRK-10)', () => {
    const { el } = setup(['TA'], [row()]);
    const headers = [...el.querySelectorAll('th')].map((h) => h.textContent!.trim());
    expect(headers).toEqual(['Candidate Name', 'Candidate ID', 'Contact Number', 'Position', 'Scheduled Interview Time', 'Actual Entry Time', 'Interview Start Time', 'Interview End Time', 'Actual Exit Time', 'Total Waiting Time', 'Total Interview Duration', 'Candidate Status', 'Added By', 'Action']);
    expect(el.querySelector('tr.overdue')).not.toBeNull();
    expect(el.querySelector('tr.mat-mdc-row')!.textContent).toContain('21 min');
  });

  it('does not highlight a row within the limit', () => {
    const { el } = setup(['TA'], [row({ waitingExceeded: false, waitingMinutes: 15 })]);
    expect(el.querySelector('tr.overdue')).toBeNull();
  });

  it('offers actions by status and role', () => {
    const { cmp } = setup(['RECEPTION'], []);
    const labels = (r: TrackingRow) => cmp.actions(r).map((a: any) => a.label);
    expect(labels(row({ status: 'EXPECTED', entryTime: null }))).toEqual(['Check in', 'Mark No Show']);
    expect(labels(row({ status: 'WAITING' }))).toEqual(['Check out']); // reception cannot start interviews
    expect(labels(row({ status: 'CHECKED_OUT', exitTime: 'x' }))).toEqual([]);
  });

  it('lets TA start and end interviews, and only Admin correct times', () => {
    const ta = setup(['TA'], []).cmp;
    expect(ta.actions(row()).map((a: any) => a.label)).toEqual(['Start Round 1', 'Check out', 'View history']);
    const running = row({ status: 'IN_PROGRESS', interviews: [{ ...row().interviews[0], status: 'IN_PROGRESS' }] });
    expect(ta.actions(running).map((a: any) => a.label)).toEqual(['End Round 1', 'View history']);
    TestBed.resetTestingModule();
    const admin = setup(['ADMIN'], []).cmp;
    expect(admin.actions(row()).map((a: any) => a.label)).toContain('Correct times');
    expect(ta.actions(row()).map((a: any) => a.label)).not.toContain('Correct times');
  });

  it('interviewers only get progress actions on interviews they may progress', () => {
    const { cmp } = setup(['INTERVIEWER'], []);
    expect(cmp.actions(row()).map((a: any) => a.label)).toEqual(['Start Round 1']);
    const notMine = row({ interviews: [{ ...row().interviews[0], canProgress: false }] });
    expect(cmp.actions(notMine)).toEqual([]);
  });

  it('shows an empty state', () => {
    expect(setup(['TA'], []).el.textContent).toContain('No candidates expected on this date');
  });
});

describe('time helpers', () => {
  it('converts between UTC and wall-clock time in the display timezone', () => {
    expect(toZonedInput('2026-12-14T04:30:00.000Z', 'Asia/Kolkata')).toBe('2026-12-14T10:00');
    expect(fromZonedInput('2026-12-14T10:00', 'Asia/Kolkata')).toBe('2026-12-14T04:30:00.000Z');
    expect(fromZonedInput('2026-07-01T09:00', 'America/New_York')).toBe('2026-07-01T13:00:00.000Z'); // daylight saving
    expect(fromZonedInput('nonsense', 'UTC')).toBeNull();
  });
  it('formats minutes', () => {
    expect([formatMinutes(75), formatMinutes(45), formatMinutes(120), formatMinutes(null)]).toEqual(['1 h 15 min', '45 min', '2 h', '—']);
  });
});
