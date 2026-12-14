import { HttpErrorResponse } from '@angular/common/http';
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
import { MatTooltipModule } from '@angular/material/tooltip';
import { debounceTime, merge } from 'rxjs';
import type { ApiError } from '../../core/models/api';
import { ConfirmService } from '../../core/services/confirm.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyStateComponent } from '../../shared/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { InterviewerDetailDialogComponent } from './interviewer-detail-dialog.component';
import { InterviewerFormDialogComponent } from './interviewer-form-dialog.component';
import { InterviewersService, type Interviewer } from './interviewers.service';
import { LatestOnly } from '../../core/latest-only';

@Component({
  selector: 'app-interviewers',
  imports: [ReactiveFormsModule, MatTableModule, MatSortModule, MatPaginatorModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatTooltipModule, PageHeaderComponent, StatusBadgeComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './interviewers.component.html',
  styleUrl: './interviewers.component.scss',
})
export class InterviewersComponent implements OnInit {
  private readonly latest = new LatestOnly();
  private readonly service = inject(InterviewersService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly columns = ['employeeId', 'name', 'department', 'designation', 'skills', 'upcoming', 'status', 'actions'];
  protected readonly rows = signal<Interviewer[]>([]);
  protected readonly total = signal(0);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<Sort>({ active: 'name', direction: 'asc' });
  protected readonly departments = signal<Array<{ id: number; name: string }>>([]);
  protected readonly skills = signal<string[]>([]);

  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly status = new FormControl('', { nonNullable: true });
  protected readonly departmentId = new FormControl<number | ''>('', { nonNullable: true });
  protected readonly skill = new FormControl('', { nonNullable: true });

  ngOnInit(): void {
    this.search.valueChanges.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reloadFromStart());
    merge(this.status.valueChanges, this.departmentId.valueChanges, this.skill.valueChanges).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reloadFromStart());
    this.service.departments().subscribe((p) => this.departments.set(p.content));
    this.loadSkills();
    this.load();
  }

  private loadSkills(): void {
    this.service.skills().subscribe((s) => this.skills.set(s));
  }

  protected load(): void {
    const { active, direction } = this.sort();
    this.service
      .list({
        q: this.search.value.trim(),
        status: this.status.value,
        departmentId: this.departmentId.value,
        skill: this.skill.value,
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

  private refresh(): void {
    this.load();
    this.loadSkills();
  }

  protected add(): void {
    this.dialog.open(InterviewerFormDialogComponent, { maxWidth: '95vw' }).afterClosed().subscribe((s) => s && this.refresh());
  }
  protected edit(iv: Interviewer): void {
    this.dialog.open(InterviewerFormDialogComponent, { data: iv, maxWidth: '95vw' }).afterClosed().subscribe((s) => s && this.refresh());
  }
  protected view(iv: Interviewer): void {
    this.dialog.open(InterviewerDetailDialogComponent, { data: iv, maxWidth: '95vw' });
  }

  protected toggleStatus(iv: Interviewer): void {
    if (iv.status === 'INACTIVE') {
      this.service.setStatus(iv.id, true).subscribe({
        next: () => {
          this.toast.success(`${iv.name} activated`);
          this.load();
        },
        error: () => this.toast.error('Could not activate the interviewer.'),
      });
      return;
    }
    this.service.setStatus(iv.id, false).subscribe({
      next: () => {
        this.toast.success(`${iv.name} deactivated`);
        this.load();
      },
      error: (e: unknown) => {
        const err = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
        if (e instanceof HttpErrorResponse && e.status === 409) {
          // Has upcoming interviews: show which, and ask before going ahead.
          const list = (err?.details ?? []).map((d) => d.message).join('; ');
          this.confirm
            .confirm({
              title: 'Deactivate with upcoming interviews?',
              message: `${err?.message ?? ''}${list ? ` Next: ${list}.` : ''}`,
              confirmLabel: 'Deactivate anyway',
              destructive: true,
            })
            .subscribe((ok) => {
              if (!ok) return;
              this.service.setStatus(iv.id, false, true).subscribe({
                next: () => {
                  this.toast.success(`${iv.name} deactivated`);
                  this.load();
                },
                error: () => this.toast.error('Could not deactivate the interviewer.'),
              });
            });
        } else this.toast.error(err?.message ?? 'Could not deactivate the interviewer.');
      },
    });
  }
}
