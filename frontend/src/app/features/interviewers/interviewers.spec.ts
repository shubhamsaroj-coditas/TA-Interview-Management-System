import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmService } from '../../core/services/confirm.service';
import { SessionService } from '../../core/services/session.service';
import { InterviewerDetailDialogComponent } from './interviewer-detail-dialog.component';
import { InterviewerFormDialogComponent } from './interviewer-form-dialog.component';
import { InterviewersComponent } from './interviewers.component';
import { InterviewersService, type Interviewer } from './interviewers.service';

type R = 'ADMIN' | 'TA' | 'RECEPTION' | 'INTERVIEWER';
const iv = (over: Partial<Interviewer> = {}): Interviewer => ({
  id: 1, employeeId: 'E1', name: 'Anita Rao', email: 'a@x.com', contact: null, departmentId: 1, department: 'Engineering', designation: 'Manager',
  skills: ['Java', 'System design'], status: 'ACTIVE', userId: null, userEmail: null, upcomingCount: 0, ...over,
});
const page = (rows: Interviewer[]) => ({ content: rows, page: 1, size: 10, totalElements: rows.length, totalPages: 1 });

function svc(over: Record<string, unknown> = {}): Record<string, any> {
  return {
    list: vi.fn(() => of(page([iv()]))),
    skills: vi.fn(() => of(['Java'])),
    departments: vi.fn(() => of({ content: [{ id: 1, name: 'Engineering' }], page: 1, size: 100, totalElements: 1, totalPages: 1 })),
    linkableUsers: vi.fn(() => of([{ id: 5, fullName: 'Rhea', email: 'rhea@x.com' }])),
    create: vi.fn((b: unknown) => of({ ...iv(), ...(b as object) })),
    update: vi.fn((_id: number, b: unknown) => of({ ...iv(), ...(b as object) })),
    setStatus: vi.fn(() => of(iv())),
    availability: vi.fn(() => of({ interviewerId: 1, interviewerName: 'Anita', active: true, date: '2026-12-14', busy: [], free: [] })),
    interviews: vi.fn(() => of({ content: [], page: 1, size: 5, totalElements: 0, totalPages: 1 })),
    ...over,
  };
}
function login(roles: R[]) {
  sessionStorage.clear();
  TestBed.inject(SessionService).setSession('t', { id: 1, email: 'u@test.local', fullName: 'U', roles }, 'r');
}
const text = (f: { nativeElement: unknown }) => (f.nativeElement as HTMLElement).textContent ?? '';

describe('InterviewersComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('lists interviewers with skills and status, and sends filters from page 1', () => {
    const s = svc();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: InterviewersService, useValue: s }] });
    login(['TA']);
    const f = TestBed.createComponent(InterviewersComponent);
    f.detectChanges();
    expect(text(f)).toContain('Anita Rao');
    expect(text(f)).toContain('System design');
    const cmp = f.componentInstance as any;
    cmp.page.set(2);
    cmp.skill.setValue('Java');
    expect(s['list'].mock.calls.at(-1)[0]).toMatchObject({ page: 1, skill: 'Java', sort: 'name,asc' });
  });

  it('shows a retry state when loading fails and an empty state when nothing matches', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: InterviewersService, useValue: svc({ list: vi.fn(() => throwError(() => new Error('x'))) }) }] });
    login(['TA']);
    const f = TestBed.createComponent(InterviewersComponent);
    f.detectChanges();
    expect(text(f)).toContain('Could not load interviewers');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: InterviewersService, useValue: svc({ list: vi.fn(() => of(page([]))) }) }] });
    login(['TA']);
    const g = TestBed.createComponent(InterviewersComponent);
    g.detectChanges();
    expect(text(g)).toContain('No interviewers found');
  });

  it('deactivates straight away when there are no upcoming interviews', () => {
    const s = svc();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: InterviewersService, useValue: s }] });
    login(['TA']);
    const f = TestBed.createComponent(InterviewersComponent);
    f.detectChanges();
    (f.componentInstance as any).toggleStatus(iv());
    expect(s['setStatus']).toHaveBeenCalledWith(1, false);
  });

  it('warns before deactivating someone with upcoming interviews, and only goes ahead on confirm', () => {
    const conflict = new HttpErrorResponse({ status: 409, error: { message: 'This interviewer has 1 upcoming interview.', details: [{ field: 'upcoming', message: 'Round 1 with Tara' }] } });
    const setStatus = vi.fn((_id: number, _active: boolean, ack = false) => (ack ? of(iv({ status: 'INACTIVE' })) : throwError(() => conflict)));
    const confirm = vi.fn(() => of(true));
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: InterviewersService, useValue: svc({ setStatus }) }, { provide: ConfirmService, useValue: { confirm } }] });
    login(['TA']);
    const f = TestBed.createComponent(InterviewersComponent);
    f.detectChanges();
    (f.componentInstance as any).toggleStatus(iv({ upcomingCount: 1 }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect((confirm.mock.calls[0] as any[])[0].message).toContain('Round 1 with Tara');
    expect(setStatus).toHaveBeenLastCalledWith(1, false, true);
  });

  it('does not deactivate when the warning is declined', () => {
    const conflict = new HttpErrorResponse({ status: 409, error: { message: 'busy', details: [] } });
    const setStatus = vi.fn(() => throwError(() => conflict));
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: InterviewersService, useValue: svc({ setStatus }) }, { provide: ConfirmService, useValue: { confirm: () => of(false) } }] });
    login(['TA']);
    const f = TestBed.createComponent(InterviewersComponent);
    f.detectChanges();
    (f.componentInstance as any).toggleStatus(iv());
    expect(setStatus).toHaveBeenCalledTimes(1);
  });

  it('activates an inactive interviewer', () => {
    const s = svc();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: InterviewersService, useValue: s }] });
    login(['TA']);
    const f = TestBed.createComponent(InterviewersComponent);
    f.detectChanges();
    (f.componentInstance as any).toggleStatus(iv({ status: 'INACTIVE' }));
    expect(s['setStatus']).toHaveBeenCalledWith(1, true);
  });
});

