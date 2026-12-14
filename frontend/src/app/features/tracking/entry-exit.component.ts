import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, type Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { debounceTime, distinctUntilChanged, merge, timer, type Observable } from 'rxjs';
import { ConfirmService } from '../../core/services/confirm.service';
import { SessionService } from '../../core/services/session.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyStateComponent } from '../../shared/empty-state/empty-state.component';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { VISIT_STATUS } from '../../shared/status/status';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { CorrectTimeDialogComponent } from './correct-time-dialog.component';
import { HistoryDialogComponent } from './history-dialog.component';
import { TrackingService, type TrackingRow } from './tracking.service';
import { formatMinutes } from './zoned-time';
import { LatestOnly } from '../../core/latest-only';

interface RowAction {
  label: string;
  icon: string;
  run: () => void;
}

/** Waiting times and the table refresh themselves this often. */
const REFRESH_MS = 30_000;

@Component({
  selector: 'app-entry-exit',
  imports: [
    ReactiveFormsModule, MatTableModule, MatSortModule, MatPaginatorModule, MatButtonModule, MatIconModule, MatMenuModule,
    MatFormFieldModule, MatInputModule, MatSelectModule, PageHeaderComponent, StatusBadgeComponent, EmptyStateComponent, LocalDateTimePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './entry-exit.component.html',
  styleUrl: './entry-exit.component.scss',
})
export class EntryExitComponent implements OnInit {
  private readonly latest = new LatestOnly();
  private readonly service = inject(TrackingService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly session = inject(SessionService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly columns = [
    'candidateName', 'candidateCode', 'contactNumber', 'position', 'scheduled', 'entry', 'start', 'end', 'exit',
    'waiting', 'duration', 'status', 'addedBy', 'actions',
  ];
  protected readonly statuses = Object.entries(VISIT_STATUS).map(([value, s]) => ({ value, label: s.label }));
  protected readonly minutes = formatMinutes;

  private readonly isAdmin = computed(() => this.session.hasAnyRole(['ADMIN']));
  private readonly canHistory = computed(() => this.session.hasAnyRole(['ADMIN', 'TA']));
  private readonly isFront = computed(() => this.session.hasAnyRole(['ADMIN', 'TA', 'RECEPTION']));

  protected readonly rows = signal<TrackingRow[]>([]);
  /** Keeps a row (and its open action menu) alive when the 30-second refresh brings new objects. */
  protected readonly trackRow = (_: number, r: TrackingRow): number => r.visitId;
  protected readonly total = signal(0);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  /** A background refresh failed: the table shows older data, and says so. */
  protected readonly stale = signal(false);
  protected readonly threshold = signal(15);
  protected readonly timezone = signal('');
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<Sort>({ active: 'scheduledStart', direction: 'asc' });
  private readonly activeFilters = signal(0);
  protected readonly hasFilters = computed(() => this.activeFilters() > 0);

  /** Empty means "today" (decided by the server in the display timezone). */
  protected readonly date = new FormControl('', { nonNullable: true });
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly position = new FormControl('', { nonNullable: true });
  protected readonly status = new FormControl('', { nonNullable: true });

  ngOnInit(): void {
    this.search.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.filtersChanged());
    this.position.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.filtersChanged());
    merge(this.date.valueChanges, this.status.valueChanges).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.filtersChanged());
    this.load();
    timer(REFRESH_MS, REFRESH_MS).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load(true));
  }

  protected load(silent = false): void {
    const { active, direction } = this.sort();
    this.service
      .list({ date: this.date.value, q: this.search.value.trim(), position: this.position.value.trim(), status: this.status.value, page: this.page() + 1, size: this.size(), sort: direction ? `${active},${direction}` : undefined }, silent)
      .pipe(this.latest.only(silent)).subscribe({
        next: (p) => {
          this.rows.set(p.content);
          this.total.set(p.totalElements);
          this.threshold.set(p.waitingThresholdMinutes);
          this.timezone.set(p.timezone);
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

  private filtersChanged(): void {
    this.activeFilters.set([this.date.value, this.search.value.trim(), this.position.value.trim(), this.status.value].filter((v) => v !== '').length);
    this.page.set(0);
    this.load();
  }

  protected clearFilters(): void {
    for (const c of [this.date, this.search, this.position, this.status]) c.setValue('', { emitEvent: false });
    this.filtersChanged();
  }

  protected onPage(e: PageEvent): void {
    this.page.set(e.pageIndex);
    this.size.set(e.pageSize);
    this.load();
  }

  protected onSort(s: Sort): void {
    this.sort.set(s);
    this.page.set(0);
    this.load();
  }

  /** The buttons shown for a row depend on its status and on what the signed-in role may do (the server checks again). */
  protected actions(row: TrackingRow): RowAction[] {
    const out: RowAction[] = [];
    const front = this.isFront();
    const mayProgress = this.session.hasAnyRole(['ADMIN', 'TA', 'INTERVIEWER']);
    const scheduled = row.interviews.filter((i) => mayProgress && i.status === 'SCHEDULED' && i.canProgress);
    const running = row.interviews.filter((i) => mayProgress && i.status === 'IN_PROGRESS' && i.canProgress);
    const run = (obs: Observable<TrackingRow>, message: string) => obs.subscribe({ next: () => { this.toast.success(message); this.load(true); }, error: () => this.load(true) });

    if (front && (row.status === 'EXPECTED' || row.status === 'NO_SHOW')) {
      out.push({ label: 'Check in', icon: 'login', run: () => run(this.service.checkIn(row.visitId), `${row.candidateName} checked in`) });
    }
    if (front && row.status === 'EXPECTED') {
      out.push({
        label: 'Mark No Show', icon: 'person_off',
        run: () => this.confirm.confirm({ title: 'Mark as No Show?', message: `${row.candidateName} has not arrived. Their scheduled interviews will also be marked No Show.`, confirmLabel: 'Mark No Show', destructive: true })
          .subscribe((ok) => ok && run(this.service.noShow(row.visitId), `${row.candidateName} marked No Show`)),
      });
    }
    if (['ARRIVED', 'WAITING', 'COMPLETED'].includes(row.status)) {
      for (const i of scheduled) out.push({ label: `Start ${i.round}`, icon: 'play_arrow', run: () => run(this.service.start(row.visitId, i.id), `${i.round} started`) });
    }
    if (row.status === 'IN_PROGRESS') {
      for (const i of running) out.push({ label: `End ${i.round}`, icon: 'stop', run: () => run(this.service.end(row.visitId, i.id), `${i.round} ended`) });
    }
    if (front && ['ARRIVED', 'WAITING', 'COMPLETED'].includes(row.status) && row.entryTime && !row.exitTime) {
      out.push({
        label: 'Check out', icon: 'logout',
        run: () => this.confirm.confirm({ title: 'Check out?', message: `Record that ${row.candidateName} has left the office.`, confirmLabel: 'Check out' })
          .subscribe((ok) => ok && run(this.service.checkOut(row.visitId), `${row.candidateName} checked out`)),
      });
    }
    if (this.isAdmin() && row.entryTime) {
      out.push({ label: 'Correct times', icon: 'edit_calendar', run: () => this.dialog.open(CorrectTimeDialogComponent, { data: row, maxWidth: '95vw' }).afterClosed().subscribe((u) => u && this.load(true)) });
    }
    if (this.canHistory()) {
      out.push({ label: 'View history', icon: 'history', run: () => this.dialog.open(HistoryDialogComponent, { data: row, maxWidth: '95vw' }) });
    }
    return out;
  }
}
