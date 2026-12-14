import { TestBed } from '@angular/core/testing';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '../../core/services/session.service';
import { InterviewFormDialogComponent } from './interview-form-dialog.component';
import { ScheduleComponent } from './schedule.component';
import { SchedulingService, type CalendarItem } from './scheduling.service';

const item = (over: Partial<CalendarItem> = {}): CalendarItem => ({
  id: 1, start: '2026-12-14T04:30:00.000Z', end: '2026-12-14T05:30:00.000Z', candidateName: 'Aarav Mehta', round: 'Round 1', interviewerName: 'Anita', mode: 'ONLINE', status: 'SCHEDULED', ...over,
});

function service(items: CalendarItem[] = []) {
  return {
    calendar: vi.fn(() => of(items)),
    list: vi.fn(() => of({ content: [], page: 1, size: 10, totalElements: 0, totalPages: 1 })),
    candidates: vi.fn(() => of([{ id: 1, code: 'CAN-1', fullName: 'Aarav Mehta', email: 'a@x.com', mobile: '999', position: 'Dev', department: 'Eng' }])),
    interviewers: vi.fn(() => of([{ id: 1, name: 'Anita' }, { id: 2, name: 'Vikram' }])),
    availability: vi.fn(() => of({ interviewerName: 'Anita', busy: [{ interviewId: 9, start: '2026-12-20T04:30:00.000Z', end: '2026-12-20T05:30:00.000Z', round: 'R', candidateName: 'X' }], free: [] })),
    create: vi.fn(() => of({ id: 5, start: '2026-12-20T04:30:00.000Z' })),
  };
}
function login(roles: Array<'ADMIN' | 'TA' | 'RECEPTION' | 'INTERVIEWER'>) {
  sessionStorage.clear();
  TestBed.inject(SessionService).setSession('t', { id: 1, email: 'u@test.local', fullName: 'U', roles }, 'r');
}

describe('ScheduleComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('shows the Schedule New Interview button only to Admin and TA', () => {
    for (const [roles, visible] of [[['TA'], true], [['ADMIN'], true], [['RECEPTION'], false], [['INTERVIEWER'], false]] as const) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: SchedulingService, useValue: service() }] });
      login([...roles]);
      const f = TestBed.createComponent(ScheduleComponent);
      f.detectChanges();
      expect((f.nativeElement as HTMLElement).textContent!.includes('Schedule New Interview')).toBe(visible);
    }
  });

  it('switches between day, week and month and asks the API for the right range', () => {
    const svc = service();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: SchedulingService, useValue: svc }] });
    login(['TA']);
    const f = TestBed.createComponent(ScheduleComponent);
    f.detectChanges();
    const cmp = f.componentInstance as any;
    const [from, to] = svc.calendar.mock.calls[0] as unknown as [string, string];
    expect(new Date(to).getTime() - new Date(from).getTime()).toBe(6 * 86_400_000); // a week
    expect(new Date(`${from}T00:00:00Z`).getUTCDay()).toBe(1); // starts Monday
    cmp.setView('month');
    const [mFrom, mTo] = svc.calendar.mock.calls[1] as unknown as [string, string];
    expect(new Date(mTo).getTime() - new Date(mFrom).getTime()).toBe(41 * 86_400_000); // six weeks
    cmp.setView('day');
    const [dFrom, dTo] = svc.calendar.mock.calls[2] as unknown as [string, string];
    expect(dFrom).toBe(dTo);
  });

  it('places an interview on the right day in the display timezone', () => {
    const svc = service([item({ start: '2026-12-14T20:00:00.000Z' })]); // 15 Dec 01:30 in Asia/Kolkata
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: SchedulingService, useValue: svc }] });
    login(['TA']);
    const f = TestBed.createComponent(ScheduleComponent);
    const cmp = f.componentInstance as any;
    cmp.anchor.set('2026-12-15');
    cmp.setView('week');
    f.detectChanges();
    const days = cmp.cells().filter((c: any) => c.items.length).map((c: any) => c.date);
    expect(days).toEqual(['2026-12-15']);
  });
});

describe('InterviewFormDialogComponent', () => {
  function open(data: unknown = {}) {
    const svc = service();
    TestBed.configureTestingModule({
      providers: [
        { provide: SchedulingService, useValue: svc },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
      ],
    });
    const f = TestBed.createComponent(InterviewFormDialogComponent);
    f.detectChanges();
    return { f, svc, cmp: f.componentInstance as any, el: f.nativeElement as HTMLElement };
  }
  beforeEach(() => TestBed.resetTestingModule());

  it('does not submit an empty form and shows required errors (SCH-03)', () => {
    const { f, svc, cmp, el } = open();
    cmp.submit();
    f.detectChanges();
    expect(svc.create).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Choose a candidate from the list');
    expect(el.textContent).toContain('Enter the interview round');
    expect(el.textContent).toContain('Choose an interviewer');
  });

  it('requires a link online and a room offline, and only shows the relevant field (SCH-08, SCH-09)', () => {
    const { f, cmp, el } = open();
    cmp.form.controls.mode.setValue('ONLINE');
    f.detectChanges();
    expect(el.querySelector('input[formcontrolname=meetingLink]')).not.toBeNull();
    expect(el.querySelector('input[formcontrolname=room]')).toBeNull();
    expect(cmp.form.controls.meetingLink.valid).toBe(false);
    cmp.form.controls.meetingLink.setValue('not a link');
    expect(cmp.form.controls.meetingLink.hasError('pattern')).toBe(true);
    cmp.form.controls.meetingLink.setValue('https://meet.example.com/x');
    expect(cmp.form.controls.meetingLink.valid).toBe(true);
    cmp.form.controls.mode.setValue('OFFLINE');
    f.detectChanges();
    expect(cmp.form.controls.room.valid).toBe(false);
    expect(el.querySelector('input[formcontrolname=room]')).not.toBeNull();
  });

  it('removes the chosen interviewer from the panel options (SCH-07)', () => {
    const { cmp } = open();
    cmp.form.controls.interviewerId.setValue(1);
    cmp.form.controls.panelIds.setValue([1, 2]);
    cmp.onInterviewerChange();
    expect(cmp.form.controls.panelIds.value).toEqual([2]);
    expect(cmp.panelOptions().map((p: any) => p.id)).toEqual([2]);
  });

  it('shows the interviewer\'s existing bookings for the chosen day', () => {
    const { f, cmp, el } = open();
    cmp.form.controls.interviewerId.setValue(1);
    cmp.form.controls.date.setValue('2026-12-20');
    f.detectChanges();
    expect(el.querySelector('.busy')?.textContent).toContain('Anita is booked');
  });

  it('asks for a reason when rescheduling and pre-fills the current values', () => {
    const interview = { id: 3, candidateName: 'Aarav', candidateCode: 'C1', position: 'Dev', round: 'R1', interviewerId: 1, panel: [{ id: 2, name: 'V' }], start: '2026-12-20T04:30:00.000Z', durationMin: 45, mode: 'OFFLINE', meetingLink: null, room: 'Room 1' };
    const { f, cmp, el } = open({ interview });
    expect(cmp.form.controls.date.value).toBe('2026-12-20');
    expect(cmp.form.controls.time.value).toBe('10:00'); // Asia/Kolkata
    expect(cmp.form.controls.panelIds.value).toEqual([2]);
    cmp.submit();
    f.detectChanges();
    expect(cmp.form.controls.reason.hasError('required')).toBe(true);
    expect(el.textContent).toContain('Reschedule interview');
  });
});
