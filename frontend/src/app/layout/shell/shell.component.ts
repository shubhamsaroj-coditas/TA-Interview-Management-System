import { BreakpointObserver } from '@angular/cdk/layout';
import { ChangeDetectionStrategy, Component, computed, inject, viewChild, OnInit } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSidenav, MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { map } from 'rxjs';
import { NotificationBellComponent } from '../../features/notifications/notification-bell.component';
import { menuFor } from '../../core/navigation';
import { ROLE_LABELS } from '../../core/models/role';
import { MatDialog } from '@angular/material/dialog';
import { ChangePasswordDialogComponent } from '../../features/auth/change-password-dialog.component';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { LoadingService } from '../../core/services/loading.service';
import { SessionService } from '../../core/services/session.service';

@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatSidenavModule,
    MatToolbarModule,
    MatIconModule,
    MatButtonModule,
    MatMenuModule,
    MatProgressBarModule,
    NotificationBellComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent implements OnInit {
  private readonly session = inject(SessionService);
  private readonly auth = inject(AuthService);
  protected readonly appSettings = inject(AppSettingsService);
  private readonly dialog = inject(MatDialog);
  protected readonly loading = inject(LoadingService);
  private readonly sidenav = viewChild.required(MatSidenav);

  /** Below 960px the sidebar becomes a slide-over drawer (tablet and mobile). */
  protected readonly isCompact = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 959.98px)')
      .pipe(map((r) => r.matches)),
    { initialValue: false },
  );

  protected readonly user = this.session.user;
  protected readonly menu = computed(() => menuFor(this.user()?.roles ?? []));
  protected readonly roleText = computed(() => (this.user()?.roles ?? []).map((r) => ROLE_LABELS[r]).join(', '));
  protected readonly initials = computed(() =>
    (this.user()?.fullName ?? '?')
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join(''),
  );

  /** Timezone and thresholds come from the server, so every screen shows what Settings says. */
  ngOnInit(): void {
    this.appSettings.load();
  }

  protected closeIfCompact(): void {
    if (this.isCompact()) void this.sidenav().close();
  }

  protected changePassword(): void {
    this.dialog.open(ChangePasswordDialogComponent, { maxWidth: '95vw' });
  }

  protected signOut(): void {
    this.auth.logout();
  }
}
