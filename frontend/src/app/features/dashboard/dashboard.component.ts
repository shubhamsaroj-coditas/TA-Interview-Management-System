import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, type Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { debounceTime, distinctUntilChanged, merge, timer } from 'rxjs';
import { INTERVIEW_STATUS, type StatusTone } from '../../shared/status/status';
import { SessionService } from '../../core/services/session.service';
import { EmptyStateComponent } from '../../shared/empty-state/empty-state.component';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { StatCardComponent } from '../../shared/stat-card/stat-card.component';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { CancelInterviewDialogComponent } from './cancel-interview-dialog.component';
import { DashboardService, type DashboardSummary, type Option, type ScheduleRow } from './dashboard.service';
import { InterviewDetailDialogComponent } from './interview-detail-dialog.component';
import { InterviewFormDialogComponent } from '../scheduling/interview-form-dialog.component';
import { SchedulingService } from '../scheduling/scheduling.service';
import { LatestOnly } from '../../core/latest-only';

interface CardDef {
  key: keyof DashboardSummary;
  label: string;
  icon: string;
  tone: StatusTone;
}

/** Refresh interval for the live counts and tables. */
const REFRESH_MS = 60_000;

@Component({
  selector: 'app-dashboard',
  imports: [
    ReactiveFormsModule, MatTableModule, MatSortModule, MatPaginatorModule, MatButtonModule, MatButtonToggleModule,
    MatIconModule, MatMenuModule, MatFormFieldModule, MatInputModule, MatSelectModule,
    PageHeaderComponent, StatCardComponent, StatusBadgeComponent, EmptyStateComponent, LocalDateTimePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit {
  private readonly latest = new LatestOnly();
  private readonly service = inject(DashboardService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly session = inject(SessionService);
  private readonly scheduling = inject(SchedulingService);

  protected readonly cards: readonly CardDef[] = [
    { key: 'todaysInterviews', label: "Today's Interviews", icon: 'today', tone: 'info' },
    { key: 'upcomingInterviews', label: 'Upcoming Interviews', icon: 'event_upcoming', tone: 'neutral' },
    { key: 'completedInterviews', label: 'Completed Interviews', icon: 'task_alt', tone: 'success' },
    { key: 'interviewsInProgress', label: 'Interviews In Progress', icon: 'play_circle', tone: 'purple' },
    { key: 'candidatesArrived', label: 'Candidates Arrived', icon: 'how_to_reg', tone: 'success' },
    { key: 'candidatesYetToArrive', label: 'Candidates Yet to Arrive', icon: 'hourglass_top', tone: 'warning' },
    { key: 'cancelledInterviews', label: 'Cancelled Interviews', icon: 'event_busy', tone: 'danger' },
    { key: 'noShowCandidates', label: 'No-Show Candidates', icon: 'person_off', tone: 'danger' },
  ];

  protected readonly columns = [
    'candidateName', 'candidateCode', 'contactNumber', 'position', 'department', 'interviewDate', 'scheduledTime',
    'round', 'interviewer', 'panel', 'mode', 'status', 'actions',
  ];
  protected readonly statuses = Object.entries(INTERVIEW_STATUS).map(([value, s]) => ({ value, label: s.label }));

  /** Cancelling is for Admin and TA; interviewers also get no interviewer filter or contact numbers from the API. */
  protected readonly canCancel = computed(() => this.session.hasAnyRole(['ADMIN', 'TA']));
  protected readonly isStaff = computed(() => this.session.hasAnyRole(['ADMIN', 'TA', 'RECEPTION']));

  protected readonly summary = signal<DashboardSummary | null>(null);
  protected readonly rows = signal<ScheduleRow[]>([]);
  /** Keeps a row (and its open menu) alive when the periodic refresh brings new objects. */
  protected readonly trackRow = (_: number, r: ScheduleRow): number => r.id;
  protected readonly total = signal(0);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  /** A background refresh failed: the table shows older data, and says so. */
  protected readonly stale = signal(false);
  protected readonly departments = signal<Option[]>([]);
  protected readonly interviewers = signal<Option[]>([]);

  protected readonly scope = signal<'today' | 'upcoming'>('today');
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<Sort>({ active: 'scheduledStart', direction: 'asc' });

  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly status = new FormControl('', { nonNullable: true });
  protected readonly department = new FormControl<number | ''>('', { nonNullable: true });
  protected readonly interviewer = new FormControl<number | ''>('', { nonNullable: true });
  protected readonly mode = new FormControl('', { nonNullable: true });

  private readonly activeFilters = signal(0);
  protected readonly hasFilters = computed(() => this.activeFilters() > 0);

  ngOnInit(): void {
    this.search.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.filtersChanged());
    merge(this.status.valueChanges, this.department.valueChanges, this.interviewer.valueChanges, this.mode.valueChanges)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.filtersChanged());
    this.service.departments().subscribe((p) => this.departments.set(p.content));
    if (this.isStaff()) this.service.interviewers().subscribe((list) => this.interviewers.set(list));

    this.refreshAll();
    // Keep counts and tables current without a manual reload (silent: no progress bar, no error toasts).
    timer(REFRESH_MS, REFRESH_MS).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refreshAll(true));
  }

  protected refreshAll(silent = false): void {
    this.service.summary(silent).subscribe({ next: (s) => this.summary.set(s), error: () => undefined });
    this.loadRows(silent);
  }

  protected value(key: keyof DashboardSummary): string | number {
    const s = this.summary();
    return s ? (s[key] as number) : '–';
  }

  private loadRows(silent = false): void {
    const { active, direction } = this.sort();
    this.service
      .interviews(
        {
          scope: this.scope(),
          page: this.page() + 1,
          size: this.size(),
          sort: direction ? `${active},${direction}` : undefined,
          q: this.search.value.trim(),
          status: this.status.value,
          departmentId: this.department.value,
          interviewerId: this.interviewer.value,
          mode: this.mode.value,
        },
        silent,
      )
      .pipe(this.latest.only(silent)).subscribe({
        next: (p) => {
          this.rows.set(p.content);
          this.total.set(p.totalElements);
          this.failed.set(false);
          this.stale.set(false);
          this.loaded.set(true);
        },
        error: () => {
          if (!silent) this.failed.set(true);
          else this.stale.set(true);
          this.loaded.set(true);
        },
      });
  }

  private activeFilterCount(): number {
    return [this.search.value.trim(), this.status.value, this.department.value, this.interviewer.value, this.mode.value].filter((v) => v !== '').length;
  }

  private filtersChanged(): void {
    this.activeFilters.set(this.activeFilterCount());
    this.page.set(0);
    this.loadRows();
  }

  protected clearFilters(): void {
    this.search.setValue('', { emitEvent: false });
    this.status.setValue('', { emitEvent: false });
    this.department.setValue('', { emitEvent: false });
    this.interviewer.setValue('', { emitEvent: false });
    this.mode.setValue('', { emitEvent: false });
    this.filtersChanged();
  }

  protected setScope(scope: 'today' | 'upcoming'): void {
    if (scope === this.scope()) return;
    this.scope.set(scope);
    // The Status filter does not apply to upcoming (always Scheduled).
    this.status.setValue('', { emitEvent: false });
    this.filtersChanged();
  }

  protected onPage(e: PageEvent): void {
    this.page.set(e.pageIndex);
    this.size.set(e.pageSize);
    this.loadRows();
  }

  protected onSort(s: Sort): void {
    this.sort.set(s);
    this.page.set(0);
    this.loadRows();
  }

  protected modeLabel(mode: string | null): string {
    return mode === 'ONLINE' ? 'Online' : mode === 'OFFLINE' ? 'Offline' : '—';
  }

  protected view(row: ScheduleRow): void {
    this.dialog.open(InterviewDetailDialogComponent, { data: { id: row.id, name: row.candidateName }, maxWidth: '95vw' });
  }

  protected scheduleNew(): void {
    this.dialog.open(InterviewFormDialogComponent, { data: {}, maxWidth: '95vw' }).afterClosed().subscribe((saved) => saved && this.refreshAll());
  }

  protected reschedule(row: ScheduleRow): void {
    this.scheduling.get(row.id).subscribe((interview) => {
      this.dialog.open(InterviewFormDialogComponent, { data: { interview }, maxWidth: '95vw' }).afterClosed().subscribe((saved) => saved && this.refreshAll());
    });
  }

  protected cancel(row: ScheduleRow): void {
    this.dialog
      .open(CancelInterviewDialogComponent, { data: row, maxWidth: '95vw' })
      .afterClosed()
      .subscribe((done) => done && this.refreshAll());
  }
}
