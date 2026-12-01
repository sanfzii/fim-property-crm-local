// Lokasi: src/app/(protected)/notifications/page.tsx
// Server Component Halaman Pusat Notifikasi

import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import {
  NotificationListClient,
  type NotificationRowItem,
} from '@/components/notifications/NotificationListClient';

export const dynamic = 'force-dynamic';

export default async function NotificationsPage() {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const notifications = await withDatabaseUser(getDbPool(), user.userId, async (db) => {
    const result = await db.query<NotificationRowItem>(
      `SELECT id, notification_type, title, description, reference_type,
              reference_id, is_read, read_at, created_at
       FROM public.notifications
       WHERE recipient_user_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [user.userId]
    );
    return result.rows;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">
          Notifikasi
        </h1>
        <p className="mt-0.5 text-xs text-[#64748B]">
          {user.fullName} ({user.systemRole})
        </p>
      </div>

      <NotificationListClient initialNotifications={notifications} />
    </div>
  );
}
