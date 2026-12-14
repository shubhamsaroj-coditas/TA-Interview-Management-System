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
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { ROLES, ROLE_LABELS, type Role } from '../../core/models/role';
import { ConfirmService } from '../../core/services/confirm.service';
import { SessionService } from '../../core/services/session.service';
import { ToastService } from '../../core/services/toast.service';
import { EmptyStateComponent } from '../../shared/empty-state/empty-state.component';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { ResetPasswordDialogComponent } from './reset-password-dialog.component';
import { UserFormDialogComponent } from './user-form-dialog.component';
import { UsersService, type UserDto } from './users.service';
import { LatestOnly } from '../../core/latest-only';

@Component({
  selector: 'app-users-list',
  imports: [
    ReactiveFormsModule, MatTableModule, MatSortModule, MatPaginatorModule, MatButtonModule, MatIconModule,
    MatFormFieldModule, MatInputModule, MatSelectModule, MatTooltipModule,
    PageHeaderComponent, StatusBadgeComponent, EmptyStateComponent, LocalDateTimePipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './users-list.component.html',
  styleUrl: './users-list.component.scss',
})
export class UsersListComponent implements OnInit {
  private readonly latest = new LatestOnly();
  private readonly service = inject(UsersService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly currentUserId = inject(SessionService).user()?.id;

  protected readonly columns = ['fullName', 'email', 'roles', 'status', 'lastLoginAt', 'actions'];
  protected readonly roles = ROLES;
  protected readonly labels = ROLE_LABELS;

  protected readonly users = signal<UserDto[]>([]);
  protected readonly total = signal(0);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  protected readonly page = signal(0); // zero-based for the paginator; the API is 1-based
  protected readonly size = signal(10);
  protected readonly sort = signal<Sort>({ active: 'fullName', direction: 'asc' });

  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly roleFilter = new FormControl<Role | ''>('', { nonNullable: true });
  protected readonly statusFilter = new FormControl<'' | 'true' | 'false'>('', { nonNullable: true });

  ngOnInit(): void {
    this.search.valueChanges.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reloadFromStart());
    this.roleFilter.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reloadFromStart());
    this.statusFilter.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reloadFromStart());
    this.load();
  }

  protected label(role: Role): string {
    return ROLE_LABELS[role];
  }

  protected load(): void {
    const { active, direction } = this.sort();
    this.service
      .list({
        page: this.page() + 1,
        size: this.size(),
        sort: direction ? `${active},${direction}` : undefined,
        q: this.search.value.trim(),
        role: this.roleFilter.value,
        active: this.statusFilter.value === '' ? '' : this.statusFilter.value === 'true',
      })
      .pipe(this.latest.only()).subscribe({
        next: (p) => {
          this.users.set(p.content);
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

  protected add(): void {
    this.dialog.open(UserFormDialogComponent, { maxWidth: '95vw' }).afterClosed().subscribe((saved) => saved && this.load());
  }

  protected edit(user: UserDto): void {
    this.dialog.open(UserFormDialogComponent, { data: user, maxWidth: '95vw' }).afterClosed().subscribe((saved) => saved && this.load());
  }

  protected resetPassword(user: UserDto): void {
    this.dialog.open(ResetPasswordDialogComponent, { data: user, maxWidth: '95vw' });
  }

  /** Lifts a sign-in lock now instead of waiting for it to expire. */
  protected unlock(user: UserDto): void {
    this.service.unlock(user.id).subscribe(() => {
      this.toast.success(`${user.fullName} can sign in again`);
      this.load();
    });
  }

  protected toggleActive(user: UserDto): void {
    const deactivating = user.active;
    this.confirm
      .confirm({
        title: deactivating ? 'Deactivate user?' : 'Activate user?',
        message: deactivating
          ? `${user.fullName} will be signed out immediately and will not be able to sign in until reactivated.`
          : `${user.fullName} will be able to sign in again.`,
        confirmLabel: deactivating ? 'Deactivate' : 'Activate',
        destructive: deactivating,
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.service.setActive(user.id, !user.active).subscribe(() => {
          this.toast.success(deactivating ? 'User deactivated' : 'User activated');
          this.load();
        });
      });
  }
}
