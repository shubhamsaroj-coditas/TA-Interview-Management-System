export const ROLES = ['ADMIN', 'TA', 'RECEPTION', 'INTERVIEWER'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Admin',
  TA: 'TA Team',
  RECEPTION: 'Reception',
  INTERVIEWER: 'Interviewer',
};

export interface SessionUser {
  id: number;
  email: string;
  fullName: string;
  roles: Role[];
}
