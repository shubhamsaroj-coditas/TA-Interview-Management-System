import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { SessionService } from '../../core/services/session.service';
import { TimezoneService } from '../../core/services/timezone.service';
import { EmptyStateComponent } from '../../shared/empty-state/empty-state.component';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { INTERVIEW_STATUS } from '../../shared/status/status';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { addDays, dateInZone } from '../tracking/zoned-time';
import { InterviewFormDialogComponent } from './interview-form-dialog.component';
import { ManageInterviewDialogComponent } from './manage-interview-dialog.component';
import { SchedulingService, type CalendarItem, type ListRow } from './scheduling.service';
import { LatestOnly } from '../../core/latest-only';

type View = 'day' | 'week' | 'month' | 'list';

interface Cell {
  date: string;
  inMonth: boolean;
  isToday: boolean;
  items: CalendarItem[];
}

/** Calendar (day, week, month) and list of interviews. Admin and TA can schedule; everyone can open an interview. */
@Component({
  selector: 'app-schedule',
  imports: [
    ReactiveFormsModule, MatButtonModule, MatButtonToggleModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule,
    MatTableModule, MatPaginatorModule, PageHeaderComponent, EmptyStateComponent, StatusBadgeComponent, LocalDateTimePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './schedule.component.html',
  styleUrl: './schedule.component.scss',
})
export class ScheduleComponent implements OnInit {
  private readonly latest = new LatestOnly();
  private readonly service = inject(SchedulingService);
  private readonly dialog = inject(MatDialog);
  private readonly tz = inject(TimezoneService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly session = inject(SessionService);
  protected readonly canSchedule = computed(() => this.session.hasAnyRole(['ADMIN', 'TA']));
  protected readonly weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  protected readonly statuses = Object.entries(INTERVIEW_STATUS).map(([value, s]) => ({ value, label: s.label }));
  protected readonly columns = ['candidateName', 'candidateCode', 'position', 'when', 'round', 'interviewer', 'mode', 'status'];

  protected readonly view = signal<View>('week');
  /** The date the calendar is centred on (yyyy-MM-dd in the display timezone). */
  protected readonly anchor = signal(dateInZone(new Date().toISOString(), this.tz.timezone()));
  protected readonly items = signal<CalendarItem[]>([]);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);

  protected readonly rows = signal<ListRow[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly status = new FormControl('', { nonNullable: true });

  private readonly today = dateInZone(new Date().toISOString(), this.tz.timezone());

  /** First and last date shown for the current view. */
  protected readonly range = computed(() => {
    const a = this.anchor();
    const v = this.view();
    if (v === 'day' || v === 'list') return { from: a, to: a };
    if (v === 'week') {
      const from = this.mondayOf(a);
      return { from, to: addDays(from, 6) };
    }
    const first = `${a.slice(0, 7)}-01`;
    const from = this.mondayOf(first);
    return { from, to: addDays(from, 41) };
  });

  protected readonly title = computed(() => {
    const a = this.anchor();
    const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(new Date(`${d}T00:00:00Z`));
    switch (this.view()) {
      case 'day': return fmt(a, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      case 'week': { const { from, to } = this.range(); return `${fmt(from, { day: 'numeric', month: 'short' })} – ${fmt(to, { day: 'numeric', month: 'short', year: 'numeric' })}`; }
      case 'month': return fmt(a, { month: 'long', year: 'numeric' });
      default: return 'All interviews';
    }
  });

  /** Cells for the week and month grids, with each day's interviews. */
  protected readonly cells = computed<Cell[]>(() => {
    const v = this.view();
    if (v === 'day' || v === 'list') return [];
    const { from, to } = this.range();
    const month = this.anchor().slice(0, 7);
    const out: Cell[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      out.push({ date: d, inMonth: d.startsWith(month), isToday: d === this.today, items: this.items().filter((i) => dateInZone(i.start, this.tz.timezone()) === d) });
    }
    return out;
  });

  protected readonly dayItems = computed(() => this.items().filter((i) => dateInZone(i.start, this.tz.timezone()) === this.anchor()));

  ngOnInit(): void {
    this.search.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.filtersChanged());
    this.status.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.filtersChanged());
    this.load();
  }

  private mondayOf(date: string): string {
    const day = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
    return addDays(date, -((day + 6) % 7));
  }

  protected load(): void {
    if (this.view() === 'list') return this.loadList();
    const { from, to } = this.range();
    this.loaded.set(false); // no "nothing scheduled" message while the next range is loading
    this.service.calendar(from, to).pipe(this.latest.only()).subscribe({
      next: (items) => { this.items.set(items); this.failed.set(false); this.loaded.set(true); },
      error: () => { this.failed.set(true); this.loaded.set(true); },
    });
  }

  private loadList(): void {
    this.loaded.set(false);
    this.service.list({ q: this.search.value.trim(), status: this.status.value, page: this.page() + 1, size: this.size(), sort: 'start,desc' }).pipe(this.latest.only()).subscribe({
      next: (p) => { this.rows.set(p.content); this.total.set(p.totalElements); this.failed.set(false); this.loaded.set(true); },
      error: () => { this.failed.set(true); this.loaded.set(true); },
    });
  }

  private filtersChanged(): void {
    this.page.set(0);
    if (this.view() === 'list') this.loadList();
  }

  protected setView(v: View): void {
    this.view.set(v);
    this.loaded.set(false);
    this.load();
  }

  protected step(direction: -1 | 1): void {
    const a = this.anchor();
    const v = this.view();
    if (v === 'day') this.anchor.set(addDays(a, direction));
    else if (v === 'week') this.anchor.set(addDays(a, 7 * direction));
    else {
      const [y, m] = a.split('-').map(Number);
      this.anchor.set(new Date(Date.UTC(y, m - 1 + direction, 1)).toISOString().slice(0, 10));
    }
    this.load();
  }

  protected goToday(): void {
    this.anchor.set(this.today);
    this.load();
  }

  protected openDay(date: string): void {
    this.anchor.set(date);
    this.setView('day');
  }

  protected onPage(e: PageEvent): void {
    this.page.set(e.pageIndex);
    this.size.set(e.pageSize);
    this.loadList();
  }

  protected schedule(): void {
    this.dialog.open(InterviewFormDialogComponent, { data: {}, maxWidth: '95vw' }).afterClosed().subscribe((saved) => {
      if (saved) {
        // Jump to the day of the new interview so the user sees it.
        this.anchor.set(dateInZone(saved.start, this.tz.timezone()));
        this.load();
      }
    });
  }

  protected open(id: number): void {
    this.dialog.open(ManageInterviewDialogComponent, { data: { id }, maxWidth: '95vw' }).afterClosed().subscribe((changed) => changed && this.load());
  }

  protected tone(status: string): string {
    return status.toLowerCase().replace('_', '-');
  }
}
