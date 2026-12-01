import 'server-only';

import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser, type DatabaseExecutor } from '@/lib/db/transaction';
import { AppError, translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { AuditSink } from '@/modules/shared/audit/audit.sink';
import type { AuthenticatedUserContext } from '@/types/database.types';
import type { z } from 'zod';
import {
  backfillLegacyDealCommissionSchema,
  financeSettingsSchema,
  projectCommissionRateSchema,
  recordDeveloperCommissionReceiptSchema,
} from './finance.schemas';
import {
  calculateSalaryEstimate,
  getSalaryEstimateForRole,
  normalizeFinanceDeal,
  scopeBookingFinancialData,
  summarizeCommissionRows,
  type CommissionStatus,
  type FinanceDealRow,
  type NormalizedFinanceDeal,
  type SalaryEstimate,
} from './finance.read-model';

export interface FinanceSettingsData {
  salesSplitRate: number;
  supervisorSplitRate: number;
  companySplitRate: number;
  salesBaseSalary: number;
  supervisorBaseSalary: number;
  updatedAt: string;
}

export interface FinanceProjectRateData {
  id: string;
  code: string;
  name: string;
  developerName: string;
  rate: number | null;
}

export interface FinanceReceiptData {
  id: string;
  dealId: string;
  referenceNumber: string;
  amount: number;
  receivedOn: string | null;
  notes: string | null;
  transferReference: string | null;
  createdAt: string;
}

export interface FinanceWorkspaceData {
  settings: FinanceSettingsData;
  projects: FinanceProjectRateData[];
  deals: NormalizedFinanceDeal[];
  receipts: FinanceReceiptData[];
  salaryEstimate: SalaryEstimate;
}

export interface CustomerPaymentSummary {
  verifiedTotal: number;
  refundedTotal: number;
  netVerifiedTotal: number;
  outstandingCustomerBills: number;
  overdueCustomerBills: number;
  pendingVerificationCount: number;
}

export interface KprConsumerSummary {
  approvedLoanCeiling: number;
  primaryDisbursed: number;
  subsequentDisbursed: number;
  remainingUndisbursed: number;
}

export interface FinanceDashboardSummary {
  closingCount: number;
  totalTransactionValue: number;
  estimatedDeveloperCommission: number;
  commissionReceived: number;
  commissionPending: number;
  salesAllocation: number;
  supervisorAllocation: number;
  companyAllocation: number;
  unconfiguredClosingCount: number;
  customerPayments: CustomerPaymentSummary;
  kprConsumerSummary: KprConsumerSummary;
  salaryEstimate: SalaryEstimate | null;
}

interface SettingsRow {
  sales_split_rate: number | string;
  supervisor_split_rate: number | string;
  sales_base_salary: number | string;
  supervisor_base_salary: number | string;
  updated_at: string;
}

interface ProjectRateRow {
  id: string;
  code: string;
  name: string;
  developer_name: string;
  developer_commission_rate: number | string | null;
}

interface ReceiptRow {
  id: string;
  deal_id: string;
  reference_number: string;
  amount: number | string;
  received_on: string | null;
  notes: string | null;
  transfer_reference: string | null;
  created_at: string;
}

interface SalaryCountRow {
  active_sales_count: number | string;
  active_supervisor_count: number | string;
}

interface SummaryDealRow {
  final_deal_value: number | string | null;
  commission_total_snapshot: number | string | null;
  commission_received_amount: number | string | null;
  sales_commission_snapshot: number | string | null;
  supervisor_commission_snapshot: number | string | null;
  company_commission_snapshot: number | string | null;
  commission_rate_snapshot: number | string | null;
}

interface AmountRow {
  amount: number | string | null;
}

interface ScheduleRow {
  remaining_amount: number | string | null;
  status: string;
}

interface KprSummaryRow {
  approved_loan_amount: number | string | null;
  primary_disbursed_amount: number | string | null;
  subsequent_disbursed_amount: number | string | null;
  remaining_undisbursed_amount: number | string | null;
}

const FINANCE_SETTINGS_AUDIT_ENTITY_ID = '00000000-0000-0000-0000-000000000001';

function numberValue(value: number | string | null | undefined): number {
  return Number(value ?? 0);
}

function toSettings(row: SettingsRow): FinanceSettingsData {
  const salesSplitRate = numberValue(row.sales_split_rate);
  const supervisorSplitRate = numberValue(row.supervisor_split_rate);
  return {
    salesSplitRate,
    supervisorSplitRate,
    companySplitRate: 100 - salesSplitRate - supervisorSplitRate,
    salesBaseSalary: numberValue(row.sales_base_salary),
    supervisorBaseSalary: numberValue(row.supervisor_base_salary),
    updatedAt: row.updated_at,
  };
}

function scopeForDeals(actor: AuthenticatedUserContext): {
  clause: string;
  params: Array<string | null>;
} {
  if (actor.systemRole === 'ADMIN') return { clause: '', params: [] };
  if (actor.systemRole === 'SUPERVISOR') {
    return actor.activeTeamId
      ? { clause: ' AND d.team_id = $1', params: [actor.activeTeamId] }
      : { clause: ' AND FALSE', params: [] };
  }
  return {
    clause:
      ' AND (d.current_sales_id = $1 OR d.commission_sales_id = $1) AND ($2::uuid IS NULL OR d.team_id = $2)',
    params: [actor.userId, actor.activeTeamId],
  };
}

function translateFinanceError(error: unknown): AppError {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('melebihi total komisi')) {
    return new AppError({
      message: 'Jumlah komisi yang dicatat melebihi total komisi developer pada Deal.',
      category: 'CONFLICT_ERROR',
      code: 'COMMISSION_RECEIPT_EXCEEDS_TOTAL',
      statusCode: 409,
    });
  }
  if (message.includes('belum dikonfigurasi')) {
    return new AppError({
      message: 'Komisi Deal belum dikonfigurasi oleh Admin.',
      category: 'BUSINESS_RULE_ERROR',
      code: 'COMMISSION_NOT_CONFIGURED',
      statusCode: 422,
    });
  }
  if (message.includes('CLOSED_WON')) {
    return new AppError({
      message: 'Penerimaan komisi hanya dapat dicatat untuk Deal yang sudah closing.',
      category: 'BUSINESS_RULE_ERROR',
      code: 'COMMISSION_DEAL_NOT_CLOSED',
      statusCode: 422,
    });
  }
  return translateDatabaseOrRpcError(error);
}

