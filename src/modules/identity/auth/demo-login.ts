import type { SystemRole } from '@/types/database.types';

export type DemoLoginRole = SystemRole;

export interface DemoLoginEmails {
  ADMIN: string;
  SUPERVISOR: string;
  SALES: string;
}

export const DEMO_LOGIN_ROLES: readonly DemoLoginRole[] = [
  'ADMIN',
  'SUPERVISOR',
  'SALES',
];

export function isDemoLoginRole(value: unknown): value is DemoLoginRole {
  return (
    typeof value === 'string' &&
    DEMO_LOGIN_ROLES.includes(value as DemoLoginRole)
  );
}

export function resolveDemoLoginEmail(
  role: unknown,
  emails: DemoLoginEmails
): string | null {
  if (!isDemoLoginRole(role)) {
    return null;
  }

  return emails[role] || null;
}

export function demoRoleMatchesProfile(
  selectedRole: DemoLoginRole,
  profileRole: string
): boolean {
  return selectedRole === profileRole;
}
