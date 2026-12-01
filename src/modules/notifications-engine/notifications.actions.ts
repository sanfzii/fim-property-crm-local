// Lokasi: src/modules/notifications-engine/notifications.actions.ts
// Layer 3: Server Actions untuk Pusat Notifikasi & Tombol Manual Sync (PD-05)

'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import {
  executeSafeServerAction,
  translateDatabaseOrRpcError,
} from '@/lib/errors/app-error';
import { requireActionAuth } from '@/modules/identity/auth/auth.guards';
import { ReminderSweepOrchestrator } from './reminder-sweep.orchestrator';

const notificationIdSchema = z.string().uuid('ID Notifikasi tidak valid.');

export async function markNotificationAsReadAction(notificationId: string) {
  return executeSafeServerAction(
    { module: 'notifications', action: 'markNotificationAsReadAction' },
    async () => {
      const actor = await requireActionAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
      const validId = notificationIdSchema.parse(notificationId);
      await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        try {
          await db.query(
            `UPDATE public.notifications
             SET is_read = true, read_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND recipient_user_id = $2`,
            [validId, actor.userId]
          );
        } catch (error) {
          throw translateDatabaseOrRpcError(error);
        }
      });

      revalidatePath('/notifications');
      return { message: 'Notifikasi ditandai sudah dibaca.' };
    }
  );
}

export async function markAllNotificationsAsReadAction() {
  return executeSafeServerAction(
    { module: 'notifications', action: 'markAllNotificationsAsReadAction' },
    async () => {
      const actor = await requireActionAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
      await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        try {
          await db.query(
            `UPDATE public.notifications
             SET is_read = true, read_at = CURRENT_TIMESTAMP
             WHERE recipient_user_id = $1 AND is_read = false`,
            [actor.userId]
          );
        } catch (error) {
          throw translateDatabaseOrRpcError(error);
        }
      });

      revalidatePath('/notifications');
      return { message: 'Seluruh notifikasi ditandai sudah dibaca.' };
    }
  );
}

/**
 * Tombol Manual Sync (PD-05 — Selaras PRD.md v1.1 & AGENTS.md Bag. 2.3):
 * Khusus ADMIN (['ADMIN']) untuk memicu evaluasi waktu global lintas perusahaan
 * (Booking Expiry TX-03, Overdue, SLA Escalation, & Outbox) secara instan.
 */
export async function runManualSystemSweepAction() {
  return executeSafeServerAction(
    { module: 'notifications', action: 'runManualSystemSweepAction' },
    async () => {
      await requireActionAuth(['ADMIN']);
      const summary = await ReminderSweepOrchestrator.runFullSystemSweep();
      revalidatePath('/dashboard');
      revalidatePath('/bookings');
      revalidatePath('/payments');
      revalidatePath('/notifications');
      return {
        message: `Sinkronisasi sistem selesai: ${summary.expiredBookingsCount} Booking kedaluwarsa dilepas, ${summary.overdueSchedulesMarked} tagihan ditandai Overdue.`,
        data: summary,
      };
    }
  );
}
