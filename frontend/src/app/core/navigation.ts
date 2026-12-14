import type { Role } from './models/role';

export interface NavItem {
  label: string;
  icon: string;
  path: string;
  /** Roles that see this item and may open the route. */
  roles: readonly Role[];
}

const ALL: readonly Role[] = ['ADMIN', 'TA', 'RECEPTION', 'INTERVIEWER'];

/** Sidebar menu, in the order required by the specification. */
export const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Dashboard', icon: 'dashboard', path: '/dashboard', roles: ALL },
  { label: 'Interview Schedule', icon: 'event', path: '/interview-schedule', roles: ['ADMIN', 'TA', 'INTERVIEWER'] },
  { label: 'Candidate Management', icon: 'groups', path: '/candidates', roles: ALL },
  { label: 'Candidate Entry & Exit', icon: 'swap_horiz', path: '/entry-exit', roles: ALL },
  { label: 'Walk-In Candidates', icon: 'directions_walk', path: '/walk-ins', roles: ['ADMIN', 'TA', 'RECEPTION'] },
  { label: 'Interviewer & Panel Management', icon: 'supervisor_account', path: '/interviewers', roles: ['ADMIN', 'TA'] },
  { label: 'Interview Feedback', icon: 'rate_review', path: '/feedback', roles: ['ADMIN', 'TA', 'INTERVIEWER'] },
  { label: 'Reports', icon: 'bar_chart', path: '/reports', roles: ['ADMIN', 'TA'] },
  { label: 'User Management', icon: 'manage_accounts', path: '/users', roles: ['ADMIN'] },
  { label: 'Settings', icon: 'settings', path: '/settings', roles: ['ADMIN'] },
];

export const menuFor = (roles: readonly Role[]): NavItem[] =>
  NAV_ITEMS.filter((item) => item.roles.some((r) => roles.includes(r)));