describe('InterviewerFormDialogComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());
  const setup = (roles: R[], data: Interviewer | null = null, s = svc()) => {
    const close = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: InterviewersService, useValue: s }, { provide: MatDialogRef, useValue: { close } }, { provide: MAT_DIALOG_DATA, useValue: data }, { provide: MatDialog, useValue: {} }] });
    login(roles);
    const f = TestBed.createComponent(InterviewerFormDialogComponent);
    f.detectChanges();
    return { f, cmp: f.componentInstance as any, close, s };
  };
  const fill = (cmp: any, over: Record<string, unknown> = {}) => cmp.form.patchValue({ employeeId: 'E9', name: 'Rhea Kapur', email: 'r@x.com', ...over });

  it('blocks an empty form and a bad employee ID', () => {
    const { cmp, s } = setup(['TA']);
    cmp.save();
    expect(s['create']).not.toHaveBeenCalled();
    expect(cmp.err('employeeId')).toBe('Enter the employee ID');
    fill(cmp, { employeeId: 'has space' });
    cmp.save();
    expect(cmp.err('employeeId')).toMatch(/letters, numbers/);
  });

  it('turns the skills text into a clean list', () => {
    const { cmp, s } = setup(['TA']);
    fill(cmp, { skills: ' Angular, , Node.js ,' });
    cmp.save();
    expect(s['create']).toHaveBeenCalledWith(expect.objectContaining({ skills: ['Angular', 'Node.js'], contact: null, designation: null, userId: null }));
  });

  it('offers the account link to Admin only, and TA saving does not unlink an existing link', () => {
    const admin = setup(['ADMIN']);
    expect(text(admin.f)).toContain('Linked user account');
    expect(admin.s['linkableUsers']).toHaveBeenCalled();
    TestBed.resetTestingModule();
    const ta = setup(['TA'], iv({ userId: 5, userEmail: 'rhea@x.com' }));
    expect(text(ta.f)).not.toContain('Linked user account');
    expect(ta.s['linkableUsers']).not.toHaveBeenCalled();
    ta.cmp.save();
    expect(ta.s['update']).toHaveBeenCalledWith(1, expect.objectContaining({ userId: 5 }));
  });

  it('puts a duplicate employee ID from the server under that field', () => {
    const error = new HttpErrorResponse({ status: 409, error: { message: 'dup', details: [{ field: 'employeeId', message: 'Employee ID is already used by Anita Rao' }] } });
    const { cmp, close } = setup(['TA'], null, svc({ create: vi.fn(() => throwError(() => error)) }));
    fill(cmp);
    cmp.save();
    expect(close).not.toHaveBeenCalled();
    expect(cmp.err('employeeId')).toMatch(/already used by Anita Rao/);
    expect(cmp.saving()).toBe(false);
  });

  it('edits with values prefilled', () => {
    const { cmp, s } = setup(['TA'], iv());
    expect(cmp.form.value).toMatchObject({ employeeId: 'E1', name: 'Anita Rao', skills: 'Java, System design' });
    cmp.form.patchValue({ designation: 'Director' });
    cmp.save();
    expect(s['update']).toHaveBeenCalledWith(1, expect.objectContaining({ designation: 'Director', skills: ['Java', 'System design'] }));
  });
});

describe('InterviewerDetailDialogComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('loads availability for today and the other tabs only when opened', () => {
    const s = svc();
    TestBed.configureTestingModule({ providers: [{ provide: InterviewersService, useValue: s }, { provide: MAT_DIALOG_DATA, useValue: iv() }] });
    const f = TestBed.createComponent(InterviewerDetailDialogComponent);
    f.detectChanges();
    const cmp = f.componentInstance as any;
    expect(s['availability']).toHaveBeenCalledTimes(1);
    expect(s['availability'].mock.calls[0][1]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(s['interviews']).not.toHaveBeenCalled();
    cmp.onTab(1);
    cmp.onTab(2);
    expect(s['interviews'].mock.calls.map((c: unknown[]) => c[1])).toEqual(['upcoming', 'completed']);
    cmp.day.setValue('2026-12-20');
    expect(s['availability']).toHaveBeenLastCalledWith(1, '2026-12-20');
  });
});
