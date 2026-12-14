import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '../../core/services/session.service';
import { FeedbackService } from '../feedback/feedback.service';
import { CandidateFormDialogComponent } from './candidate-form-dialog.component';
import { CandidateProfileDialogComponent } from './candidate-profile-dialog.component';
import { CandidatesComponent } from './candidates.component';
import { CandidatesService, type Candidate } from './candidates.service';

type R = 'ADMIN' | 'TA' | 'RECEPTION' | 'INTERVIEWER';
const full: Candidate = { id: 1, code: 'CAN-2026-00001', fullName: 'Aarav Mehta', email: 'a@x.com', mobile: '9876510001', position: 'Dev', department: 'Eng', departmentId: 1, totalExperienceYears: 6, source: 'LinkedIn', resume: null, createdAt: '2026-12-01T05:00:00.000Z', createdBy: 'Neha', interviewCount: 1 };
const limited: Candidate = { id: 1, code: 'CAN-2026-00001', fullName: 'Aarav Mehta', position: 'Dev', totalExperienceYears: 6, resume: { name: 'cv.pdf', sizeBytes: 2048, contentType: 'application/pdf' } };

function svc(over: Record<string, unknown> = {}): Record<string, any> {
  return {
    list: vi.fn(() => of({ content: [full], page: 1, size: 10, totalElements: 1, totalPages: 1 })),
    departments: vi.fn(() => of({ content: [{ id: 1, name: 'Eng' }], page: 1, size: 100, totalElements: 1, totalPages: 1 })),
    get: vi.fn(() => of(full)),
    history: vi.fn(() => of([])),
    create: vi.fn(() => of(full)),
    update: vi.fn(() => of(full)),
    ...over,
  };
}
function login(roles: R[]) {
  sessionStorage.clear();
  TestBed.inject(SessionService).setSession('t', { id: 1, email: 'u@test.local', fullName: 'U', roles }, 'r');
}
const text = (f: { nativeElement: unknown }) => (f.nativeElement as HTMLElement).textContent ?? '';

describe('CandidatesComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('offers Add and Review duplicates only to Admin and TA', () => {
    for (const [roles, visible] of [[['TA'], true], [['ADMIN'], true], [['RECEPTION'], false], [['INTERVIEWER'], false]] as const) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: CandidatesService, useValue: svc() }] });
      login([...roles]);
      const f = TestBed.createComponent(CandidatesComponent);
      f.detectChanges();
      expect(text(f).includes('Add candidate')).toBe(visible);
      expect(text(f).includes('Review duplicates')).toBe(visible);
    }
  });

  it('shows contact columns to managers, but not to interviewers or Reception email', () => {
    const headers = (roles: R[]) => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: CandidatesService, useValue: svc({ list: vi.fn(() => of({ content: [limited], page: 1, size: 10, totalElements: 1, totalPages: 1 })) }) }] });
      login(roles);
      const f = TestBed.createComponent(CandidatesComponent);
      f.detectChanges();
      return Array.from((f.nativeElement as HTMLElement).querySelectorAll('th')).map((h) => h.textContent!.trim());
    };
    expect(headers(['TA'])).toEqual(expect.arrayContaining(['Email', 'Mobile', 'Source']));
    const interviewer = headers(['INTERVIEWER']);
    expect(interviewer).toEqual(['ID', 'Name', 'Position', 'Experience', 'Resume']);
    const reception = headers(['RECEPTION']);
    expect(reception).toContain('Mobile');
    expect(reception).not.toContain('Email');
    expect(reception).not.toContain('Resume');
  });

  it('sends search and filters to the API from page 1', () => {
    const s = svc();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: CandidatesService, useValue: s }] });
    login(['TA']);
    const f = TestBed.createComponent(CandidatesComponent);
    f.detectChanges();
    const cmp = f.componentInstance as any;
    cmp.page.set(2);
    cmp.source.setValue('LinkedIn');
    const last = s['list'].mock.calls.at(-1)[0] as Record<string, unknown>;
    expect(last).toMatchObject({ page: 1, size: 10, source: 'LinkedIn', sort: 'fullName,asc' });
    expect(cmp.filtering()).toBe(true);
    cmp.clearFilters();
    expect((s['list'].mock.calls.at(-1)[0] as Record<string, unknown>)['source']).toBe('');
  });

  it('shows a retry state when loading fails', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: CandidatesService, useValue: svc({ list: vi.fn(() => throwError(() => new Error('x'))) }) }] });
    login(['TA']);
    const f = TestBed.createComponent(CandidatesComponent);
    f.detectChanges();
    expect(text(f)).toContain('Could not load candidates');
  });
});

