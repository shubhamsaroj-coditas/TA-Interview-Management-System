import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, type Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { debounceTime, merge } from 'rxjs';
import { SessionService } from '../../core/services/session.service';
import { EmptyStateComponent } from '../../shared/empty-state/empty-state.component';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { FeedbackDetailDialogComponent } from './feedback-detail-dialog.component';
import { FeedbackFormDialogComponent } from './feedback-form-dialog.component';
import { FeedbackService, RECOMMENDATIONS, type Feedback, type PendingFeedback } from './feedback.service';
import { LatestOnly } from '../../core/latest-only';

/**
 * Interviewers see the interviews waiting for their feedback and the feedback they wrote. Admin and TA see all feedback.
 * What each role receives is decided by the server; this page only presents it.
 */
@Component({
  selector: 'app-feedback',
  imports: [ReactiveFormsModule, MatTableModule, MatSortModule, MatPaginatorModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, PageHeaderComponent, StatusBadgeComponent, EmptyStateComponent, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './feedback.component.html',
  styleUrl: './feedback.component.scss',
})
export class FeedbackComponent implements OnInit {
  private readonly latest = new LatestOnly();
  private readonly service = inject(FeedbackService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly session = inject(SessionService);

  /** Staff read everything; an interviewer's list is their own feedback only. */
  protected readonly isStaff = this.session.hasAnyRole(['ADMIN', 'TA']);
  /** Giving feedback is an Interviewer permission, even for someone who also has a staff role. */
  protected readonly isInterviewer = this.session.hasAnyRole(['INTERVIEWER']);
  protected readonly recommendations = RECOMMENDATIONS;
  protected get columns(): string[] {
    return ['candidateName', 'round', ...(this.isStaff ? ['interviewerName'] : []), 'overallRating', 'recommendation', 'submittedAt', 'actions'];
  }

  protected readonly pending = signal<PendingFeedback[]>([]);
  protected readonly rows = signal<Feedback[]>([]);
  protected readonly total = signal(0);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<Sort>({ active: 'submittedAt', direction: 'desc' });

  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly recommendation = new FormControl('', { nonNullable: true });
  protected readonly from = new FormControl('', { nonNullable: true });
  protected readonly to = new FormControl('', { nonNullable: true });

  ngOnInit(): void {
    merge(this.search.valueChanges, this.from.valueChanges, this.to.valueChanges).pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reloadFromStart());
    this.recommendation.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reloadFromStart());
    if (this.isInterviewer) this.loadPending();
    this.load();
  }

  private loadPending(): void {
    this.service.pending().subscribe({ next: (p) => this.pending.set(p), error: () => this.pending.set([]) });
  }

  protected load(): void {
    const { active, direction } = this.sort();
    this.service
      .list({
        q: this.search.value.trim(),
        recommendation: this.recommendation.value,
        from: this.from.value,
        to: this.to.value,
        page: this.page() + 1,
        size: this.size(),
        sort: direction ? `${active},${direction}` : undefined,
      })
      .pipe(this.latest.only()).subscribe({
        next: (p) => {
          this.rows.set(p.content);
          this.total.set(p.totalElements);
          this.failed.set(false);
          this.loaded.set(true);
        },
        error: () => {
          this.failed.set(true);
          this.loaded.set(true);
        },
      });
  }

  private reloadFromStart(): void {
    this.page.set(0);
    this.load();
  }
  protected onPage(e: PageEvent): void {
    this.page.set(e.pageIndex);
    this.size.set(e.pageSize);
    this.load();
  }
  protected onSort(s: Sort): void {
    this.sort.set(s);
    this.reloadFromStart();
  }

  protected give(p: PendingFeedback): void {
    this.dialog.open(FeedbackFormDialogComponent, { data: p, maxWidth: '95vw' }).afterClosed().subscribe((saved) => {
      if (!saved) return;
      this.loadPending();
      this.load();
    });
  }

  protected view(f: Feedback): void {
    this.dialog.open(FeedbackDetailDialogComponent, { data: f, maxWidth: '95vw' });
  }
}
