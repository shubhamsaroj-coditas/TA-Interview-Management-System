export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'purple';

export interface StatusStyle {
  label: string;
  tone: StatusTone;
}

/** Interview statuses (an interview is Scheduled, In Progress, Completed, Cancelled or No Show). */
export const INTERVIEW_STATUS: Record<string, StatusStyle> = {
  SCHEDULED: { label: 'Scheduled', tone: 'info' },
  IN_PROGRESS: { label: 'In Progress', tone: 'purple' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
  NO_SHOW: { label: 'No Show', tone: 'warning' },
};

/** Candidate visit statuses (tracked separately from the interview status). */
export const VISIT_STATUS: Record<string, StatusStyle> = {
  EXPECTED: { label: 'Expected', tone: 'neutral' },
  ARRIVED: { label: 'Arrived', tone: 'info' },
  WAITING: { label: 'Waiting', tone: 'warning' },
  IN_PROGRESS: { label: 'In Progress', tone: 'purple' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  CHECKED_OUT: { label: 'Checked Out', tone: 'neutral' },
  NO_SHOW: { label: 'No Show', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
};

export const ACCOUNT_STATUS: Record<string, StatusStyle> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  INACTIVE: { label: 'Inactive', tone: 'neutral' },
};

export const RECOMMENDATION: Record<string, StatusStyle> = {
  SELECTED: { label: 'Selected', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  ON_HOLD: { label: 'On Hold', tone: 'warning' },
  NEXT_ROUND: { label: 'Next Round', tone: 'info' },
};

export const STATUS_SETS = {
  interview: INTERVIEW_STATUS,
  visit: VISIT_STATUS,
  account: ACCOUNT_STATUS,
  recommendation: RECOMMENDATION,
} as const;

export type StatusKind = keyof typeof STATUS_SETS;
