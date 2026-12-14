import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '../../core/services/session.service';
import { SchedulingService } from '../scheduling/scheduling.service';
import { WalkInFormDialogComponent } from './walkin-form-dialog.component';
import { WalkInsComponent } from './walkins.component';
import { WalkInsService, type WalkInRow } from './walkins.service';

type R = 'ADMIN' | 'TA' | 'RECEPTION' | 'INTERVIEWER';
const row = (over: Partial<WalkInRow> = {}): WalkInRow => ({ visitId: 1, date: '2026-12-14', arrivalTime: '2026-12-14T05:00:00.000Z', status: 'ARRIVED', candidateId: 7, candidateCode: 'CAN-1', candidateName: 'Walter Hall', contactNumber: '9000012345', position: 'Support', department: null, addedBy: 'Admin', interviewCount: 0, interviewerName: null, ...over });
const page = (rows: WalkInRow[]) => ({ content: rows, page: 1, size: 10, totalElements: rows.length, totalPages: 1 });

function svc(over: Record<string, unknown> = {}): Record<string, any> {
  return {
    permission: vi.fn(() => of({ canAdd: true })),
    list: vi.fn(() => of(page([row()]))),
    match: vi.fn(() => of({ candidate: null })),
    register: vi.fn(() => of({ visitId: 1, interviewId: null, candidate: { id: 7, code: 'CAN-1', fullName: 'Walter Hall', existing: false }, wasExpected: false, arrivedAt: 'x', status: 'ARRIVED' })),
    departments: vi.fn(() => of({ content: [], page: 1, size: 100, totalElements: 0, totalPages: 1 })),
    ...over,
  };
}
function login(roles: R[]) {
  sessionStorage.clear();
  TestBed.inject(SessionService).setSession('t', { id: 1, email: 'u@test.local', fullName: 'U', roles }, 'r');
}
const text = (f: { nativeElement: unknown }) => (f.nativeElement as HTMLElement).textContent ?? '';

describe('WalkInsComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('shows the add button only when the server says the user may add', () => {
    for (const canAdd of [true, false]) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: SchedulingService, useValue: { candidates: () => of([]) } }, { provide: WalkInsService, useValue: svc({ permission: vi.fn(() => of({ canAdd })) }) }] });
      login(['RECEPTION']);
      const f = TestBed.createComponent(WalkInsComponent);
      f.detectChanges();
      expect(text(f).includes('Add Walk-In Candidate')).toBe(canAdd);
    }
  });

  it('hides the button if the permission check fails', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: SchedulingService, useValue: { candidates: () => of([]) } }, { provide: WalkInsService, useValue: svc({ permission: vi.fn(() => throwError(() => new Error('x'))) }) }] });
    login(['RECEPTION']);
    const f = TestBed.createComponent(WalkInsComponent);
    f.detectChanges();
    expect(text(f)).not.toContain('Add Walk-In Candidate');
  });

  it('offers Schedule interview to TA for a walk-in without an interview, and not to Reception', () => {
    for (const [roles, visible] of [[['TA'], true], [['RECEPTION'], false]] as const) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: WalkInsService, useValue: svc() }, { provide: SchedulingService, useValue: { candidates: () => of([]) } }] });
      login([...roles]);
      const f = TestBed.createComponent(WalkInsComponent);
      f.detectChanges();
      expect(text(f).includes('Schedule interview')).toBe(visible);
    }
  });

  it('does not offer scheduling when an interview already exists', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: SchedulingService, useValue: { candidates: () => of([]) } }, { provide: WalkInsService, useValue: svc({ list: vi.fn(() => of(page([row({ interviewCount: 1, interviewerName: 'Anita' })]))) }) }] });
    login(['TA']);
    const f = TestBed.createComponent(WalkInsComponent);
    f.detectChanges();
    expect(text(f)).not.toContain('Schedule interview');
    expect(text(f)).toContain('Anita');
  });

  it('asks the API for today by default and shows an empty state', () => {
    const s = svc({ list: vi.fn(() => of(page([]))) });
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: WalkInsService, useValue: s }, { provide: SchedulingService, useValue: { candidates: () => of([]) } }] });
    login(['TA']);
    const f = TestBed.createComponent(WalkInsComponent);
    f.detectChanges();
    const q = s['list'].mock.calls[0][0];
    expect(q.from).toBe(q.to);
    expect(q.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(text(f)).toContain('No walk-ins in this period');
  });
});

