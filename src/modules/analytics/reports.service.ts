import 'server-only';

import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import type { AuthenticatedUserContext, SystemRole } from '@/types/database.types';

export interface ReportsWorkspaceData {
  leads: Array<{
    id: string;
    lead_source: string | null;
    lead_temperature: string;
    pipeline_stage: string;
    assigned_sales_id: string;
  }>;
  deals: Array<{
    id: string;
    current_sales_id: string;
    final_deal_value: number | string | null;
    sales_outcome_status: string;
  }>;
  verifiedPayments: Array<{
    id: string;
    paid_amount: number | string;
    booking_current_sales_id: string;
  }>;
  staffDirectory: Array<{
    profile_id: string;
    full_name: string;
    system_role: SystemRole;
    is_active: boolean;
    active_team_id: string | null;
    active_team_code: string | null;
    membership_role: string | null;
  }>;
  auditLogs: Array<{
    id: string;
    actor_user_id: string | null;
    actor_role: string;
    action_type: string;
    entity_table: string;
    entity_id: string;
    old_values: Record<string, unknown> | null;
    new_values: Record<string, unknown> | null;
    reason: string | null;
    created_at: string;
  }>;
}

export const ReportsService = {
  async getWorkspaceData(actor: AuthenticatedUserContext): Promise<ReportsWorkspaceData> {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const [leads, deals, verifiedPayments, staffDirectory, auditLogs] =
          await Promise.all([
            db.query<ReportsWorkspaceData['leads'][number]>(
              `SELECT id, lead_source, lead_temperature, pipeline_stage,
                      assigned_sales_id
               FROM public.leads`
            ),
            db.query<ReportsWorkspaceData['deals'][number]>(
              `SELECT id, current_sales_id, final_deal_value, sales_outcome_status
               FROM public.deals`
            ),
            db.query<ReportsWorkspaceData['verifiedPayments'][number]>(
              `SELECT pr.id, pr.paid_amount,
                      b.current_sales_id AS booking_current_sales_id
               FROM public.payment_records AS pr
               INNER JOIN public.bookings AS b ON b.id = pr.booking_id
               WHERE pr.verification_status = 'VERIFIED'`
            ),
            db.query<ReportsWorkspaceData['staffDirectory'][number]>(
              `SELECT profile_id, full_name, system_role, is_active,
                      active_team_id, active_team_code, membership_role
               FROM public.v_staff_directory`
            ),
            actor.systemRole === 'ADMIN'
              ? db.query<ReportsWorkspaceData['auditLogs'][number]>(
                  `SELECT id, actor_user_id, actor_role, action_type,
                          entity_table, entity_id, old_values, new_values,
                          reason, created_at
                   FROM public.audit_logs
                   ORDER BY created_at DESC
                   LIMIT 100`
                )
              : Promise.resolve({ rows: [], rowCount: 0 }),
          ]);

        return {
          leads: leads.rows,
          deals: deals.rows,
          verifiedPayments: verifiedPayments.rows,
          staffDirectory: staffDirectory.rows,
          auditLogs: auditLogs.rows,
        };
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },
};