describe('CandidateFormDialogComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());
  const setup = (data: Candidate | null, s = svc()) => {
    const close = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: CandidatesService, useValue: s }, { provide: MatDialogRef, useValue: { close } }, { provide: MAT_DIALOG_DATA, useValue: data }] });
    const f = TestBed.createComponent(CandidateFormDialogComponent);
    f.detectChanges();
    return { f, cmp: f.componentInstance as any, close, s };
  };

  it('blocks an empty form and does not call the API', () => {
    const { cmp, s } = setup(null);
    cmp.save();
    expect(s['create']).not.toHaveBeenCalled();
    expect(cmp.form.controls.fullName.errors?.required).toBe(true);
    expect(cmp.err('email')).toBe('Enter an email address');
  });

  it('rejects a bad email and a short mobile number', () => {
    const { cmp, s } = setup(null);
    cmp.form.patchValue({ fullName: 'Nisha Verma', email: 'nope', mobile: '123', position: 'Dev' });
    cmp.save();
    expect(s['create']).not.toHaveBeenCalled();
    expect(cmp.err('email')).toBe('Enter a valid email address');
    expect(cmp.err('mobile')).toMatch(/valid mobile/);
  });

  it('creates with trimmed values and closes with the saved candidate', () => {
    const { cmp, s, close } = setup(null);
    cmp.form.patchValue({ fullName: ' Nisha Verma ', email: 'n@x.com', mobile: '+91 98200 11122', position: 'Analyst', totalExperienceYears: 3 });
    cmp.save();
    expect(s['create']).toHaveBeenCalledWith({ fullName: 'Nisha Verma', email: 'n@x.com', mobile: '+91 98200 11122', position: 'Analyst', departmentId: null, totalExperienceYears: 3, source: null });
    expect(close).toHaveBeenCalledWith(full);
  });

  it('shows duplicate errors in the banner and highlights the field', () => {
    const error = new HttpErrorResponse({ status: 409, error: { message: 'dup', details: [{ field: 'email', message: 'A candidate with this email already exists: Aarav (CAN-1)' }] } });
    const { cmp, close } = setup(null, svc({ create: vi.fn(() => throwError(() => error)) }));
    cmp.form.patchValue({ fullName: 'Nisha Verma', email: 'a@x.com', mobile: '9820011122', position: 'Analyst' });
    cmp.save();
    expect(close).not.toHaveBeenCalled();
    expect(cmp.formError()).toMatch(/already exists: Aarav/);
    expect(cmp.form.controls.email.invalid).toBe(true);
    expect(cmp.saving()).toBe(false);
  });

  it('edits an existing candidate with its values prefilled', () => {
    const { cmp, s } = setup(full);
    expect(cmp.form.value).toMatchObject({ fullName: 'Aarav Mehta', email: 'a@x.com', position: 'Dev' });
    cmp.form.patchValue({ position: 'Lead Dev' });
    cmp.save();
    expect(s['update']).toHaveBeenCalledWith(1, expect.objectContaining({ position: 'Lead Dev' }));
  });
});

describe('CandidateProfileDialogComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());
  const open = (roles: R[], candidate: Candidate, s = svc()) => {
    TestBed.configureTestingModule({ providers: [{ provide: FeedbackService, useValue: { forCandidate: vi.fn(() => of([{ interviewId: 1, round: 'Technical', interviewStart: '2026-12-14T05:00:00.000Z', averageOverall: 4, feedback: [{ id: 1, interviewerName: 'Vikram', recommendation: 'SELECTED', technicalRating: 4, communicationRating: 4, problemSolvingRating: 4, overallRating: 4, comments: 'Strong', submittedAt: '2026-12-14T06:00:00.000Z' }] }])) } }, { provide: CandidatesService, useValue: { ...s, get: vi.fn(() => of(candidate)) } }, { provide: MatDialogRef, useValue: { close: vi.fn() } }, { provide: MAT_DIALOG_DATA, useValue: { id: 1 } }] });
    login(roles);
    const f = TestBed.createComponent(CandidateProfileDialogComponent);
    f.detectChanges();
    return f;
  };

  it('shows contact details, edit and upload to a manager', () => {
    const t = text(open(['TA'], full));
    expect(t).toContain('a@x.com');
    expect(t).toContain('9876510001');
    expect(t).toContain('Edit');
    expect(t).toContain('Upload');
  });

  it('shows per-round feedback to a manager, and not to an interviewer', () => {
    const t = text(open(['TA'], full));
    expect(t).toContain('Interview feedback');
    expect(t).toContain('Technical');
    expect(t).toContain('Strong');
    TestBed.resetTestingModule();
    const it = text(open(['INTERVIEWER'], limited));
    expect(it).not.toContain('Interview feedback');
  });

  it('shows an interviewer only what the server sent, with no edit or upload', () => {
    const t = text(open(['INTERVIEWER'], limited));
    expect(t).toContain('Aarav Mehta');
    expect(t).toContain('cv.pdf');
    expect(t).toContain('Download');
    expect(t).not.toContain('Email');
    expect(t).not.toContain('Mobile');
    expect(t).not.toContain('Edit');
    expect(t).not.toContain('Replace');
  });

  it('warns about possible duplicates', () => {
    const t = text(open(['TA'], { ...full, possibleDuplicates: [{ id: 2, code: 'CAN-2', fullName: 'Aarav M', email: 'b@x.com', mobile: '1', position: 'Dev', reasons: ['Same name'] }] }));
    expect(t).toContain('Possible duplicate');
    expect(t).toContain('CAN-2');
  });

  it('rejects a wrong file type or an oversized file before uploading', () => {
    const s = svc({ uploadResume: vi.fn(() => of({})) });
    const f = open(['TA'], full, s);
    const cmp = f.componentInstance as any;
    const pick = (file: File) => cmp.upload({ target: { files: [file], value: '' } } as unknown as Event);
    pick(new File(['x'], 'virus.exe'));
    expect(cmp.resumeError()).toMatch(/Only PDF, DOC and DOCX/);
    pick(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.pdf'));
    expect(cmp.resumeError()).toMatch(/larger than 5 MB/);
    expect(s['uploadResume']).not.toHaveBeenCalled();
    pick(new File(['%PDF-1.4'], 'ok.pdf'));
    expect(s['uploadResume']).toHaveBeenCalledTimes(1);
  });
});
