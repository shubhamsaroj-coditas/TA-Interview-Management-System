import type { Type } from '@angular/core';
import type { Routes } from '@angular/router';
import { authGuard, guestGuard, roleGuard } from './core/guards/auth.guards';
import { NAV_ITEMS } from './core/navigation';
import { ShellComponent } from './layout/shell/shell.component';

const placeholder = () =>
  import('./shared/module-placeholder/module-placeholder.component').then((m) => m.ModulePlaceholderComponent);
const messagePage = () => import('./shared/message-page/message-page.component').then((m) => m.MessagePageComponent);

/** Module folder and one-line description, shown by the placeholder until each module is built. */
const MODULE_INFO: Record<string, { module: string; summary: string }> = {
  '/dashboard': { module: '02-dashboard-interview-scheduling', summary: 'Summary cards and today\'s interview schedule.' },
  '/interview-schedule': { module: '04-interview-scheduling', summary: 'Scheduling form, conflict detection, reschedule history and calendar views.' },
  '/candidates': { module: '05-candidate-management', summary: 'Candidate database, duplicate prevention and resumes.' },
  '/entry-exit': { module: '03-dashboard-entry-exit-tracking', summary: 'Entry, interview start/end and exit times with waiting and duration.' },
  '/walk-ins': { module: '06-walk-in-candidates', summary: 'Register candidates who arrive without a scheduled interview.' },
  '/interviewers': { module: '07-interviewer-panel-management', summary: 'Interviewers, panel members and availability.' },
  '/feedback': { module: '08-interview-feedback', summary: 'Ratings and recommendations per interview round.' },
  '/reports': { module: '09-reports-analytics', summary: 'Operational reports with charts and CSV/Excel export.' },
  '/users': { module: '01-authentication-and-users', summary: 'Users, roles and permissions.' },
  '/settings': { module: '11-settings', summary: 'Timezone, waiting threshold, walk-in permission and no-show grace period.' },
};

/** Modules that are built replace the placeholder here. */
const BUILT: Record<string, () => Promise<Type<unknown>>> = {
  '/interview-schedule': () => import('./features/scheduling/schedule.component').then((m) => m.ScheduleComponent),
  '/entry-exit': () => import('./features/tracking/entry-exit.component').then((m) => m.EntryExitComponent),
  '/dashboard': () => import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
  '/candidates': () => import('./features/candidates/candidates.component').then((m) => m.CandidatesComponent),
  '/walk-ins': () => import('./features/walkins/walkins.component').then((m) => m.WalkInsComponent),
  '/interviewers': () => import('./features/interviewers/interviewers.component').then((m) => m.InterviewersComponent),
  '/settings': () => import('./features/settings/settings.component').then((m) => m.SettingsComponent),
  '/reports': () => import('./features/reports/reports.component').then((m) => m.ReportsComponent),
  '/feedback': () => import('./features/feedback/feedback.component').then((m) => m.FeedbackComponent),
  '/users': () => import('./features/users/users-list.component').then((m) => m.UsersListComponent),
};

// One lazy route per menu item, protected by the same role list that drives the sidebar.
const moduleRoutes: Routes = NAV_ITEMS.map((item) => ({
  path: item.path.slice(1),
  canActivate: [roleGuard],
  data: { roles: item.roles, title: item.label, ...MODULE_INFO[item.path] },
  loadComponent: BUILT[item.path] ?? placeholder,
}));

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login.component').then((m) => m.LoginComponent),
  },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      ...moduleRoutes,
      {
        path: 'forbidden',
        loadComponent: messagePage,
        data: { icon: 'lock', title: 'Access denied', message: 'Your role does not allow you to open this page.' },
      },
    ],
  },
  {
    path: '**',
    loadComponent: messagePage,
    data: { icon: 'search_off', title: 'Page not found', message: 'The page you are looking for does not exist.' },
  },
];