async function getSettings(db: DatabaseExecutor) {
  const result = await db.query<SettingsRow>(
    `SELECT sales_split_rate, supervisor_split_rate,
            sales_base_salary, supervisor_base_salary, updated_at
     FROM public.finance_settings
     WHERE id = TRUE`
  );
  const row = result.rows[0];
  if (!row) throw new Error('FINANCE_SETTINGS_NOT_FOUND');
  return toSettings(row);
}

export const FinanceService = {
  async getAdminWorkspace(actor: AuthenticatedUserContext): Promise<FinanceWorkspaceData> {
    if (actor.systemRole !== 'ADMIN') {
      throw new AppError({
        message: 'Informasi pengaturan keuangan hanya dapat diakses Admin.',
        category: 'AUTHORIZATION_ERROR',
        code: 'FINANCE_ADMIN_ONLY',
        statusCode: 403,
      });
    }

    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const [settings, projects, deals, receipts, salaryCount] = await Promise.all([
          getSettings(db),
          db.query<ProjectRateRow>(
            `SELECT pp.id, pp.code, pp.name, d.name AS developer_name,
                    pp.developer_commission_rate
             FROM public.property_projects AS pp
             INNER JOIN public.developers AS d ON d.id = pp.developer_id
             ORDER BY d.name ASC, pp.name ASC`
          ),
          db.query<FinanceDealRow>(
            `SELECT dl.id AS deal_id, dl.reference_number, dl.final_deal_value,
                    dl.commission_rate_snapshot, dl.commission_total_snapshot,
                    dl.sales_split_rate_snapshot, dl.supervisor_split_rate_snapshot,
                    dl.company_split_rate_snapshot, dl.sales_commission_snapshot,
                    dl.supervisor_commission_snapshot, dl.company_commission_snapshot,
                    dl.commission_received_amount, dl.developer_commission_status,
                    dl.commission_sales_id, dl.commission_supervisor_id,
                    pp.id AS project_id, pp.name AS project_name, dev.name AS developer_name,
                    sales.full_name AS sales_name, supervisor.full_name AS supervisor_name,
                    t.name AS team_name
             FROM public.deals AS dl
             INNER JOIN public.units AS u ON u.id = dl.unit_id
             INNER JOIN public.property_projects AS pp ON pp.id = u.project_id
             INNER JOIN public.developers AS dev ON dev.id = pp.developer_id
             LEFT JOIN public.profiles AS sales ON sales.id = dl.commission_sales_id
             LEFT JOIN public.profiles AS supervisor ON supervisor.id = dl.commission_supervisor_id
             INNER JOIN public.teams AS t ON t.id = dl.team_id
             WHERE dl.sales_outcome_status = 'CLOSED_WON'
             ORDER BY dl.sales_closed_won_at DESC NULLS LAST, dl.created_at DESC`
          ),
          db.query<ReceiptRow>(
            `SELECT r.id, r.deal_id, dl.reference_number, r.amount,
                    r.received_on, r.notes, r.transfer_reference, r.created_at
             FROM public.developer_commission_receipts AS r
             INNER JOIN public.deals AS dl ON dl.id = r.deal_id
             ORDER BY r.created_at DESC`
          ),
          db.query<SalaryCountRow>(
            `SELECT
                COUNT(*) FILTER (WHERE system_role = 'SALES') AS active_sales_count,
                COUNT(*) FILTER (WHERE system_role = 'SUPERVISOR') AS active_supervisor_count
             FROM public.profiles
             WHERE is_active = TRUE`
          ),
        ]);

        const salaryRow = salaryCount.rows[0] ?? {
          active_sales_count: 0,
          active_supervisor_count: 0,
        };

        return {
          settings,
          projects: projects.rows.map((row) => ({
            id: row.id,
            code: row.code,
            name: row.name,
            developerName: row.developer_name,
            rate: row.developer_commission_rate === null
              ? null
              : numberValue(row.developer_commission_rate),
          })),
          deals: deals.rows.map(normalizeFinanceDeal),
          receipts: receipts.rows.map((row) => ({
            id: row.id,
            dealId: row.deal_id,
            referenceNumber: row.reference_number,
            amount: numberValue(row.amount),
            receivedOn: row.received_on,
            notes: row.notes,
            transferReference: row.transfer_reference,
            createdAt: row.created_at,
          })),
          salaryEstimate: calculateSalaryEstimate({
            activeSalesCount: numberValue(salaryRow.active_sales_count),
            activeSupervisorCount: numberValue(salaryRow.active_supervisor_count),
            salesBaseSalary: settings.salesBaseSalary,
            supervisorBaseSalary: settings.supervisorBaseSalary,
          }),
        };
      } catch (error) {
        throw translateFinanceError(error);
      }
    });
  },

  async getDashboardSummary(
    actor: AuthenticatedUserContext
  ): Promise<FinanceDashboardSummary> {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const scope = scopeForDeals(actor);
        const bookingScope = scopeBookingFinancialData(
          actor.systemRole,
          actor.userId,
          actor.activeTeamId
        );
        const dealQuery = `
          SELECT d.final_deal_value, d.commission_total_snapshot,
                 d.commission_received_amount, d.sales_commission_snapshot,
                 d.supervisor_commission_snapshot, d.company_commission_snapshot,
                 d.commission_rate_snapshot
          FROM public.deals AS d
          WHERE d.sales_outcome_status = 'CLOSED_WON'${scope.clause}`;
        const dealParams = scope.params;

        const [dealRows, verified, refunded, schedules, pending, kpr, settings, salaryCount] =
          await Promise.all([
            db.query<SummaryDealRow>(dealQuery, dealParams),
            db.query<AmountRow>(
              `SELECT pr.paid_amount AS amount
               FROM public.payment_records AS pr
               INNER JOIN public.bookings AS b ON b.id = pr.booking_id
               WHERE pr.verification_status = 'VERIFIED'${bookingScope.clause}`,
              bookingScope.params
            ),
            db.query<AmountRow>(
              `SELECT r.refund_amount AS amount
               FROM public.refund_transactions AS r
               INNER JOIN public.bookings AS b ON b.id = r.booking_id
               WHERE r.status = 'COMPLETED'${bookingScope.clause}`,
              bookingScope.params
            ),
            db.query<ScheduleRow>(
              `SELECT ps.remaining_amount, ps.status
               FROM public.payment_schedules AS ps
               INNER JOIN public.bookings AS b ON b.id = ps.booking_id
               WHERE ps.status IN ('UNPAID', 'PARTIALLY_PAID', 'OVERDUE')${bookingScope.clause}`,
              bookingScope.params
            ),
            db.query<{ id: string }>(
              `SELECT pr.id
               FROM public.payment_records AS pr
               INNER JOIN public.bookings AS b ON b.id = pr.booking_id
               WHERE pr.verification_status = 'PENDING_VERIFICATION'${bookingScope.clause}`,
              bookingScope.params
            ),
            db.query<KprSummaryRow>(
              `SELECT k.approved_loan_amount, k.primary_disbursed_amount,
                      k.subsequent_disbursed_amount, k.remaining_undisbursed_amount
               FROM public.kpr_applications AS k
               INNER JOIN public.bookings AS b ON b.id = k.booking_id
               WHERE k.application_status IN ('APPROVED', 'COMPLETED')
                 AND k.approved_loan_amount IS NOT NULL${bookingScope.clause}`,
              bookingScope.params
            ),
            actor.systemRole === 'ADMIN'
              ? getSettings(db)
              : Promise.resolve<FinanceSettingsData | null>(null),
            actor.systemRole === 'ADMIN'
              ? db.query<SalaryCountRow>(
                  `SELECT
                     COUNT(*) FILTER (WHERE system_role = 'SALES') AS active_sales_count,
                     COUNT(*) FILTER (WHERE system_role = 'SUPERVISOR') AS active_supervisor_count
                   FROM public.profiles WHERE is_active = TRUE`
                )
              : Promise.resolve({ rows: [], rowCount: 0 }),
          ]);

        const deals = dealRows.rows;
        const totals = summarizeCommissionRows(deals);
        const verifiedTotal = verified.rows.reduce((sum, row) => sum + numberValue(row.amount), 0);
        const refundedTotal = refunded.rows.reduce((sum, row) => sum + numberValue(row.amount), 0);
        const salaryRow = salaryCount.rows[0];

        return {
          ...totals,
          customerPayments: {
            verifiedTotal,
            refundedTotal,
            netVerifiedTotal: verifiedTotal - refundedTotal,
            outstandingCustomerBills: schedules.rows.reduce(
              (sum, row) => sum + numberValue(row.remaining_amount),
              0
            ),
            overdueCustomerBills: schedules.rows
              .filter((row) => row.status === 'OVERDUE')
              .reduce((sum, row) => sum + numberValue(row.remaining_amount), 0),
            pendingVerificationCount: pending.rows.length,
          },
          kprConsumerSummary: {
            approvedLoanCeiling: kpr.rows.reduce(
              (sum, row) => sum + numberValue(row.approved_loan_amount),
              0
            ),
            primaryDisbursed: kpr.rows.reduce(
              (sum, row) => sum + numberValue(row.primary_disbursed_amount),
              0
            ),
            subsequentDisbursed: kpr.rows.reduce(
              (sum, row) => sum + numberValue(row.subsequent_disbursed_amount),
              0
            ),
            remainingUndisbursed: kpr.rows.reduce(
              (sum, row) => sum + numberValue(row.remaining_undisbursed_amount),
              0
            ),
          },
          salaryEstimate:
            settings && salaryRow
              ? getSalaryEstimateForRole(
                  actor.systemRole,
                  calculateSalaryEstimate({
                    activeSalesCount: numberValue(salaryRow.active_sales_count),
                    activeSupervisorCount: numberValue(salaryRow.active_supervisor_count),
                    salesBaseSalary: settings.salesBaseSalary,
                    supervisorBaseSalary: settings.supervisorBaseSalary,
                  })
                )
              : null,
        };
      } catch (error) {
        throw translateFinanceError(error);
      }
    });
  },

  async updateProjectCommissionRate(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof projectCommissionRateSchema>
  ) {
    let data: { id: string; name: string; oldRate: number | null; newRate: number | null };
    try {
      data = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const before = await db.query<{ id: string; name: string; rate: number | string | null }>(
          `SELECT id, name, developer_commission_rate AS rate
           FROM public.property_projects WHERE id = $1`,
          [input.projectId]
        );
        const old = before.rows[0];
        if (!old) throw new AppError({
          message: 'Proyek properti tidak ditemukan.',
          category: 'NOT_FOUND_ERROR',
          code: 'PROPERTY_PROJECT_NOT_FOUND',
          statusCode: 404,
        });

        const result = await db.query<{ id: string; name: string; rate: number | string | null }>(
          `UPDATE public.property_projects
           SET developer_commission_rate = $2
           WHERE id = $1
           RETURNING id, name, developer_commission_rate AS rate`,
          [input.projectId, input.rate]
        );
        const updated = result.rows[0];
        if (!updated) throw new Error('PROJECT_RATE_UPDATE_FAILED');
        return {
          id: updated.id,
          name: updated.name,
          oldRate: old.rate === null ? null : numberValue(old.rate),
          newRate: updated.rate === null ? null : numberValue(updated.rate),
        };
      });
    } catch (error) {
      throw translateFinanceError(error);
    }

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'PROJECT_COMMISSION_RATE_UPDATED',
      entityTable: 'property_projects',
      entityId: data.id,
      oldValues: { developer_commission_rate: data.oldRate },
      newValues: { developer_commission_rate: data.newRate },
      reason: 'Perubahan rate komisi developer untuk transaksi berikutnya.',
    });
    return data;
  },

  async updateFinanceSettings(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof financeSettingsSchema>
  ) {
    let data: FinanceSettingsData;
    try {
      data = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const result = await db.query<SettingsRow>(
          `UPDATE public.finance_settings
           SET sales_split_rate = $1,
               supervisor_split_rate = $2,
               sales_base_salary = $3,
               supervisor_base_salary = $4,
               updated_by = $5,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = TRUE
           RETURNING sales_split_rate, supervisor_split_rate,
                     sales_base_salary, supervisor_base_salary, updated_at`,
          [
            input.salesSplitRate,
            input.supervisorSplitRate,
            input.salesBaseSalary,
            input.supervisorBaseSalary,
            actor.userId,
          ]
        );
        const row = result.rows[0];
        if (!row) throw new Error('FINANCE_SETTINGS_UPDATE_FAILED');
        return toSettings(row);
      });
    } catch (error) {
      throw translateFinanceError(error);
    }

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'FINANCE_SETTINGS_UPDATED',
      entityTable: 'finance_settings',
      entityId: FINANCE_SETTINGS_AUDIT_ENTITY_ID,
      newValues: { ...data },
      reason: 'Perubahan pembagian komisi dan estimasi gaji pokok.',
    });
    return data;
  },

  async recordDeveloperCommissionReceipt(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof recordDeveloperCommissionReceiptSchema>
  ) {
    try {
      return await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const result = await db.query<{ receipt: FinanceReceiptData }>(
          `SELECT public.record_developer_commission_receipt(
             $1, $2, $3, $4, $5
           ) AS receipt`,
          [
            input.dealId,
            input.amount,
            input.receivedOn ?? null,
            input.notes ?? null,
            input.transferReference ?? null,
          ]
        );
        const receipt = result.rows[0]?.receipt as Record<string, unknown> | undefined;
        if (!receipt) throw new Error('COMMISSION_RECEIPT_INSERT_FAILED');
        const deal = await db.query<{ reference_number: string }>(
          `SELECT reference_number FROM public.deals WHERE id = $1`,
          [String(receipt.deal_id)]
        );
        return {
          id: String(receipt.id),
          dealId: String(receipt.deal_id),
          referenceNumber: deal.rows[0]?.reference_number ?? '',
          amount: numberValue(receipt.amount as number | string),
          receivedOn: (receipt.received_on as string | null) ?? null,
          notes: (receipt.notes as string | null) ?? null,
          transferReference: (receipt.transfer_reference as string | null) ?? null,
          createdAt: String(receipt.created_at),
        } satisfies FinanceReceiptData;
      });
    } catch (error) {
      throw translateFinanceError(error);
    }
  },

  async backfillLegacyDealCommission(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof backfillLegacyDealCommissionSchema>
  ) {
    let data: Record<string, unknown>;
    try {
      data = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const result = await db.query<{ snapshot: Record<string, unknown> }>(
          `SELECT public.backfill_legacy_deal_commission($1, $2) AS snapshot`,
          [input.dealId, input.rate]
        );
        const snapshot = result.rows[0]?.snapshot;
        if (!snapshot) throw new Error('COMMISSION_BACKFILL_FAILED');
        return snapshot;
      });
    } catch (error) {
      throw translateFinanceError(error);
    }

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'LEGACY_DEAL_COMMISSION_BACKFILLED',
      entityTable: 'deals',
      entityId: input.dealId,
      newValues: data,
      reason: 'Pengisian snapshot komisi Deal lama dengan rate historis dari Admin.',
    });
    return data;
  },
};

export type { CommissionStatus };
