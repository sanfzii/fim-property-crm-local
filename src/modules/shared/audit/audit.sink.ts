// Lokasi: src/modules/shared/audit/audit.sink.ts
// Level Topologis: L0 (Core Infrastructure — Application Audit Sink)

import 'server-only';
import { getDbAdminPool } from '@/lib/db/pool';
import { withSystemTransaction } from '@/lib/db/transaction';
import { AppError } from '@/lib/errors/app-error';
import type { SystemRole } from '@/types/database.types';

export interface AuditRecordPayload {
  actorUserId: string | null;
  actorRole: SystemRole | 'SYSTEM_AUTOMATION';
  actionType: string;
  entityTable: string;
  entityId: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  reason?: string | null;
}

export const AuditSink = {
  /**
   * Menyisipkan baris audit_logs. Sesuai arsitektur Phase 1A Bagian 10,
   * kegagalan menulis Audit Log akan melempar AppError agar operasi dinilai gagal.
   */
  async record(payload: AuditRecordPayload): Promise<void> {
    try {
      await withSystemTransaction(getDbAdminPool(), (db) =>
        db.query(
          `INSERT INTO public.audit_logs
             (actor_user_id, actor_role, action_type, entity_table, entity_id,
              old_values, new_values, reason)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)`,
          [
            payload.actorUserId,
            payload.actorRole,
            payload.actionType,
            payload.entityTable,
            payload.entityId,
            JSON.stringify(payload.oldValues ?? null),
            JSON.stringify(payload.newValues ?? null),
            payload.reason ?? null,
          ]
        )
      );
    } catch {
      throw new AppError({
        message: 'Gagal mencatat rekam jejak audit keamanan transaksi.',
        category: 'DATABASE_ERROR',
        code: 'AUDIT_LOG_WRITE_FAILED',
        statusCode: 500,
      });
    }
  },
};
