import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastService } from '../../core/services/toast.service';
import { ReportsComponent } from './reports.component';
import { REPORTS, ReportsService, type ReportData } from './reports.service';

const data = (over: Partial<ReportData> = {}): ReportData => ({
  key: 'daily', title: 'Daily Interview Report', timezone: 'Asia/Kolkata', from: '2026-03-10', to: '2026-03-10',
  columns: [{ key: 'candidate', label: 'Candidate' }, { key: 'status', label: 'Status' }],
  summary: [{ label: 'Total interviews', value: 4 }, { label: 'Completed', value: 3 }],
  chart: { title: 'Interviews by status', labels: ['Completed', 'No Show'], values: [3, 1], unit: 'interviews' },
  rule: null,
  page: { content: [{ candidate: 'Cand One', status: 'Completed' }, { candidate: 'Cand Four', status: null }], page: 1, size: 20, totalElements: 2, totalPages: 1 },
  ...over,
});

function svc(over: Record<string, unknown> = {}): Record<string, any> {
  return {
    run: vi.fn(() => of(data())),
    export: vi.fn(() => of(new Blob(['x']))),
    departments: vi.fn(() => of({ content: [{ id: 1, name: 'Engineering' }] })),
    interviewers: vi.fn(() => of({ content: [{ id: 2, name: 'Anita Rao' }] })),
    ...over,
  };
}
const setup = (s = svc()) => {
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: ReportsService, useValue: s }] });
  const f = TestBed.createComponent(ReportsComponent);
  f.detectChanges();
  return { f, cmp: f.componentInstance as any, s, el: f.nativeElement as HTMLElement };
};

describe('ReportsComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('lists all twelve reports and opens the daily report with its summary, chart and table', () => {
    const { el, s } = setup();
    expect(REPORTS).toHaveLength(12);
    expect(el.querySelectorAll('.menu .item')).toHaveLength(12);
    expect(s['run'].mock.calls[0][0]).toBe('daily');
    expect(el.textContent).toContain('Total interviews');
    expect(el.textContent).toContain('Interviews by status');
    expect(el.textContent).toContain('Cand One');
    expect(el.textContent).toContain('–'); // a missing value is shown as a dash
    expect(el.textContent).toContain('Asia/Kolkata');
  });

  it('a date report sends one date; a range report sends from and to', () => {
    const { cmp, s } = setup();
    expect(Object.keys(s['run'].mock.calls[0][1]).sort()).toEqual(['date', 'departmentId', 'interviewerId', 'status']);
    cmp.choose('attendance');
    const f = s['run'].mock.calls.at(-1)[1];
    expect(s['run'].mock.calls.at(-1)[0]).toBe('attendance');
    expect(f.from <= f.to).toBe(true);
    expect(f.date).toBeUndefined();
  });

  it('applying filters reloads from page 1 with the chosen values and the matching status list', () => {
    const { cmp, s } = setup();
    cmp.page.set(3);
    cmp.form.patchValue({ departmentId: 1, interviewerId: 2, status: 'COMPLETED' });
    cmp.apply();
    expect(s['run'].mock.calls.at(-1)[1]).toMatchObject({ departmentId: 1, interviewerId: 2, status: 'COMPLETED' });
    expect(s['run'].mock.calls.at(-1)[2]).toBe(1);
    expect(cmp.statusOptions().map((o: any) => o.label)).toContain('In Progress');
    cmp.choose('attendance');
    expect(cmp.statusOptions().map((o: any) => o.label)).toContain('Checked Out');
    expect(cmp.form.value.status).toBe('');
  });

  it('refuses a range that ends before it starts, without calling the server', () => {
    const { cmp, s } = setup();
    cmp.choose('attendance');
    const calls = s['run'].mock.calls.length;
    cmp.form.patchValue({ from: '2026-03-10', to: '2026-03-01' });
    cmp.apply();
    expect(cmp.failed()).toMatch(/start date/);
    expect(s['run'].mock.calls.length).toBe(calls);
  });

  it('shows the calculation rule when the report has one', () => {
    const { el } = setup(svc({ run: vi.fn(() => of(data({ rule: 'Visits with no check-in are excluded from the average.' }))) }));
    expect(el.textContent).toContain('excluded from the average');
  });

  it('shows an empty state with no chart', () => {
    const { el } = setup(svc({ run: vi.fn(() => of(data({ page: { content: [], page: 1, size: 20, totalElements: 0, totalPages: 1 } }))) }));
    expect(el.textContent).toContain('No data for these filters');
    expect(el.querySelector('.chart')).toBeNull();
  });

  it('shows the server’s message when it refuses', () => {
    const e = new HttpErrorResponse({ status: 400, error: { message: 'Choose a range of at most 366 days' } });
    const { el } = setup(svc({ run: vi.fn(() => throwError(() => e)) }));
    expect(el.textContent).toContain('at most 366 days');
  });

  it('exports with the filters the table was built from, not edits that were not applied', () => {
    (URL as any).createObjectURL = vi.fn(() => 'blob:x');
    (URL as any).revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const { cmp, s } = setup();
    cmp.form.patchValue({ departmentId: 7 }); // edited but Apply not pressed
    cmp.download('csv');
    expect(s['export'].mock.calls[0][1].departmentId).toBeNull();
    click.mockRestore();
  });

  it('a slow earlier response does not replace a newer one', () => {
    const first = new Subject<any>();
    const second = new Subject<any>();
    const run = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: ReportsService, useValue: svc({ run }) }] });
    const f = TestBed.createComponent(ReportsComponent);
    const cmp = f.componentInstance as any;
    cmp.load();
    cmp.load();
    second.next({ key: 'daily', title: 'NEWER', rows: [], from: 'a', to: 'b' });
    first.next({ key: 'daily', title: 'OLDER', rows: [], from: 'a', to: 'b' });
    expect(cmp.data().title).toBe('NEWER');
  });

  it('exports CSV and Excel with the same filters the screen uses', () => {
    const create = vi.fn(() => 'blob:x');
    (URL as any).createObjectURL = create;
    (URL as any).revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const { cmp, s } = setup();
    cmp.form.patchValue({ departmentId: 1 });
    cmp.apply(); // the screen now shows the department 1 table
    cmp.download('csv');
    cmp.download('xlsx');
    expect(s['export'].mock.calls.map((c: any[]) => [c[0], c[1].departmentId, c[2]])).toEqual([['daily', 1, 'csv'], ['daily', 1, 'xlsx']]);
    expect(click).toHaveBeenCalledTimes(2);
    click.mockRestore();
  });

  it('tells the user when an export fails', () => {
    const toast = { error: vi.fn(), success: vi.fn(), info: vi.fn() };
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: ToastService, useValue: toast }, { provide: ReportsService, useValue: svc({ export: vi.fn(() => throwError(() => new Error('x'))) }) }] });
    const f = TestBed.createComponent(ReportsComponent);
    f.detectChanges();
    (f.componentInstance as any).download('csv');
    expect(toast.error).toHaveBeenCalled();
  });
});
