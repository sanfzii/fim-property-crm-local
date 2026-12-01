// Lokasi: src/modules/shared/notifications/notification.sink.ts
// Level Topologis: L0 (Core Infrastructure — Non-Blocking Notification Sink)

import 'server-only';
import { getDbAdminPool } from '@/lib/db/pool';
import { withSystemTransaction } from '@/lib/db/transaction';
import { serverLogger } from '@/lib/logger/server-logger';
import type { NotificationType } from '@/types/database.types';

export interface DirectNotificationPayload {
  recipientUserId: string;
  notificationType: NotificationType;
  title: string;
  description: string;
  referenceType:
    | 'LEAD'
    | 'UNIT'
    | 'BOOKING'
    | 'PAYMENT'
    | 'KPR'
    | 'PROMO'
    | 'DEAL'
    | 'FOLLOW_UP'
    | 'SITE_VISIT';
  referenceId: string;
  deduplicationKey: string;
}

export const NotificationSink = {
  /**
   * Menerbitkan notifikasi langsung ke tabel notifications secara idempoten (CST-12).
   * Bersifat non-blocking: jika terjadi error, dicatat ke serverLogger tanpa melempar exception.
   */
  async publishDirectSafe(
    items: DirectNotificationPayload | DirectNotificationPayload[]
  ): Promise<void> {
    const list = Array.isArray(items) ? items : [items];
    if (list.length === 0) {
      return;
    }

    try {
      const values = list.flatMap((item) => [
        item.recipientUserId,
        item.notificationType,
        item.title,
        item.description,
        item.referenceType,
        item.referenceId,
        item.deduplicationKey,
      ]);
      const placeholders = list
        .map((_, index) => {
          const offset = index * 7;
          return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7})`;
        })
        .join(', ');

      await withSystemTransaction(getDbAdminPool(), (db) =>
        db.query(
          `INSERT INTO public.notifications
             (recipient_user_id, notification_type, title, description,
              reference_type, reference_id, deduplication_key)
           VALUES ${placeholders}
           ON CONFLICT (recipient_user_id, deduplication_key) DO NOTHING`,
          values
        )
      );
    } catch (err) {
      serverLogger.warn('Unexpected error in NotificationSink.publishDirectSafe', {
        module: 'NotificationSink',
        action: 'publishDirectSafe',
        metadata: { error: err instanceof Error ? err.message : String(err) },
      });
    }
  },
};