describe('WalkInFormDialogComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());
  const setup = (s = svc()) => {
    const close = vi.fn();
    TestBed.configureTestingModule({ providers: [
      { provide: WalkInsService, useValue: s }, { provide: MatDialogRef, useValue: { close } },
      { provide: SchedulingService, useValue: { interviewers: () => of([{ id: 1, name: 'Anita' }, { id: 2, name: 'Vikram' }]) } },
    ] });
    const f = TestBed.createComponent(WalkInFormDialogComponent);
    f.detectChanges();
    return { f, cmp: f.componentInstance as any, close, s };
  };
  const fill = (cmp: any, over: Record<string, unknown> = {}) => cmp.form.patchValue({ fullName: 'Walter Hall', email: 'w@x.com', mobile: '+91 90000 12345', position: 'Support', ...over });

  it('has no arrival-time field and says it is recorded automatically', () => {
    const { f, cmp } = setup();
    expect(Object.keys(cmp.form.controls)).not.toContain('arrivalTime');
    expect(text(f)).toContain('Arrival time is recorded automatically');
  });

  it('blocks an empty form', () => {
    const { cmp, s } = setup();
    cmp.save();
    expect(s['register']).not.toHaveBeenCalled();
    expect(cmp.err('fullName')).toBe('Enter the candidate name');
    expect(cmp.err('email')).toBe('Enter an email address');
  });

  it('registers with trimmed values, no panel without an interviewer, and closes', () => {
    const { cmp, s, close } = setup();
    fill(cmp, { fullName: ' Walter Hall ', panelIds: [2] });
    cmp.save();
    expect(s['register']).toHaveBeenCalledWith({ fullName: 'Walter Hall', email: 'w@x.com', mobile: '+91 90000 12345', position: 'Support', departmentId: null, interviewerId: null, panelIds: [], round: null, notes: null });
    expect(close).toHaveBeenCalled();
  });

  it('removes the chosen interviewer from the panel choices', () => {
    const { cmp } = setup();
    cmp.form.controls.panelIds.setValue([1, 2]);
    cmp.form.controls.interviewerId.setValue(1);
    expect(cmp.panelChoices().map((p: any) => p.id)).toEqual([2]);
    expect(cmp.form.value.panelIds).toEqual([2]);
  });

  it('shows the existing-candidate prompt when the lookup finds one', async () => {
    vi.useFakeTimers();
    const s = svc({ match: vi.fn(() => of({ candidate: { id: 3, code: 'CAN-3', fullName: 'Kabir Joshi', position: 'QA' } })) });
    const { f, cmp } = setup(s);
    fill(cmp);
    vi.advanceTimersByTime(500);
    f.detectChanges();
    vi.useRealTimers();
    expect(s['match']).toHaveBeenCalledWith('w@x.com', '+91 90000 12345');
    expect(text(f)).toContain('Existing candidate found');
    expect(text(f)).toContain('CAN-3');
  });

  it('shows a conflict (busy interviewer) in the banner and keeps the dialog open', () => {
    const error = new HttpErrorResponse({ status: 409, error: { message: 'Anita is already booked 10:00-11:00', details: [{ field: 'interviewerId', message: 'booked' }] } });
    const { cmp, close } = setup(svc({ register: vi.fn(() => throwError(() => error)) }));
    fill(cmp, { interviewerId: 1 });
    cmp.save();
    expect(close).not.toHaveBeenCalled();
    expect(cmp.formError()).toMatch(/already booked/);
    expect(cmp.saving()).toBe(false);
  });
});
