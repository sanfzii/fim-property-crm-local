import type { AuthenticatedUserContext } from '@/types/database.types';
import type { LocalSession } from './auth-types';

export interface AuthenticatedContextDependencies {
  rawToken: string | null | undefined;
  findSession: (rawToken: string) => Promise<LocalSession | null>;
  loadContext: (userId: string) => Promise<AuthenticatedUserContext | null>;
}

export async function resolveAuthenticatedContext(
  dependencies: AuthenticatedContextDependencies
): Promise<AuthenticatedUserContext | null> {
  if (!dependencies.rawToken) {
    return null;
  }

  const session = await dependencies.findSession(dependencies.rawToken);
  if (!session) {
    return null;
  }

  return dependencies.loadContext(session.userId);
}
