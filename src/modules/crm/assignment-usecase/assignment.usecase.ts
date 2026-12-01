// Lokasi: src/modules/crm/assignment-usecase/assignment.usecase.ts
// Level Topologis: L10 (Use-Case Orchestrator — Memanggil RPC Atomik TX-07)

import 'server-only';
import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import type { AuthenticatedUserContext } from '@/types/database.types';
import type { z } from 'zod';
import type { reassignLeadSchema } from '../crm.schemas';

export const LeadAssignmentUseCase = {
  async reassignLeadAtomically(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof reassignLeadSchema>
  ) {
    try {
      return await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const result = await db.query<{ result: {
          lead_id: string;
          from_sales_id: string;
          to_sales_id: string;
          from_team_id: string;
          to_team_id: string;
          reassigned_at: string;
        } }>(
          `SELECT public.rpc_reassign_lead($1, $2, $3) AS result`,
          [input.leadId, input.targetSalesId, input.reason]
        );
        const row = result.rows[0]?.result;
        if (!row) throw new Error('LEAD_REASSIGNMENT_FAILED');
        return row;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }
  },
};
