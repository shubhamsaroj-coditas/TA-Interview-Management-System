import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatSortModule, type Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { debounceTime, merge } from 'rxjs';
import { SessionService } from '../../core/services/session.service';
import { TimezoneService } from '../../core/services/timezone.service';
import { EmptyStateComponent } from '../../shared/empty-state/empty-state.component';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { SchedulingService } from '../scheduling/scheduling.service';
import { InterviewFormDialogComponent } from '../scheduling/interview-form-dialog.component';
import { dateInZone } from '../tracking/zoned-time';
import { WalkInFormDialogComponent } from './walkin-form-dialog.component';
import { WalkInsService, type WalkInRow } from './walkins.service';
import { LatestOnly } from '../../core/latest-only';

@Component({
  selector: 'app-walkins',
  imports: [ReactiveFormsModule, MatTableModule, MatSortModule, MatPaginatorModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, PageHeaderComponent, StatusBadgeComponent, EmptyStateComponent, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './walkins.component.html',
  styleUrl: './walkins.component.scss',
})
export class WalkInsComponent implements OnInit {
  private readonly latest = new LatestOnly();
  private readonly service = inject(WalkInsService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly tz = inject(TimezoneService);
  private readonly scheduling = inject(SchedulingService);
  protected readonly canSchedule = inject(SessionService).hasAnyRole(['ADMIN', 'TA']);

  protected readonly canAdd = signal(false);
  protected readonly rows = signal<WalkInRow[]>([]);
  protected readonly total = signal(0);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<Sort>({ active: 'arrivalTime', direction: 'desc' });

  private readonly today = dateInZone(new Date().toISOString(), this.tz.timezone());
  protected readonly from = new FormControl(this.today, { nonNullable: true });
  protected readonly to = new FormControl(this.today, { nonNullable: true });
  protected readonly search = new FormControl('', { nonNullable: true });

  protected get columns(): string[] {
    return ['arrivalTime', 'candidateCode', 'candidateName', 'contactNumber', 'position', 'interviewer', 'status', 'addedBy', ...(this.canSchedule ? ['actions'] : [])];
  }

  ngOnInit(): void {
    this.service.permission().subscribe({ next: (p) => this.canAdd.set(p.canAdd), error: () => this.canAdd.set(false) });
    merge(this.from.valueChanges, this.to.valueChanges, this.search.valueChanges).pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.page.set(0);
      this.load();
    });
    this.load();
  }

  protected load(): void {
    const { active, direction } = this.sort();
    const from = this.from.value || this.today;
    const to = this.to.value || from;
    this.service.list({ from, to: to < from ? from : to, q: this.search.value.trim(), page: this.page() + 1, size: this.size(), sort: direction ? `${active},${direction}` : undefined }).pipe(this.latest.only()).subscribe({
      next: (p) => { this.rows.set(p.content); this.total.set(p.totalElements); this.failed.set(false); this.loaded.set(true); },
      error: () => { this.failed.set(true); this.loaded.set(true); },
    });
  }

  protected onPage(e: PageEvent): void { this.page.set(e.pageIndex); this.size.set(e.pageSize); this.load(); }
  protected onSort(s: Sort): void { this.sort.set(s); this.page.set(0); this.load(); }
  protected showToday(): void { this.from.setValue(this.today); this.to.setValue(this.today); }
  protected isToday(): boolean { return this.from.value === this.today && this.to.value === this.today; }

  protected add(): void {
    this.dialog.open(WalkInFormDialogComponent, { maxWidth: '95vw' }).afterClosed().subscribe((r) => {
      if (!r) return;
      this.showToday();
      this.load();
    });
  }

  /** TA books a specific time for a walk-in who arrived without an interviewer. */
  protected schedule(row: WalkInRow): void {
    // Load the full candidate record so the dialog's summary (email, department) is complete.
    this.scheduling.candidates(row.candidateCode).subscribe((found) => {
      const candidate = found.find((c) => c.id === row.candidateId) ?? { id: row.candidateId, code: row.candidateCode, fullName: row.candidateName, email: '', mobile: row.contactNumber, position: row.position, department: row.department ?? '' };
      this.dialog.open(InterviewFormDialogComponent, { data: { candidate }, maxWidth: '95vw' }).afterClosed().subscribe((saved) => saved && this.load());
    });
  }

}
