// Lokasi: src/modules/notifications-engine/reminder-sweep.orchestrator.ts
// Penyapuan reminder, SLA, overdue, dan transactional outbox berbasis PostgreSQL.

import 'server-only';

import { getDbAdminPool } from '@/lib/db/pool';
import { withSystemTransaction, type DatabaseExecutor } from '@/lib/db/transaction';
import { translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { serverLogger } from '@/lib/logger/server-logger';
import {
  NotificationSink,
  type DirectNotificationPayload,
} from '@/modules/shared/notifications/notification.sink';

let lastOnAccessSweepTimestamp = 0;
let isOnAccessSweepRunning = false;
const ON_ACCESS_THROTTLE_MS = 5 * 60 * 1000;

export interface SystemSweepSummary {
  expiredBookingsCount: number;
  overdueSchedulesMarked: number;
  paymentTasksGenerated: number;
  slaEscalationsSent: number;
  outboxProcessedCount: number;
  executedAt: string;
}

interface OutboxRow {
  id: string;
  event_type: string;
  deduplication_key: string;
  payload: Record<string, unknown> | null;
  retry_count: number;
}

async function processPendingOutboxBatch(
  db: DatabaseExecutor,
  adminIds: string[]
): Promise<number> {
  const nowIso = new Date().toISOString();
  const outboxResult = await db.query<OutboxRow>(
    `SELECT id, event_type, deduplication_key, payload, retry_count
     FROM public.notification_outbox
     WHERE status IN ('PENDING', 'FAILED_RETRYABLE')
       AND next_retry_at <= $1
     ORDER BY created_at ASC
     LIMIT 50`,
    [nowIso]
  );

  let processedCount = 0;
  for (const item of outboxResult.rows) {
    try {
      const payload = item.payload ?? {};
      const recipients = new Set<string>();
      const targetSalesId = payload.sales_id as string | undefined;
      const targetToSalesId = payload.to_sales_id as string | undefined;
      if (targetSalesId) recipients.add(targetSalesId);
      if (targetToSalesId) recipients.add(targetToSalesId);
      if (item.event_type === 'BOOKING_EXPIRY_ALERT' || item.event_type === 'BOOKING_CANCELLED') {
        adminIds.forEach((id) => recipients.add(id));
      }

      const notifications: DirectNotificationPayload[] = [];
      for (const recipientId of recipients) {
        const bookingReference = String(payload.booking_reference ?? '');
        const bookingId = String(payload.booking_id ?? '');

        if (item.event_type === 'BOOKING_FEE_DUE') {
          notifications.push({
            recipientUserId: recipientId,
            notificationType: 'BOOKING_FEE_DUE',
            title: `Booking Baru Dibuat (${bookingReference})`,
            description: `Unit ${String(payload.unit_code ?? '')} ditahan (HELD). Pastikan Booking Fee dilunasi sebelum batas waktu 72 jam.`,
            referenceType: 'BOOKING',
            referenceId: bookingId,
            deduplicationKey: item.deduplication_key,
          });
        } else if (item.event_type === 'BOOKING_EXPIRY_ALERT') {
          notifications.push({
            recipientUserId: recipientId,
            notificationType: 'BOOKING_EXPIRY_ALERT',
            title: `Booking Kedaluwarsa (${bookingReference})`,
            description: 'Masa berlaku 72 jam telah habis tanpa pembayaran Booking Fee. Unit telah dilepaskan kembali menjadi AVAILABLE.',
            referenceType: 'BOOKING',
            referenceId: bookingId,
            deduplicationKey: item.deduplication_key,
          });
        } else if (item.event_type === 'BOOKING_CANCELLED') {
          notifications.push({
            recipientUserId: recipientId,
            notificationType: 'BOOKING_EXPIRY_ALERT',
            title: `Booking Dibatalkan (${bookingReference})`,
            description: `Booking dibatalkan dengan kebijakan refund [${String(payload.refund_policy_type ?? 'NONE')}]. Nominal refund disepakati: Rp ${Number(payload.agreed_refund_amount ?? 0).toLocaleString('id-ID')}.`,
            referenceType: 'BOOKING',
            referenceId: bookingId,
            deduplicationKey: item.deduplication_key,
          });
        } else if (item.event_type === 'PAYMENT_VERIFICATION_RESULT') {
          notifications.push({
            recipientUserId: recipientId,
            notificationType: 'PAYMENT_VERIFICATION_RESULT',
            title: `Hasil Verifikasi Pembayaran ${String(payload.payment_reference ?? '')}: ${String(payload.decision ?? '')}`,
            description: `Pembayaran telah diproses Admin dengan status ${String(payload.decision ?? '')}. Catatan: ${String(payload.verification_notes ?? '-')}`,
            referenceType: 'BOOKING',
            referenceId: bookingId,
            deduplicationKey: item.deduplication_key,
          });
        } else if (item.event_type === 'LEAD_ASSIGNED') {
          notifications.push({
            recipientUserId: recipientId,
            notificationType: 'LEAD_ASSIGNED',
            title: `Penugasan Lead Baru: ${String(payload.lead_name ?? '')}`,
            description: `Lead telah dialihkan kepada Anda. Alasan: ${String(payload.reason ?? '-')}`,
            referenceType: 'LEAD',
            referenceId: String(payload.lead_id),
            deduplicationKey: item.deduplication_key,
          });
        } else if (item.event_type === 'KPR_AKAD_SCHEDULED') {
          notifications.push({
            recipientUserId: recipientId,
            notificationType: 'KPR_AKAD_SCHEDULED',
            title: `Jadwal Akad KPR Ditetapkan (${String(payload.kpr_reference ?? '')})`,
            description: `Akad kredit dijadwalkan pada ${String(payload.akad_scheduled_at ?? '-')} di ${String(payload.akad_location ?? '-')}.`,
            referenceType: 'KPR',
            referenceId: String(payload.kpr_application_id),
            deduplicationKey: item.deduplication_key,
          });
        } else if (item.event_type === 'KPR_DOCUMENT_UPDATE') {
          const kprRef = String(payload.kpr_reference ?? '');
          let title = `Pembaruan KPR (${kprRef})`;
          let description = 'Status proses pengajuan KPR telah diperbarui.';
          if (payload.decision) {
            title = `Keputusan KPR Bank (${kprRef}): ${String(payload.decision)}`;
            description = `Keputusan bank untuk pengajuan KPR ${kprRef} adalah ${String(payload.decision)}.`;
          } else if (payload.disbursement_id) {
            title = `Pencairan KPR ${String(payload.tranche_type ?? '')} (${kprRef})`;
            description = `Dana pencairan KPR sebesar Rp ${Number(payload.disbursed_amount ?? 0).toLocaleString('id-ID')} dicatat. Status pencairan: ${String(payload.disbursement_status ?? '')}.`;
          } else if (payload.application_status === 'CANCELLED_BY_CUSTOMER') {
            title = `KPR Dibatalkan Konsumen (${kprRef})`;
            description = `Pengajuan KPR dibatalkan atas inisiatif konsumen. Alasan: ${String(payload.cancellation_reason ?? '-')}`;
          } else if (payload.to_stage) {
            title = `Tahap KPR Berpindah (${kprRef}): ${String(payload.to_stage)}`;
            description = `Pengajuan KPR berpindah dari tahap ${String(payload.from_stage ?? '-')} ke ${String(payload.to_stage)}.`;
          }
          notifications.push({
            recipientUserId: recipientId,
            notificationType: 'KPR_DOCUMENT_UPDATE',
            title,
            description,
            referenceType: 'KPR',
            referenceId: String(payload.kpr_application_id),
            deduplicationKey: item.deduplication_key,
          });
        } else if (item.event_type === 'DEAL_STATUS_UPDATED') {
          notifications.push({
            recipientUserId: recipientId,
            notificationType: 'PAYMENT_VERIFICATION_RESULT',
            title: `Pembaruan Status Deal (${String(payload.transition_action ?? '')})`,
            description: `Status kontrak Deal kini [${String(payload.contract_status ?? '-')}], penyelesaian bayar [${String(payload.payment_settlement_status ?? '-')}], dan status Unit [${String(payload.unit_status ?? '-')}].`,
            referenceType: 'DEAL',
            referenceId: String(payload.deal_id),
            deduplicationKey: item.deduplication_key,
          });
        } else {
          serverLogger.warn('Unhandled outbox event_type encountered', {
            module: 'ReminderSweepOrchestrator',
            action: 'processPendingOutboxBatch',
            metadata: { outboxId: item.id, eventType: item.event_type },
          });
        }
      }

      if (notifications.length > 0) {
        await NotificationSink.publishDirectSafe(notifications);
      }

      await db.query(
        `UPDATE public.notification_outbox
         SET status = 'PROCESSED', processed_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status IN ('PENDING', 'FAILED_RETRYABLE')`,
        [item.id]
      );
      processedCount += 1;
    } catch (error) {
      const nextRetryCount = item.retry_count + 1;
      const nextStatus = nextRetryCount >= 5 ? 'DEAD_LETTER' : 'FAILED_RETRYABLE';
      const nextRetryAt = new Date(
        Date.now() + nextRetryCount * 5 * 60 * 1000
      ).toISOString();
      try {
        await db.query(
          `UPDATE public.notification_outbox
           SET status = $2, retry_count = $3, last_error = $4, next_retry_at = $5
           WHERE id = $1`,
          [item.id, nextStatus, nextRetryCount, error instanceof Error ? error.message : String(error), nextRetryAt]
        );
      } catch (retryError) {
        serverLogger.error('Failed to update notification_outbox retry state', retryError, {
          module: 'ReminderSweepOrchestrator',
          action: 'processPendingOutboxBatch',
          entityId: item.id,
        });
      }
    }
  }
  return processedCount;
}

export const ReminderSweepOrchestrator = {
  async triggerThrottledOnAccessSweepSafe(): Promise<void> {
    const now = Date.now();
    if (isOnAccessSweepRunning || now - lastOnAccessSweepTimestamp < ON_ACCESS_THROTTLE_MS) {
      return;
    }
    isOnAccessSweepRunning = true;
    lastOnAccessSweepTimestamp = now;
    try {
      await this.runFullSystemSweep();
    } catch (error) {
      serverLogger.warn('Throttled on-access sweep encountered non-fatal error', {
        module: 'ReminderSweepOrchestrator',
        action: 'triggerThrottledOnAccessSweepSafe',
        metadata: { error: error instanceof Error ? error.message : String(error) },
      });
    } finally {
      isOnAccessSweepRunning = false;
    }
  },

  async runFullSystemSweep(): Promise<SystemSweepSummary> {
    return withSystemTransaction(getDbAdminPool(), async (db) => {
      try {
        await db.query("SELECT set_config('request.jwt.claim.role', 'service_role', true)");
        const now = new Date();
        const nowIso = now.toISOString();
        const todayStr = nowIso.slice(0, 10);

        const expiryResult = await db.query<{ result: { expired_count?: number } | null }>(
          `SELECT public.rpc_expire_overdue_bookings($1) AS result`,
          [50]
        );
        const expiredBookingsCount = Number(expiryResult.rows[0]?.result?.expired_count ?? 0);

        const admins = await db.query<{ id: string }>(
          `SELECT id FROM public.profiles WHERE system_role = 'ADMIN' AND is_active = true`
        );
        const adminIds = admins.rows.map((row) => row.id);

        const pending = await db.query<{
          id: string;
          reference_number: string;
          submitted_at: string;
          expires_at: string;
          booking_reference_number: string;
          team_id: string;
        }>(
          `SELECT pr.id, pr.reference_number, pr.submitted_at,
                  b.expires_at, b.reference_number AS booking_reference_number,
                  b.team_id
           FROM public.payment_records AS pr
           INNER JOIN public.bookings AS b ON b.id = pr.booking_id
           WHERE pr.verification_status = 'PENDING_VERIFICATION'
             AND pr.verification_sla_due_at <= $1
           ORDER BY pr.submitted_at ASC
           LIMIT 100`,
          [nowIso]
        );

        const escalationNotifications: DirectNotificationPayload[] = [];
        for (const record of pending.rows) {
          const ageHours = (now.getTime() - new Date(record.submitted_at).getTime()) / 3600000;
          const isPastBookingExpiry = now.getTime() > new Date(record.expires_at).getTime();
          for (const adminId of adminIds) {
            escalationNotifications.push({
              recipientUserId: adminId,
              notificationType: 'PAYMENT_VERIFICATION_ESCALATION',
              title: `SLA Verifikasi 24 Jam Terlewati (${record.reference_number})`,
              description: `Bukti bayar ${record.reference_number} pada Booking ${record.booking_reference_number} menunggu verifikasi lebih dari 24 jam.`,
              referenceType: 'PAYMENT',
              referenceId: record.id,
              deduplicationKey: `SLA_VERIFY_24H:${record.id}`,
            });
          }
          if (ageHours >= 48 || isPastBookingExpiry) {
            const supervisor = await db.query<{ profile_id: string }>(
              `SELECT profile_id
               FROM public.team_memberships
               WHERE team_id = $1
                 AND membership_role = 'TEAM_SUPERVISOR'
                 AND is_active = true
               LIMIT 1`,
              [record.team_id]
            );
            const recipients = new Set(adminIds);
            const supervisorId = supervisor.rows[0]?.profile_id;
            if (supervisorId) recipients.add(supervisorId);
            for (const recipientId of recipients) {
              escalationNotifications.push({
                recipientUserId: recipientId,
                notificationType: 'PAYMENT_VERIFICATION_ESCALATION',
                title: `ESKALASI KRITIS: Unit Tertahan Verifikasi (${record.booking_reference_number})`,
                description: `Bukti bayar ${record.reference_number} telah menggantung >48 jam atau melewati batas waktu Booking sehingga menahan status Unit tetap HELD. Segera verifikasi atau tolak.`,
                referenceType: 'PAYMENT',
                referenceId: record.id,
                deduplicationKey: `SLA_VERIFY_48H_ESC:${record.id}`,
              });
            }
          }
        }
        if (escalationNotifications.length > 0) {
          await NotificationSink.publishDirectSafe(escalationNotifications);
        }

        const overdueCandidates = await db.query<{ id: string }>(
          `SELECT ps.id
           FROM public.payment_schedules AS ps
           INNER JOIN public.bookings AS b ON b.id = ps.booking_id
           WHERE ps.status IN ('UNPAID', 'PARTIALLY_PAID')
             AND b.status IN ('PENDING_FEE', 'ACTIVE')
             AND ps.due_date < $1
           ORDER BY ps.due_date ASC
           LIMIT 200`,
          [todayStr]
        );
        let overdueSchedulesMarked = 0;
        if (overdueCandidates.rows.length > 0) {
          const marked = await db.query<{ id: string }>(
            `UPDATE public.payment_schedules
             SET status = 'OVERDUE', updated_at = CURRENT_TIMESTAMP
             WHERE id = ANY($1::uuid[])
               AND status IN ('UNPAID', 'PARTIALLY_PAID')
             RETURNING id`,
            [overdueCandidates.rows.map((row) => row.id)]
          );
          overdueSchedulesMarked = marked.rows.length;
        }

        const dueSchedules = await db.query<{
          id: string;
          booking_id: string;
          schedule_type: string;
          title: string;
          remaining_amount: number | string;
          due_date: string;
          status: string;
          reference_number: string;
          lead_id: string;
          current_sales_id: string;
          booking_status: string;
        }>(
          `SELECT ps.id, ps.booking_id, ps.schedule_type, ps.title,
                  ps.remaining_amount, ps.due_date, ps.status,
                  b.reference_number, b.lead_id, b.current_sales_id,
                  b.status AS booking_status
           FROM public.payment_schedules AS ps
           INNER JOIN public.bookings AS b ON b.id = ps.booking_id
           WHERE ps.status IN ('UNPAID', 'PARTIALLY_PAID', 'OVERDUE')
             AND b.status IN ('PENDING_FEE', 'ACTIVE')
             AND ps.due_date <= $1
           ORDER BY ps.due_date ASC
           LIMIT 100`,
          [todayStr]
        );

        let paymentTasksGenerated = 0;
        const reminderNotifications: DirectNotificationPayload[] = [];
        for (const schedule of dueSchedules.rows) {
          const isOverdue = schedule.due_date < todayStr || schedule.status === 'OVERDUE';
          const milestoneTag = isOverdue ? 'OVERDUE_DAY_1' : 'DUE_DAY_OF';
          const deduplicationKey = `SCHED_TASK:${schedule.id}:${milestoneTag}`;
          const task = await db.query<{ id: string }>(
            `INSERT INTO public.follow_up_tasks
               (lead_id, assigned_sales_id, related_schedule_id, title, description,
                due_at, priority, source_type, status, deduplication_key)
             VALUES ($1, $2, $3, $4, $5, $6, 'HIGH', 'PAYMENT_REMINDER_SYSTEM', 'PENDING', $7)
             ON CONFLICT (deduplication_key) DO NOTHING
             RETURNING id`,
            [
              schedule.lead_id,
              schedule.current_sales_id,
              schedule.id,
              isOverdue ? `[OVERDUE] Tagih Tunggakan: ${schedule.title}` : `[JATUH TEMPO] Hubungi Klien: ${schedule.title}`,
              `Tagihan ${schedule.title} pada Booking ${schedule.reference_number} sebesar Rp ${Number(schedule.remaining_amount).toLocaleString('id-ID')} jatuh tempo pada ${schedule.due_date}.`,
              nowIso,
              deduplicationKey,
            ]
          );
          paymentTasksGenerated += task.rows.length;
          reminderNotifications.push({
            recipientUserId: schedule.current_sales_id,
            notificationType: isOverdue ? 'PAYMENT_OVERDUE' : 'INSTALLMENT_DUE',
            title: isOverdue ? `Tagihan Terlambat (Overdue): ${schedule.reference_number}` : `Tagihan Jatuh Tempo Hari Ini: ${schedule.reference_number}`,
            description: `${schedule.title} memiliki sisa tagihan Rp ${Number(schedule.remaining_amount).toLocaleString('id-ID')} (Jatuh tempo: ${schedule.due_date}). Tugas follow-up telah ditambahkan.`,
            referenceType: 'BOOKING',
            referenceId: schedule.booking_id,
            deduplicationKey: `SCHED_NOTIF:${schedule.id}:${milestoneTag}`,
          });
        }
        if (reminderNotifications.length > 0) {
          await NotificationSink.publishDirectSafe(reminderNotifications);
        }

        await db.query(
          `UPDATE public.follow_up_tasks
           SET status = 'OVERDUE', updated_at = CURRENT_TIMESTAMP
           WHERE status = 'PENDING' AND due_at < $1`,
          [nowIso]
        );
        const outboxProcessedCount = await processPendingOutboxBatch(db, adminIds);

        return {
          expiredBookingsCount,
          overdueSchedulesMarked,
          paymentTasksGenerated,
          slaEscalationsSent: escalationNotifications.length,
          outboxProcessedCount,
          executedAt: nowIso,
        };
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },

  async processPendingOutboxBatch(adminIds: string[]): Promise<number> {
    return withSystemTransaction(getDbAdminPool(), async (db) => {
      try {
        return await processPendingOutboxBatch(db, adminIds);
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },
};
