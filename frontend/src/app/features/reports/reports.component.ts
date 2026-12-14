import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { TimezoneService } from '../../core/services/timezone.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyStateComponent } from '../../shared/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { addDays, dateInZone } from '../tracking/zoned-time';
import {
  INTERVIEW_STATUS_OPTIONS, REPORTS, ReportsService, VISIT_STATUS_OPTIONS,
  type ReportData, type ReportDef, type ReportFilters, type ReportKey,
} from './reports.service';

/** Reports for Admin and TA. All figures, charts and exports come from the server using the same filters. */
@Component({
  selector: 'app-reports',
  imports: [ReactiveFormsModule, MatTableModule, MatPaginatorModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, PageHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reports.component.html',
  styleUrl: './reports.component.scss',
})
export class ReportsComponent implements OnInit {
  private readonly service = inject(ReportsService);
  private readonly toast = inject(ToastService);
  private readonly tz = inject(TimezoneService);

  protected readonly reports = REPORTS;
  protected readonly groups = ['Interviews', 'Candidates', 'Breakdowns', 'Time'] as const;
  protected readonly current = signal<ReportDef>(REPORTS[0]);
  protected readonly data = signal<ReportData | null>(null);
  protected readonly loading = signal(false);
  protected readonly failed = signal<string | null>(null);
  protected readonly exporting = signal(false);
  protected readonly page = signal(0);
  protected readonly size = signal(20);
  protected readonly departments = signal<Array<{ id: number; name: string }>>([]);
  protected readonly interviewers = signal<Array<{ id: number; name: string }>>([]);

  protected readonly statusOptions = computed(() => (this.current().statusKind === 'visit' ? VISIT_STATUS_OPTIONS : INTERVIEW_STATUS_OPTIONS));
  protected readonly columns = computed(() => this.data()?.columns.map((c) => c.key) ?? []);
  protected readonly maxBar = computed(() => Math.max(1, ...(this.data()?.chart?.values ?? [0])));
  protected readonly periodLabel = computed(() => ({ day: 'Date', week: 'Any date in the week', month: 'Any date in the month' })[this.current().period ?? 'day']);

  protected readonly form = new FormGroup({
    date: new FormControl('', { nonNullable: true }),
    from: new FormControl('', { nonNullable: true }),
    to: new FormControl('', { nonNullable: true }),
    departmentId: new FormControl<number | null>(null),
    interviewerId: new FormControl<number | null>(null),
    status: new FormControl('', { nonNullable: true }),
  });

  ngOnInit(): void {
    const today = dateInZone(new Date().toISOString(), this.tz.timezone());
    this.form.patchValue({ date: today, to: today, from: addDays(today, -29) });
    this.service.departments().subscribe({ next: (p) => this.departments.set(p.content), error: () => this.departments.set([]) });
    this.service.interviewers().subscribe({ next: (p) => this.interviewers.set(p.content), error: () => this.interviewers.set([]) });
    this.load();
  }

  protected group(name: string): ReportDef[] {
    return this.reports.filter((r) => r.group === name);
  }

  protected choose(key: ReportKey): void {
    this.current.set(this.reports.find((r) => r.key === key)!);
    this.form.patchValue({ status: '' });
    this.page.set(0);
    this.load();
  }

  /** Only the filters that apply to the open report are sent. */
  protected filters(): ReportFilters {
    const v = this.form.getRawValue();
    const f: ReportFilters = { departmentId: v.departmentId, interviewerId: v.interviewerId, status: v.status };
    if (this.current().period) f.date = v.date;
    else { f.from = v.from; f.to = v.to; }
    return f;
  }

  protected apply(): void {
    const v = this.form.getRawValue();
    if (!this.current().period && v.from && v.to && v.from > v.to) {
      this.failed.set('The start date must be on or before the end date.');
      return;
    }
    this.page.set(0);
    this.load();
  }

  protected reset(): void {
    const today = dateInZone(new Date().toISOString(), this.tz.timezone());
    this.form.reset({ date: today, to: today, from: addDays(today, -29), departmentId: null, interviewerId: null, status: '' });
    this.apply();
  }

  /** The filters the table on screen was built from; the export uses these, not edits that were not applied yet. */
  private applied: ReportFilters | null = null;
  /** Counts requests so a slow earlier response cannot replace a newer one. */
  private requestNo = 0;

  protected load(): void {
    this.loading.set(true);
    this.failed.set(null);
    const no = ++this.requestNo;
    const filters = this.filters();
    this.service.run(this.current().key, filters, this.page() + 1, this.size()).subscribe({
      next: (d) => {
        if (no !== this.requestNo) return;
        this.applied = filters;
        this.data.set(d);
        this.loading.set(false);
      },
      error: (e: unknown) => {
        if (no !== this.requestNo) return;
        this.loading.set(false);
        this.data.set(null);
        this.failed.set(this.message(e));
      },
    });
  }

  protected onPage(e: PageEvent): void {
    this.page.set(e.pageIndex);
    this.size.set(e.pageSize);
    this.load();
  }

  protected download(format: 'csv' | 'xlsx'): void {
    const d = this.data();
    if (!d) return;
    this.exporting.set(true);
    this.service.export(d.key, this.applied ?? this.filters(), format).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${d.key}-${d.from}_to_${d.to}.${format}`;
        a.click();
        URL.revokeObjectURL(url);
        this.exporting.set(false);
      },
      error: () => {
        this.exporting.set(false);
        this.toast.error('Could not export the report. Try again.');
      },
    });
  }

  /** The chart as text for screen readers: the title, then each label with its value. */
  protected chartSummary(d: ReportData): string {
    if (!d.chart) return '';
    return `${d.chart.title}: ${d.chart.labels.map((l, i) => `${l} ${d.chart!.values[i]}`).join(', ')}`;
  }

  protected barPercent(v: number): number {
    return Math.round((v / this.maxBar()) * 100);
  }

  protected cell(row: Record<string, string | number | null>, key: string): string {
    const v = row[key];
    return v === null || v === undefined || v === '' ? '–' : String(v);
  }

  private message(e: unknown): string {
    const body = e instanceof HttpErrorResponse ? (e.error as { message?: string } | null) : null;
    return body?.message || 'Could not load the report. Check your connection and try again.';
  }
}
