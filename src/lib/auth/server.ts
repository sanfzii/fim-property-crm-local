import 'server-only';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { getDatabaseEnv } from '@/lib/env/database';
import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser, withSystemTransaction } from '@/lib/db/transaction';
import type { AuthenticatedUserContext, SystemRole, TeamMemberRole } from '@/types/database.types';
import type { LoginAuthService } from '@/modules/identity/auth/auth.action-core';
import { verifyPassword } from './password';
import { createSession, findSession, revokeSession } from './session-repository';

const DUMMY_PASSWORD_HASH =
  'scrypt$v1$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

function isHttpsRequest(headerStore: Awaited<ReturnType<typeof headers>>): boolean {
  const forwardedProto = headerStore.get('x-forwarded-proto') ?? '';
  const origin = headerStore.get('origin') ?? '';
  const referer = headerStore.get('referer') ?? '';
  return (
    forwardedProto.toLowerCase().includes('https') ||
    origin.toLowerCase().startsWith('https://') ||
    referer.toLowerCase().startsWith('https://')
  );
}

async function readSessionToken(): Promise<string | null> {
  const env = getDatabaseEnv();
  const cookieStore = await cookies();
  return cookieStore.get(env.AUTH_COOKIE_NAME)?.value ?? null;
}

async function setSessionCookie(token: string, expiresAt: string): Promise<void> {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const env = getDatabaseEnv();
  const secure = isHttpsRequest(headerStore);
  cookieStore.set(env.AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    expires: new Date(expiresAt),
  });
}

async function clearSessionCookie(): Promise<void> {
  const env = getDatabaseEnv();
  const cookieStore = await cookies();
  cookieStore.delete(env.AUTH_COOKIE_NAME);
}

async function loadProfile(userId: string) {
  return withDatabaseUser(getDbPool(), userId, async (db) => {
    const result = await db.query<{
      id: string;
      full_name: string;
      system_role: string;
      is_active: boolean;
    }>(
      `SELECT id, full_name, system_role, is_active
       FROM public.profiles
       WHERE id = $1`,
      [userId]
    );
    return result.rows[0] ?? null;
  });
}

export async function createLocalAuthService(): Promise<LoginAuthService> {
  return {
    async signInWithPassword({ email, password }) {
      const env = getDatabaseEnv();
      const result = await withSystemTransaction(getDbPool(), async (db) => {
        const userResult = await db.query<{
          id: string;
          encrypted_password: string;
        }>(
          `SELECT id, encrypted_password
           FROM auth.users
           WHERE lower(email) = lower($1)
             AND is_active = true
             AND (banned_until IS NULL OR banned_until > now())`,
          [email]
        );
        const user = userResult.rows[0];
        const validPassword = await verifyPassword(
          password,
          user?.encrypted_password ?? DUMMY_PASSWORD_HASH
        );
        if (!user || !validPassword) {
          return null;
        }

        const session = await createSession(db, user.id, {
          ttlSeconds: env.AUTH_SESSION_TTL_SECONDS,
        });
        return { userId: user.id, token: session.token, expiresAt: session.expiresAt };
      });

      if (result) {
        await setSessionCookie(result.token, result.expiresAt);
        return { userId: result.userId };
      }

      return null;
    },

    async getProfile(userId) {
      return loadProfile(userId);
    },

    async signOut() {
      const rawToken = await readSessionToken();
      if (rawToken) {
        await withSystemTransaction(getDbPool(), (db) => revokeSession(db, rawToken));
      }
      await clearSessionCookie();
    },
  };
}

async function loadAuthenticatedContext(userId: string): Promise<AuthenticatedUserContext | null> {
  return withDatabaseUser(getDbPool(), userId, async (db) => {
    const result = await db.query<{
      user_id: string;
      email: string;
      full_name: string;
      system_role: SystemRole;
      is_active: boolean;
      team_id: string | null;
      team_code: string | null;
      team_name: string | null;
      membership_role: TeamMemberRole | null;
    }>(
      `SELECT
         p.id AS user_id,
         p.email,
         p.full_name,
         p.system_role,
         p.is_active,
         active_team.team_id,
         active_team.team_code,
         active_team.team_name,
         active_team.membership_role
       FROM public.profiles p
       LEFT JOIN LATERAL (
         SELECT tm.team_id, t.code AS team_code, t.name AS team_name, tm.membership_role
         FROM public.team_memberships tm
         INNER JOIN public.teams t ON t.id = tm.team_id AND t.is_active = true
         WHERE tm.profile_id = p.id AND tm.is_active = true
         LIMIT 1
       ) active_team ON true
       WHERE p.id = $1`,
      [userId]
    );
    const row = result.rows[0];
    if (!row) {
      return null;
    }

    return {
      userId: row.user_id,
      email: row.email,
      fullName: row.full_name,
      systemRole: row.system_role,
      isActive: row.is_active,
      activeTeamId: row.team_id,
      activeTeamCode: row.team_code,
      activeTeamName: row.team_name,
      membershipRole: row.membership_role,
    };
  });
}

const getBaseAuthContext = cache(async (): Promise<AuthenticatedUserContext> => {
  const rawToken = await readSessionToken();
  if (!rawToken) {
    throw new Error('UNAUTHORIZED: Sesi autentikasi tidak valid atau telah berakhir.');
  }

  const session = await withSystemTransaction(getDbPool(), (db) => findSession(db, rawToken));
  if (!session) {
    throw new Error('UNAUTHORIZED: Sesi autentikasi tidak valid atau telah berakhir.');
  }

  const context = await loadAuthenticatedContext(session.userId);
  if (!context) {
    throw new Error('FORBIDDEN: Data profil staf internal tidak ditemukan.');
  }

  if (!context.isActive) {
    throw new Error('FORBIDDEN: Akun staf Anda telah dinonaktifkan oleh Administrator.');
  }

  return context;
});

export async function requireAuthContext(
  allowedRoles?: SystemRole[]
): Promise<AuthenticatedUserContext> {
  const context = await getBaseAuthContext();

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(context.systemRole)) {
    throw new Error(
      `FORBIDDEN: Operasi ini membutuhkan role [${allowedRoles.join(', ')}], sedangkan role Anda adalah [${context.systemRole}].`
    );
  }

  return context;
}
