import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal, computed } from '@angular/core';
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
import { merge, debounceTime } from 'rxjs';
import { SessionService } from '../../core/services/session.service';
import { EmptyStateComponent } from '../../shared/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { CandidateFormDialogComponent } from './candidate-form-dialog.component';
import { CandidateProfileDialogComponent } from './candidate-profile-dialog.component';
import { CandidatesService, type Candidate } from './candidates.service';
import { DuplicatesDialogComponent } from './duplicates-dialog.component';
import { LatestOnly } from '../../core/latest-only';

const SOURCES = ['Referral', 'LinkedIn', 'Job portal', 'Campus', 'Agency', 'Walk-in', 'Other'];

@Component({
  selector: 'app-candidates',
  imports: [ReactiveFormsModule, MatTableModule, MatSortModule, MatPaginatorModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, PageHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './candidates.component.html',
  styleUrl: './candidates.component.scss',
})
export class CandidatesComponent implements OnInit {
  private readonly latest = new LatestOnly();
  private readonly service = inject(CandidatesService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly session = inject(SessionService);

  protected readonly canManage = this.session.hasAnyRole(['ADMIN', 'TA']);
  private readonly isReception = !this.canManage && this.session.hasAnyRole(['RECEPTION']);
  /** Columns follow what the server sends for the role, so no column is ever empty because of hidden data. */
  protected readonly columns = this.canManage
    ? ['code', 'fullName', 'email', 'mobile', 'position', 'department', 'totalExperienceYears', 'source', 'resume']
    : this.isReception
      ? ['code', 'fullName', 'mobile', 'position', 'department']
      : ['code', 'fullName', 'position', 'totalExperienceYears', 'resume'];
  protected readonly showFilters = !this.isReception;
  protected readonly sources = SOURCES;

  protected readonly rows = signal<Candidate[]>([]);
  protected readonly total = signal(0);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<Sort>({ active: 'fullName', direction: 'asc' });
  protected readonly departments = signal<Array<{ id: number; name: string }>>([]);
  protected readonly filtering = signal(false);
  protected readonly subtitle = computed(() =>
    this.canManage ? 'Add, search and manage candidates.' : this.isReception ? 'Search candidates by name, ID or mobile number.' : 'Candidates assigned to you.',
  );

  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly position = new FormControl('', { nonNullable: true });
  protected readonly departmentId = new FormControl<number | ''>('', { nonNullable: true });
  protected readonly source = new FormControl('', { nonNullable: true });
  protected readonly minExp = new FormControl<number | null>(null);
  protected readonly maxExp = new FormControl<number | null>(null);

  ngOnInit(): void {
    merge(this.search.valueChanges, this.position.valueChanges, this.minExp.valueChanges, this.maxExp.valueChanges)
      .pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.reloadFromStart());
    merge(this.departmentId.valueChanges, this.source.valueChanges).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reloadFromStart());
    if (this.canManage || this.isReception) this.service.departments().subscribe((p) => this.departments.set(p.content));
    this.load();
  }

  protected load(): void {
    const { active, direction } = this.sort();
    const num = (v: number | string | null) => (v === null || v === '' ? '' : Number(v));
    this.service
      .list({
        page: this.page() + 1,
        size: this.size(),
        sort: direction ? `${active},${direction}` : undefined,
        q: this.search.value.trim(),
        position: this.position.value.trim(),
        departmentId: this.departmentId.value,
        source: this.source.value,
        minExperience: num(this.minExp.value),
        maxExperience: num(this.maxExp.value),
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

  protected clearFilters(): void {
    this.search.setValue('', { emitEvent: false });
    this.position.setValue('', { emitEvent: false });
    this.departmentId.setValue('', { emitEvent: false });
    this.source.setValue('', { emitEvent: false });
    this.minExp.setValue(null, { emitEvent: false });
    this.maxExp.setValue(null, { emitEvent: false });
    this.reloadFromStart();
  }

  protected hasFilters(): boolean {
    return !!(this.search.value || this.position.value || this.departmentId.value || this.source.value || this.minExp.value !== null || this.maxExp.value !== null);
  }

  private reloadFromStart(): void {
    this.page.set(0);
    this.filtering.set(this.hasFilters());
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

  protected add(): void {
    this.dialog.open(CandidateFormDialogComponent, { maxWidth: '95vw' }).afterClosed().subscribe((saved?: Candidate) => {
      if (!saved) return;
      this.load();
      this.open(saved);
    });
  }

  protected open(c: Candidate): void {
    // Reception has no profile page: the list already shows everything it may see.
    if (this.isReception) return;
    this.dialog.open(CandidateProfileDialogComponent, { data: { id: c.id }, maxWidth: '95vw' }).afterClosed().subscribe((changed) => changed && this.load());
  }

  protected reviewDuplicates(): void {
    this.dialog.open(DuplicatesDialogComponent, { maxWidth: '95vw' }).afterClosed().subscribe((changed) => changed && this.load());
  }
}
