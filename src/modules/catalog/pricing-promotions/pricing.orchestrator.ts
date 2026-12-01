// Lokasi: src/modules/catalog/pricing-promotions/pricing.orchestrator.ts
// Orkestrator perubahan harga katalog berbasis PostgreSQL lokal.

import 'server-only';
import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { AppError, translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { AuditSink } from '@/modules/shared/audit/audit.sink';
import { NotificationSink } from '@/modules/shared/notifications/notification.sink';
import { ProspectScoringUseCase } from '@/modules/crm/scoring-usecase/scoring.usecase';
import type { AuthenticatedUserContext } from '@/types/database.types';
import type { z } from 'zod';
import type { updateUnitCatalogPriceSchema } from '../catalog.schemas';

export const PricingUpdateOrchestrator = {
  async updateUnitPriceAndNotify(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof updateUnitCatalogPriceSchema>
  ) {
    let result: {
      unit: { id: string; project_id: string; unit_code: string; catalog_price: number | string };
      oldPrice: number;
      history: { id: string };
      interestedLeads: Array<{ id: string; assigned_sales_id: string }>;
    };

    try {
      result = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const unitResult = await db.query<{
          id: string;
          project_id: string;
          unit_code: string;
          catalog_price: number | string;
        }>(
          `SELECT id, project_id, unit_code, catalog_price
           FROM public.units WHERE id = $1`,
          [input.unitId]
        );
        const unit = unitResult.rows[0];
        if (!unit) throw new Error('UNIT_NOT_FOUND');

        const oldPrice = Number(unit.catalog_price);
        if (oldPrice === input.newPrice) {
          throw new AppError({
            message: 'Harga katalog baru tidak boleh sama persis dengan harga katalog sebelumnya.',
            category: 'VALIDATION_ERROR',
            code: 'UNCHANGED_CATALOG_PRICE',
            statusCode: 400,
          });
        }

        await db.query(
          `UPDATE public.units
           SET catalog_price = $2, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [unit.id, input.newPrice]
        );
        const historyResult = await db.query<{ id: string }>(
          `INSERT INTO public.unit_price_histories
             (unit_id, old_price, new_price, reason, changed_by)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [unit.id, oldPrice, input.newPrice, input.reason, actor.userId]
        );
        const history = historyResult.rows[0];
        if (!history) throw new Error('PRICE_HISTORY_CREATION_FAILED');

        const leadsResult = await db.query<{ id: string; assigned_sales_id: string }>(
          `SELECT id, assigned_sales_id
           FROM public.leads
           WHERE preferred_project_id = $1
             AND pipeline_stage NOT IN ('BOOKING', 'PAYMENT_KPR_PROCESS', 'CLOSED_WON', 'CLOSED_LOST')`,
          [unit.project_id]
        );
        return { unit, oldPrice, history, interestedLeads: leadsResult.rows };
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    const { unit, oldPrice, history, interestedLeads } = result;
    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'UNIT_PRICE_UPDATED',
      entityTable: 'units',
      entityId: unit.id,
      oldValues: { catalog_price: oldPrice },
      newValues: { catalog_price: input.newPrice, price_history_id: history.id },
      reason: input.reason,
    });

    if (interestedLeads.length > 0) {
      for (const lead of interestedLeads) {
        await ProspectScoringUseCase.recalculateAndPersistForLead(
          lead.id,
          'CATALOG_PRICE_CHANGE'
        );
      }

      const uniqueSalesIds = Array.from(
        new Set(interestedLeads.map((lead) => lead.assigned_sales_id))
      );
      await NotificationSink.publishDirectSafe(
        uniqueSalesIds.map((salesId) => ({
          recipientUserId: salesId,
          notificationType: 'UNIT_PRICE_CHANGED' as const,
          title: `Perubahan Harga Unit ${unit.unit_code}`,
          description: `Harga katalog Unit ${unit.unit_code} berubah dari Rp ${oldPrice.toLocaleString('id-ID')} menjadi Rp ${input.newPrice.toLocaleString('id-ID')}. Alasan: ${input.reason}`,
          referenceType: 'UNIT' as const,
          referenceId: unit.id,
          deduplicationKey: `PRICE_CHANGED:${history.id}`,
        }))
      );
    }

    return {
      unitId: unit.id,
      unitCode: unit.unit_code,
      oldPrice,
      newPrice: input.newPrice,
      priceHistoryId: history.id,
    };
  },
};
