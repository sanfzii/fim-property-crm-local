// Lokasi: src/app/(protected)/layout.tsx
// Server Component Layout untuk seluruh rute terlindungi FIM-Property CRM

import React from 'react';
import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { ToastProvider } from '@/components/ui/ToastProvider';
import { AppShell } from '@/components/layout/AppShell';

// Seluruh data di dalam shell bersifat per-user dan tidak boleh masuk cache
// publik/CDN. Header private/no-store juga dipasang di proxy.ts.
export const dynamic = 'force-dynamic';

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const { unreadNotificationsCount, pendingVerificationCount } =
    await withDatabaseUser(getDbPool(), user.userId, async (db) => {
      try {
        const [unread, pending] = await Promise.all([
          db.query<{ count: string }>(
            `SELECT count(*)::text AS count
             FROM public.notifications
             WHERE recipient_user_id = $1 AND is_read = false`,
            [user.userId]
          ),
          user.systemRole === 'ADMIN'
            ? db.query<{ count: string }>(
                `SELECT count(*)::text AS count
                 FROM public.payment_records
                 WHERE verification_status = 'PENDING_VERIFICATION'`
              )
            : Promise.resolve({ rows: [{ count: '0' }], rowCount: 1 }),
        ]);

        return {
          unreadNotificationsCount: Number(unread.rows[0]?.count ?? 0),
          pendingVerificationCount: Number(pending.rows[0]?.count ?? 0),
        };
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });

  return (
    <ToastProvider>
      <AppShell
        user={user}
        unreadNotificationsCount={unreadNotificationsCount}
        pendingVerificationCount={pendingVerificationCount}
      >
        {children}
      </AppShell>
    </ToastProvider>
  );
}
