import 'server-only';

import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import type { AuthenticatedUserContext } from '@/types/database.types';
import type { BookingListItemDto } from '@/components/bookings/BookingsWorkspaceClient';
import type {
  BookingDealSummaryDto,
  BookingDetailDto,
  BookingExtensionDto,
  BookingKprSummaryDto,
  BookingPaymentRecordDto,
  BookingRefundDto,
  BookingScheduleDto,
} from '@/components/bookings/BookingDetailClient';
import type {
  DealHistoryItemDto,
  DealListItemDto,
} from '@/components/deals/DealsWorkspaceClient';
import type {
  PaymentsWorkspaceRecordDto,
  PaymentsWorkspaceRefundDto,
  PaymentsWorkspaceScheduleDto,
} from '@/components/payments/PaymentsWorkspaceClient';
import type {
  KprDetailDto,
  KprDisbursementItemDto,
  KprDocumentItemDto,
  KprStageHistoryItemDto,
  KprTaskItemDto,
  KprTopupDpScheduleDto,
} from '@/components/kpr/KprDetailClient';
import type { KprListItemDto as KprWorkspaceItemDto } from '@/components/kpr/KprWorkspaceClient';
import type {
  BookingStatus,
  BookingStatus as BookingStatusType,
  DealContractStatus,
  DealSalesOutcome,
  DealSettlementStatus,
  DisbursementTranche,
  KprApplicationStatus,
  KprDisbursementStatus,
  KprDocStatus,
  KprStage,
  PaymentMethod,
  PaymentVerificationStatus,
  RefundPolicy,
  RefundStatus,
  ScheduleStatus,
  ScheduleType,
  TaskPriority,
  TaskStatus,
  UnitStatus,
} from '@/types/database.types';

type QueryRow = Record<string, unknown>;

async function queryAsUser<T extends QueryRow>(
  actor: AuthenticatedUserContext,
  text: string,
  values: unknown[] = []
): Promise<T[]> {
  return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
    const result = await db.query<T>(text, values);
    return result.rows;
  });
}

async function getStaffMap(actor: AuthenticatedUserContext): Promise<Map<string, string>> {
  const rows = await queryAsUser<{ profile_id: string; full_name: string }>(
    actor,
    `SELECT profile_id, full_name FROM public.v_staff_directory`
  );
  return new Map(rows.map((row) => [row.profile_id, row.full_name]));
}

export const TransactionsReadService = {
  async listBookings(actor: AuthenticatedUserContext): Promise<BookingListItemDto[]> {
    const [rows, staffMap] = await Promise.all([
      queryAsUser<{
        id: string;
        reference_number: string;
        lead_id: string;
        lead_full_name: string | null;
        lead_phone: string | null;
        unit_id: string;
        unit_code: string | null;
        block_number: string | null;
        project_name: string | null;
        current_sales_id: string;
        team_code: string | null;
        payment_method: string;
        agreed_final_price: number | string;
        booking_fee_amount: number | string;
        status: string;
        booked_at: string;
        expires_at: string;
        has_pending_verification_payment: boolean;
      }>(
        actor,
        `SELECT b.id, b.reference_number, b.lead_id,
                l.full_name AS lead_full_name, l.phone AS lead_phone,
                b.unit_id, u.unit_code, u.block_number,
                pp.name AS project_name, b.current_sales_id,
                t.code AS team_code, b.payment_method,
                b.agreed_final_price, b.booking_fee_amount, b.status,
                b.booked_at, b.expires_at,
                EXISTS (
                  SELECT 1 FROM public.payment_records pr
                  WHERE pr.booking_id = b.id
                    AND pr.verification_status = 'PENDING_VERIFICATION'
                ) AS has_pending_verification_payment
         FROM public.bookings b
         LEFT JOIN public.leads l ON l.id = b.lead_id
         LEFT JOIN public.units u ON u.id = b.unit_id
         LEFT JOIN public.property_projects pp ON pp.id = u.project_id
         LEFT JOIN public.teams t ON t.id = b.team_id
         ORDER BY b.booked_at DESC`
      ),
      getStaffMap(actor),
    ]);

    return rows.map((row) => ({
      id: row.id,
      referenceNumber: row.reference_number,
      leadId: row.lead_id,
      leadFullName: row.lead_full_name ?? 'Konsumen FIM',
      leadPhone: row.lead_phone ?? '-',
      unitId: row.unit_id,
      unitCode: row.unit_code ?? '-',
      blockNumber: row.block_number ?? '-',
      projectName: row.project_name ?? 'Proyek FIM',
      salesName: staffMap.get(row.current_sales_id) ?? 'Sales FIM',
      teamCode: row.team_code ?? '-',
      paymentMethod: row.payment_method as PaymentMethod,
      agreedFinalPrice: Number(row.agreed_final_price),
      bookingFeeAmount: Number(row.booking_fee_amount),
      status: row.status as BookingStatus,
      bookedAt: row.booked_at,
      expiresAt: row.expires_at,
      hasPendingVerificationPayment: row.has_pending_verification_payment,
    }));
  },

  async getPaymentsWorkspace(actor: AuthenticatedUserContext): Promise<{
    records: PaymentsWorkspaceRecordDto[];
    schedules: PaymentsWorkspaceScheduleDto[];
    refunds: PaymentsWorkspaceRefundDto[];
  }> {
    const [recordRows, scheduleRows, refundRows, staffMap] = await Promise.all([
      queryAsUser<{
        id: string;
        reference_number: string;
        booking_id: string;
        payment_schedule_id: string;
        submitted_by_sales_id: string;
        paid_amount: number | string;
        payment_date: string;
        payment_channel: string;
        proof_file_path: string;
        proof_file_name: string;
        replaces_payment_id: string | null;
        verification_status: string;
        submitted_at: string;
        verified_by_admin_id: string | null;
        verified_at: string | null;
        verification_notes: string | null;
        sales_notes: string | null;
        schedule_title: string | null;
        schedule_type: string | null;
        schedule_amount: number | string | null;
        schedule_remaining_amount: number | string | null;
        booking_reference: string | null;
        booking_status: string | null;
        booking_expires_at: string | null;
        payment_method: string | null;
        prospect_name: string | null;
        unit_code: string | null;
        project_name: string | null;
      }>(
        actor,
        `SELECT pr.id, pr.reference_number, pr.booking_id, pr.payment_schedule_id,
                pr.submitted_by_sales_id, pr.paid_amount, pr.payment_date,
                pr.payment_channel, pr.proof_file_path, pr.proof_file_name,
                pr.replaces_payment_id, pr.verification_status, pr.submitted_at,
                pr.verified_by_admin_id, pr.verified_at, pr.verification_notes,
                pr.sales_notes, ps.title AS schedule_title,
                ps.schedule_type, ps.scheduled_amount AS schedule_amount,
                ps.remaining_amount AS schedule_remaining_amount,
                b.reference_number AS booking_reference, b.status AS booking_status,
                b.expires_at AS booking_expires_at, b.payment_method,
                l.full_name AS prospect_name, u.unit_code, pp.name AS project_name
         FROM public.payment_records pr
         LEFT JOIN public.payment_schedules ps ON ps.id = pr.payment_schedule_id
         LEFT JOIN public.bookings b ON b.id = pr.booking_id
         LEFT JOIN public.leads l ON l.id = b.lead_id
         LEFT JOIN public.units u ON u.id = b.unit_id
         LEFT JOIN public.property_projects pp ON pp.id = u.project_id
         ORDER BY pr.submitted_at DESC`
      ),
      queryAsUser<{
        id: string;
        booking_id: string;
        schedule_type: string;
        installment_number: number | string;
        title: string;
        scheduled_amount: number | string;
        verified_paid_amount: number | string;
        remaining_amount: number | string;
        due_date: string;
        status: string;
        booking_reference: string | null;
        booking_status: string | null;
        prospect_name: string | null;
        unit_code: string | null;
        project_name: string | null;
      }>(
        actor,
        `SELECT ps.id, ps.booking_id, ps.schedule_type, ps.installment_number,
                ps.title, ps.scheduled_amount, ps.verified_paid_amount,
                ps.remaining_amount, ps.due_date, ps.status,
                b.reference_number AS booking_reference, b.status AS booking_status,
                l.full_name AS prospect_name, u.unit_code, pp.name AS project_name
         FROM public.payment_schedules ps
         LEFT JOIN public.bookings b ON b.id = ps.booking_id
         LEFT JOIN public.leads l ON l.id = b.lead_id
         LEFT JOIN public.units u ON u.id = b.unit_id
         LEFT JOIN public.property_projects pp ON pp.id = u.project_id
         WHERE ps.status <> 'CANCELLED'
         ORDER BY ps.due_date ASC`
      ),
      queryAsUser<{
        id: string;
        reference_number: string;
        booking_id: string;
        refund_amount: number | string;
        refund_date: string | null;
        refund_method: string;
        proof_file_path: string | null;
        status: string;
        processed_by_admin_id: string | null;
        notes: string | null;
        created_at: string;
        booking_reference: string | null;
        prospect_name: string | null;
        unit_code: string | null;
      }>(
        actor,
        `SELECT rf.id, rf.reference_number, rf.booking_id, rf.refund_amount,
                rf.refund_date, rf.refund_method, rf.proof_file_path, rf.status,
                rf.processed_by_admin_id, rf.notes, rf.created_at,
                b.reference_number AS booking_reference, l.full_name AS prospect_name,
                u.unit_code
         FROM public.refund_transactions rf
         LEFT JOIN public.bookings b ON b.id = rf.booking_id
         LEFT JOIN public.leads l ON l.id = b.lead_id
         LEFT JOIN public.units u ON u.id = b.unit_id
         ORDER BY rf.created_at DESC`
      ),
      getStaffMap(actor),
    ]);

    const recordRefById = new Map(recordRows.map((row) => [row.id, row.reference_number]));
    const records: PaymentsWorkspaceRecordDto[] = recordRows.map((row) => ({
      id: row.id,
      referenceNumber: row.reference_number,
      bookingId: row.booking_id,
      bookingReference: row.booking_reference ?? '-',
      bookingStatus: (row.booking_status ?? 'PENDING_FEE') as BookingStatus,
      bookingExpiresAt: row.booking_expires_at ?? row.submitted_at,
      paymentMethod: (row.payment_method ?? 'KPR') as PaymentMethod,
      prospectName: row.prospect_name ?? 'Konsumen FIM',
      unitCode: row.unit_code ?? '-',
      projectName: row.project_name ?? 'Proyek FIM',
      scheduleId: row.payment_schedule_id,
      scheduleTitle: row.schedule_title ?? 'Termin Pembayaran',
      scheduleType: (row.schedule_type ?? 'BOOKING_FEE') as ScheduleType,
      scheduledAmount: Number(row.schedule_amount ?? row.paid_amount),
      scheduleRemainingAmount: Number(row.schedule_remaining_amount ?? 0),
      paidAmount: Number(row.paid_amount),
      paymentDate: row.payment_date,
      paymentChannel: row.payment_channel,
      proofFilePath: row.proof_file_path,
      proofFileName: row.proof_file_name,
      replacesPaymentRef: row.replaces_payment_id
        ? (recordRefById.get(row.replaces_payment_id) ?? 'Bukti Sebelumnya')
        : null,
      verificationStatus: row.verification_status as PaymentVerificationStatus,
      submittedAt: row.submitted_at,
      submittedByName: staffMap.get(row.submitted_by_sales_id) ?? 'Sales FIM',
      salesNotes: row.sales_notes,
      verifiedByName: row.verified_by_admin_id
        ? (staffMap.get(row.verified_by_admin_id) ?? 'Admin FIM')
        : null,
      verifiedAt: row.verified_at,
      verificationNotes: row.verification_notes,
    }));

    const schedules: PaymentsWorkspaceScheduleDto[] = scheduleRows.map((row) => ({
      id: row.id,
      bookingId: row.booking_id,
      bookingReference: row.booking_reference ?? '-',
      bookingStatus: (row.booking_status ?? 'PENDING_FEE') as BookingStatus,
      prospectName: row.prospect_name ?? 'Konsumen FIM',
      unitCode: row.unit_code ?? '-',
      projectName: row.project_name ?? 'Proyek FIM',
      scheduleType: row.schedule_type as ScheduleType,
      installmentNumber: Number(row.installment_number),
      title: row.title,
      scheduledAmount: Number(row.scheduled_amount),
      verifiedPaidAmount: Number(row.verified_paid_amount),
      remainingAmount: Number(row.remaining_amount),
      dueDate: row.due_date,
      status: row.status as ScheduleStatus,
    }));

    const refunds: PaymentsWorkspaceRefundDto[] = refundRows.map((row) => ({
      id: row.id,
      referenceNumber: row.reference_number,
      bookingId: row.booking_id,
      bookingReference: row.booking_reference ?? '-',
      prospectName: row.prospect_name ?? 'Konsumen FIM',
      unitCode: row.unit_code ?? '-',
      refundAmount: Number(row.refund_amount),
      refundDate: row.refund_date,
      refundMethod: row.refund_method,
      proofFilePath: row.proof_file_path,
      status: row.status as RefundStatus,
      processedByName: row.processed_by_admin_id
        ? (staffMap.get(row.processed_by_admin_id) ?? 'Admin FIM')
        : 'Admin FIM',
      notes: row.notes,
      createdAt: row.created_at,
    }));

    const pendingRecords = records
      .filter((record) => record.verificationStatus === 'PENDING_VERIFICATION')
      .sort((a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime());
    const completedRecords = records
      .filter((record) => record.verificationStatus !== 'PENDING_VERIFICATION')
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

    return { records: [...pendingRecords, ...completedRecords], schedules, refunds };
  },

  async listDeals(actor: AuthenticatedUserContext): Promise<DealListItemDto[]> {
    const [dealRows, historyRows, staffMap] = await Promise.all([
      queryAsUser<{
        id: string;
        reference_number: string;
        booking_id: string;
        lead_id: string;
        unit_id: string;
        team_id: string;
        current_sales_id: string;
        payment_method: string;
        final_deal_value: number | string;
        sales_outcome_status: string;
        contract_status: string;
        payment_settlement_status: string;
        contract_document_number: string | null;
        contract_file_path: string | null;
        contract_verification_status: string;
        contract_verification_notes: string | null;
        contract_signed_at: string | null;
        fully_settled_at: string | null;
        booking_reference: string | null;
        booking_status: string | null;
        lead_full_name: string | null;
        unit_code: string | null;
        unit_status: string | null;
        project_name: string | null;
        team_code: string | null;
        kpr_application_id: string | null;
        kpr_application_status: string | null;
        kpr_current_stage: string | null;
        kpr_disbursement_status: string | null;
      }>(
        actor,
        `SELECT d.id, d.reference_number, d.booking_id, d.lead_id, d.unit_id,
                d.team_id, d.current_sales_id, d.payment_method, d.final_deal_value,
                d.sales_outcome_status, d.contract_status, d.payment_settlement_status,
                d.contract_document_number, d.contract_file_path,
                d.contract_verification_status, d.contract_verification_notes,
                d.contract_signed_at,
                d.fully_settled_at, b.reference_number AS booking_reference,
                b.status AS booking_status, l.full_name AS lead_full_name,
                u.unit_code, u.status AS unit_status, pp.name AS project_name,
                t.code AS team_code, k.id AS kpr_application_id,
                k.application_status AS kpr_application_status,
                k.current_stage AS kpr_current_stage,
                k.disbursement_status AS kpr_disbursement_status
         FROM public.deals d
         LEFT JOIN public.bookings b ON b.id = d.booking_id
         LEFT JOIN public.leads l ON l.id = d.lead_id
         LEFT JOIN public.units u ON u.id = d.unit_id
         LEFT JOIN public.property_projects pp ON pp.id = u.project_id
         LEFT JOIN public.teams t ON t.id = d.team_id
         LEFT JOIN public.kpr_applications k ON k.booking_id = d.booking_id
         ORDER BY d.created_at DESC`
      ),
      queryAsUser<{
        id: string;
        deal_id: string;
        changed_dimension: string;
        old_status: string | null;
        new_status: string;
        reason: string | null;
        changed_by: string | null;
        changed_at: string;
      }>(
        actor,
        `SELECT id, deal_id, changed_dimension, old_status, new_status,
                reason, changed_by, changed_at
         FROM public.deal_status_histories
         ORDER BY changed_at DESC`
      ),
      getStaffMap(actor),
    ]);

    const historiesByDealId = new Map<string, DealHistoryItemDto[]>();
    for (const row of historyRows) {
      const history = historiesByDealId.get(row.deal_id) ?? [];
      history.push({
        id: row.id,
        changedDimension: row.changed_dimension,
        oldStatus: row.old_status ?? '-',
        newStatus: row.new_status,
        reason: row.reason,
        changedByName: row.changed_by ? (staffMap.get(row.changed_by) ?? 'Admin FIM') : 'Sistem',
        changedAt: row.changed_at,
      });
      historiesByDealId.set(row.deal_id, history);
    }

    return dealRows.map((row) => ({
      id: row.id,
      referenceNumber: row.reference_number,
      bookingId: row.booking_id,
      bookingReferenceNumber: row.booking_reference ?? '-',
      bookingStatus: (row.booking_status ?? 'ACTIVE') as BookingStatus,
      leadId: row.lead_id,
      leadFullName: row.lead_full_name ?? 'Konsumen FIM',
      unitCode: row.unit_code ?? '-',
      unitStatus: (row.unit_status ?? 'BOOKED') as UnitStatus,
      projectName: row.project_name ?? 'Proyek FIM',
      salesName: staffMap.get(row.current_sales_id) ?? 'Sales FIM',
      teamCode: row.team_code ?? '-',
      paymentMethod: row.payment_method as PaymentMethod,
      finalDealValue: Number(row.final_deal_value),
      salesOutcomeStatus: row.sales_outcome_status as DealSalesOutcome,
      contractStatus: row.contract_status as DealContractStatus,
      paymentSettlementStatus: row.payment_settlement_status as DealSettlementStatus,
      contractDocumentNumber: row.contract_document_number,
      contractFilePath: row.contract_file_path,
      contractVerificationStatus: row.contract_verification_status as DealListItemDto['contractVerificationStatus'],
      contractVerificationNotes: row.contract_verification_notes,
      contractSignedAt: row.contract_signed_at,
      fullySettledAt: row.fully_settled_at,
      kprApplicationId: row.kpr_application_id,
      kprApplicationStatus: row.kpr_application_status as KprApplicationStatus | null,
      kprCurrentStage: row.kpr_current_stage as KprStage | null,
      kprDisbursementStatus: row.kpr_disbursement_status as KprDisbursementStatus | null,
      histories: historiesByDealId.get(row.id) ?? [],
    }));
  },

  async listKpr(actor: AuthenticatedUserContext): Promise<KprWorkspaceItemDto[]> {
    const [rows, staffMap] = await Promise.all([
      queryAsUser<{
        id: string;
        reference_number: string;
        booking_id: string;
        current_sales_id: string;
        bank_name: string;
        tenor_years: number | string;
        requested_loan_amount: number | string;
        approved_loan_amount: number | string | null;
        current_stage: string;
        application_status: string;
        disbursement_status: string;
        primary_disbursed_amount: number | string | null;
        subsequent_disbursed_amount: number | string | null;
        remaining_undisbursed_amount: number | string | null;
        booking_reference: string | null;
        lead_id: string | null;
        lead_full_name: string | null;
        unit_code: string | null;
        unit_status: string | null;
        project_name: string | null;
        team_code: string | null;
        team_name: string | null;
        mandatory_docs_total: string;
        mandatory_docs_verified: string;
      }>(
        actor,
        `SELECT k.id, k.reference_number, k.booking_id, k.current_sales_id,
                k.bank_name, k.tenor_years, k.requested_loan_amount,
                k.approved_loan_amount, k.current_stage, k.application_status,
                k.disbursement_status, k.primary_disbursed_amount,
                k.subsequent_disbursed_amount, k.remaining_undisbursed_amount,
                b.reference_number AS booking_reference, l.id AS lead_id,
                l.full_name AS lead_full_name, u.unit_code,
                u.status AS unit_status, pp.name AS project_name,
                t.code AS team_code, t.name AS team_name,
                COUNT(d.id) FILTER (WHERE d.is_mandatory) AS mandatory_docs_total,
                COUNT(d.id) FILTER (WHERE d.is_mandatory AND d.status = 'VERIFIED')
                  AS mandatory_docs_verified
         FROM public.kpr_applications k
         INNER JOIN public.bookings b ON b.id = k.booking_id
         INNER JOIN public.leads l ON l.id = b.lead_id
         INNER JOIN public.units u ON u.id = b.unit_id
         INNER JOIN public.property_projects pp ON pp.id = u.project_id
         LEFT JOIN public.teams t ON t.id = k.team_id
         LEFT JOIN public.kpr_documents d ON d.kpr_application_id = k.id
         GROUP BY k.id, b.reference_number, l.id, l.full_name, u.unit_code,
                  u.status, pp.name, t.code, t.name
         ORDER BY k.created_at DESC`
      ),
      getStaffMap(actor),
    ]);

    return rows.map((row) => ({
      id: row.id,
      referenceNumber: row.reference_number,
      bookingId: row.booking_id,
      bookingReferenceNumber: row.booking_reference ?? '-',
      leadId: row.lead_id ?? '',
      leadFullName: row.lead_full_name ?? 'Konsumen FIM',
      unitCode: row.unit_code ?? '-',
      unitStatus: (row.unit_status ?? 'BOOKED') as UnitStatus,
      projectName: row.project_name ?? 'Proyek FIM',
      teamCode: row.team_code ?? '-',
      teamName: row.team_name ?? '-',
      salesName: staffMap.get(row.current_sales_id) ?? 'Sales FIM',
      bankName: row.bank_name,
      tenorYears: Number(row.tenor_years),
      requestedLoanAmount: Number(row.requested_loan_amount),
      approvedLoanAmount: row.approved_loan_amount === null ? null : Number(row.approved_loan_amount),
      currentStage: row.current_stage as KprStage,
      applicationStatus: row.application_status as KprApplicationStatus,
      disbursementStatus: row.disbursement_status as KprDisbursementStatus,
      primaryDisbursedAmount: Number(row.primary_disbursed_amount ?? 0),
      subsequentDisbursedAmount: Number(row.subsequent_disbursed_amount ?? 0),
      remainingUndisbursedAmount: Number(row.remaining_undisbursed_amount ?? 0),
      mandatoryDocsVerified: Number(row.mandatory_docs_verified),
      mandatoryDocsTotal: Number(row.mandatory_docs_total),
    }));
  },

  async getBookingDetail(
    actor: AuthenticatedUserContext,
    bookingId: string
  ): Promise<{
    booking: BookingDetailDto;
    schedules: BookingScheduleDto[];
    payments: BookingPaymentRecordDto[];
    extensions: BookingExtensionDto[];
    refunds: BookingRefundDto[];
    kprApplication: BookingKprSummaryDto | null;
    deal: BookingDealSummaryDto | null;
  } | null> {
    const [bookingRows, extensionRows, scheduleRows, paymentRows, refundRows, kprRows, dealRows, staffMap] =
      await Promise.all([
        queryAsUser<{
          id: string;
          reference_number: string;
          lead_id: string;
          lead_full_name: string | null;
          lead_phone: string | null;
          lead_email: string | null;
          unit_id: string;
          unit_code: string | null;
          block_number: string | null;
          unit_catalog_price: number | string | null;
          unit_status: string | null;
          project_name: string | null;
          property_type_name: string | null;
          current_sales_id: string;
          team_code: string | null;
          team_name: string | null;
          payment_method: string;
          promo_code: string | null;
          promo_name: string | null;
          catalog_price_snapshot: number | string;
          promo_discount_snapshot: number | string;
          agreed_final_price: number | string;
          booking_fee_amount: number | string;
          is_booking_fee_part_of_dp: boolean;
          agreed_dp_total_amount: number | string;
          status: string;
          booked_at: string;
          expires_at: string;
          confirmed_at: string | null;
          cancelled_at: string | null;
          cancellation_reason: string | null;
          refund_policy_type: string | null;
          agreed_refund_amount: number | string | null;
          forfeited_retained_amount: number | string | null;
          notes: string | null;
        }>(
          actor,
          `SELECT b.id, b.reference_number, b.lead_id,
                  l.full_name AS lead_full_name, l.phone AS lead_phone, l.email AS lead_email,
                  b.unit_id, u.unit_code, u.block_number, u.catalog_price AS unit_catalog_price,
                  u.status AS unit_status, pp.name AS project_name, pt.name AS property_type_name,
                  b.current_sales_id, t.code AS team_code, t.name AS team_name,
                  b.payment_method, promo.code AS promo_code, promo.name AS promo_name,
                  b.catalog_price_snapshot, b.promo_discount_snapshot, b.agreed_final_price,
                  b.booking_fee_amount, b.is_booking_fee_part_of_dp, b.agreed_dp_total_amount,
                  b.status, b.booked_at, b.expires_at, b.confirmed_at, b.cancelled_at,
                  b.cancellation_reason, b.refund_policy_type, b.agreed_refund_amount,
                  b.forfeited_retained_amount, b.notes
           FROM public.bookings b
           LEFT JOIN public.leads l ON l.id = b.lead_id
           LEFT JOIN public.units u ON u.id = b.unit_id
           LEFT JOIN public.property_projects pp ON pp.id = u.project_id
           LEFT JOIN public.property_types pt ON pt.id = u.property_type_id
           LEFT JOIN public.promotions promo ON promo.id = b.promo_id
           LEFT JOIN public.teams t ON t.id = b.team_id
           WHERE b.id = $1`,
          [bookingId]
        ),
        queryAsUser<{
          id: string;
          old_expires_at: string;
          new_expires_at: string;
          reason: string;
          extended_by: string;
          created_at: string;
        }>(
          actor,
          `SELECT id, old_expires_at, new_expires_at, reason, extended_by, created_at
           FROM public.booking_extensions WHERE booking_id = $1 ORDER BY created_at DESC`,
          [bookingId]
        ),
        queryAsUser<{
          id: string;
          schedule_type: string;
          installment_number: number | string;
          title: string;
          scheduled_amount: number | string;
          verified_paid_amount: number | string;
          remaining_amount: number | string;
          due_date: string;
          status: string;
          paid_at: string | null;
        }>(
          actor,
          `SELECT id, schedule_type, installment_number, title, scheduled_amount,
                  verified_paid_amount, remaining_amount, due_date, status, paid_at
           FROM public.payment_schedules
           WHERE booking_id = $1 ORDER BY installment_number ASC, due_date ASC`,
          [bookingId]
        ),
        queryAsUser<{
          id: string;
          reference_number: string;
          payment_schedule_id: string;
          submitted_by_sales_id: string;
          paid_amount: number | string;
          payment_date: string;
          payment_channel: string;
          proof_file_path: string;
          proof_file_name: string;
          replaces_payment_id: string | null;
          verification_status: string;
          submitted_at: string;
          verified_by_admin_id: string | null;
          verified_at: string | null;
          verification_notes: string | null;
          sales_notes: string | null;
        }>(
          actor,
          `SELECT id, reference_number, payment_schedule_id, submitted_by_sales_id,
                  paid_amount, payment_date, payment_channel, proof_file_path,
                  proof_file_name, replaces_payment_id, verification_status,
                  submitted_at, verified_by_admin_id, verified_at, verification_notes,
                  sales_notes
           FROM public.payment_records
           WHERE booking_id = $1 ORDER BY submitted_at DESC`,
          [bookingId]
        ),
        queryAsUser<{
          id: string;
          reference_number: string;
          refund_amount: number | string;
          refund_date: string | null;
          refund_method: string;
          proof_file_path: string | null;
          status: string;
          processed_by_admin_id: string | null;
          notes: string | null;
          created_at: string;
        }>(
          actor,
          `SELECT id, reference_number, refund_amount, refund_date, refund_method,
                  proof_file_path, status, processed_by_admin_id, notes, created_at
           FROM public.refund_transactions
           WHERE booking_id = $1 ORDER BY created_at DESC`,
          [bookingId]
        ),
        queryAsUser<{
          id: string;
          reference_number: string;
          bank_name: string;
          tenor_years: number | string;
          requested_loan_amount: number | string;
          approved_loan_amount: number | string | null;
          current_stage: string;
          application_status: string;
        }>(
          actor,
          `SELECT id, reference_number, bank_name, tenor_years, requested_loan_amount,
                  approved_loan_amount, current_stage, application_status
           FROM public.kpr_applications WHERE booking_id = $1 LIMIT 1`,
          [bookingId]
        ),
        queryAsUser<{
          id: string;
          reference_number: string;
          sales_outcome_status: string;
          contract_status: string;
          payment_settlement_status: string;
        }>(
          actor,
          `SELECT id, reference_number, sales_outcome_status, contract_status,
                  payment_settlement_status
           FROM public.deals WHERE booking_id = $1 LIMIT 1`,
          [bookingId]
        ),
        getStaffMap(actor),
      ]);

    const row = bookingRows[0];
    if (!row) return null;

    const booking: BookingDetailDto = {
      id: row.id,
      referenceNumber: row.reference_number,
      leadId: row.lead_id,
      leadFullName: row.lead_full_name ?? 'Konsumen FIM',
      leadPhone: row.lead_phone ?? '-',
      leadEmail: row.lead_email,
      unitId: row.unit_id,
      unitCode: row.unit_code ?? '-',
      blockNumber: row.block_number ?? '-',
      unitStatus: row.unit_status ?? 'HELD',
      unitCurrentCatalogPrice: Number(row.unit_catalog_price ?? row.catalog_price_snapshot),
      projectName: row.project_name ?? 'Proyek FIM',
      propertyTypeName: row.property_type_name ?? '-',
      salesName: staffMap.get(row.current_sales_id) ?? 'Sales FIM',
      teamCode: row.team_code ?? '-',
      teamName: row.team_name ?? '-',
      paymentMethod: row.payment_method as PaymentMethod,
      promoLabel: row.promo_code ? `${row.promo_code} — ${row.promo_name ?? ''}` : null,
      catalogPriceSnapshot: Number(row.catalog_price_snapshot),
      promoDiscountSnapshot: Number(row.promo_discount_snapshot),
      agreedFinalPrice: Number(row.agreed_final_price),
      bookingFeeAmount: Number(row.booking_fee_amount),
      isBookingFeePartOfDp: row.is_booking_fee_part_of_dp,
      agreedDpTotalAmount: Number(row.agreed_dp_total_amount),
      status: row.status as BookingStatusType,
      bookedAt: row.booked_at,
      expiresAt: row.expires_at,
      confirmedAt: row.confirmed_at,
      cancelledAt: row.cancelled_at,
      cancellationReason: row.cancellation_reason,
      refundPolicyType: row.refund_policy_type as RefundPolicy | null,
      agreedRefundAmount: Number(row.agreed_refund_amount ?? 0),
      forfeitedRetainedAmount: Number(row.forfeited_retained_amount ?? 0),
      notes: row.notes,
    };

    const schedules: BookingScheduleDto[] = scheduleRows.map((schedule) => ({
      id: schedule.id,
      scheduleType: schedule.schedule_type as ScheduleType,
      installmentNumber: Number(schedule.installment_number),
      title: schedule.title,
      scheduledAmount: Number(schedule.scheduled_amount),
      verifiedPaidAmount: Number(schedule.verified_paid_amount),
      remainingAmount: Number(schedule.remaining_amount),
      dueDate: schedule.due_date,
      status: schedule.status as ScheduleStatus,
      paidAt: schedule.paid_at,
    }));

    const scheduleById = new Map(schedules.map((schedule) => [schedule.id, schedule]));
    const paymentRefById = new Map(paymentRows.map((payment) => [payment.id, payment.reference_number]));
    const replacedByMap = new Map<string, { ref: string; hasActiveOrVerified: boolean }>();
    for (const payment of paymentRows) {
      if (payment.replaces_payment_id) {
        const existing = replacedByMap.get(payment.replaces_payment_id);
        replacedByMap.set(payment.replaces_payment_id, {
          ref: existing?.ref ?? payment.reference_number,
          hasActiveOrVerified:
            Boolean(existing?.hasActiveOrVerified) ||
            payment.verification_status === 'PENDING_VERIFICATION' ||
            payment.verification_status === 'VERIFIED',
        });
      }
    }

    const payments: BookingPaymentRecordDto[] = paymentRows.map((payment) => {
      const schedule = scheduleById.get(payment.payment_schedule_id);
      const replacementInfo = replacedByMap.get(payment.id);
      return {
        id: payment.id,
        referenceNumber: payment.reference_number,
        paymentScheduleId: payment.payment_schedule_id,
        scheduleTitle: schedule?.title ?? 'Jadwal Pembayaran',
        scheduleType: schedule?.scheduleType ?? 'BOOKING_FEE',
        scheduledAmount: schedule?.scheduledAmount ?? Number(payment.paid_amount),
        scheduleRemainingAmount: schedule?.remainingAmount ?? 0,
        scheduleStatus: schedule?.status ?? 'UNPAID',
        paidAmount: Number(payment.paid_amount),
        paymentDate: payment.payment_date,
        paymentChannel: payment.payment_channel,
        proofFilePath: payment.proof_file_path,
        proofFileName: payment.proof_file_name,
        replacesPaymentId: payment.replaces_payment_id,
        replacesPaymentRef: payment.replaces_payment_id
          ? (paymentRefById.get(payment.replaces_payment_id) ?? 'Bukti Sebelumnya')
          : null,
        replacedByRef: replacementInfo?.ref ?? null,
        hasActiveOrVerifiedReplacement: Boolean(replacementInfo?.hasActiveOrVerified),
        verificationStatus: payment.verification_status as PaymentVerificationStatus,
        submittedAt: payment.submitted_at,
        submittedByName: staffMap.get(payment.submitted_by_sales_id) ?? 'Sales FIM',
        salesNotes: payment.sales_notes,
        verifiedByName: payment.verified_by_admin_id
          ? (staffMap.get(payment.verified_by_admin_id) ?? 'Admin FIM')
          : null,
        verifiedAt: payment.verified_at,
        verificationNotes: payment.verification_notes,
      };
    });

    const extensions: BookingExtensionDto[] = extensionRows.map((extension) => ({
      id: extension.id,
      oldExpiresAt: extension.old_expires_at,
      newExpiresAt: extension.new_expires_at,
      reason: extension.reason,
      extendedByName: staffMap.get(extension.extended_by) ?? 'Admin FIM',
      createdAt: extension.created_at,
    }));

    const refunds: BookingRefundDto[] = refundRows.map((refund) => ({
      id: refund.id,
      referenceNumber: refund.reference_number,
      refundAmount: Number(refund.refund_amount),
      refundDate: refund.refund_date,
      refundMethod: refund.refund_method,
      proofFilePath: refund.proof_file_path,
      status: refund.status as RefundStatus,
      processedByName: refund.processed_by_admin_id
        ? (staffMap.get(refund.processed_by_admin_id) ?? 'Admin FIM')
        : 'Admin FIM',
      notes: refund.notes,
      createdAt: refund.created_at,
    }));

    const kpr = kprRows[0];
    const kprApplication: BookingKprSummaryDto | null = kpr
      ? {
          id: kpr.id,
          referenceNumber: kpr.reference_number,
          bankName: kpr.bank_name,
          tenorYears: Number(kpr.tenor_years),
          requestedLoanAmount: Number(kpr.requested_loan_amount),
          approvedLoanAmount: kpr.approved_loan_amount === null ? null : Number(kpr.approved_loan_amount),
          currentStage: kpr.current_stage as KprStage,
          applicationStatus: kpr.application_status,
        }
      : null;

    const dealRow = dealRows[0];
    const deal: BookingDealSummaryDto | null = dealRow
      ? {
          id: dealRow.id,
          dealNumber: dealRow.reference_number,
          salesOutcomeStatus: dealRow.sales_outcome_status as DealSalesOutcome,
          contractStatus: dealRow.contract_status as DealContractStatus,
          settlementStatus: dealRow.payment_settlement_status as DealSettlementStatus,
        }
      : null;

    return { booking, schedules, payments, extensions, refunds, kprApplication, deal };
  },

  async getKprDetail(
    actor: AuthenticatedUserContext,
    kprId: string
  ): Promise<{
    kpr: KprDetailDto;
    topupSchedule: KprTopupDpScheduleDto | null;
    documents: KprDocumentItemDto[];
    stageHistories: KprStageHistoryItemDto[];
    disbursements: KprDisbursementItemDto[];
    tasks: KprTaskItemDto[];
  } | null> {
    const [kprRows, topupRows, documentRows, historyRows, disbursementRows, taskRows, staffMap] =
      await Promise.all([
        queryAsUser<{
          id: string;
          reference_number: string;
          booking_id: string;
          current_sales_id: string;
          bank_name: string;
          requested_loan_amount: number | string;
          tenor_years: number | string;
          current_stage: string;
          application_status: string;
          submitted_to_bank_at: string | null;
          approved_at: string | null;
          sp3k_reference_number: string | null;
          approved_loan_amount: number | string | null;
          rejected_at: string | null;
          rejection_reason: string | null;
          cancelled_at: string | null;
          cancellation_reason: string | null;
          akad_scheduled_at: string | null;
          akad_location: string | null;
          notary_name: string | null;
          akad_completed_at: string | null;
          akad_deed_number: string | null;
          disbursement_status: string;
          primary_disbursed_amount: number | string | null;
          subsequent_disbursed_amount: number | string | null;
          remaining_undisbursed_amount: number | string | null;
          first_disbursed_at: string | null;
          fully_disbursed_at: string | null;
          notes: string | null;
          booking_reference: string | null;
          booking_status: string | null;
          lead_id: string | null;
          lead_full_name: string | null;
          lead_phone: string | null;
          unit_id: string | null;
          unit_code: string | null;
          block_number: string | null;
          unit_status: string | null;
          project_name: string | null;
          team_code: string | null;
          team_name: string | null;
        }>(
          actor,
          `SELECT k.id, k.reference_number, k.booking_id, k.current_sales_id,
                  k.bank_name, k.requested_loan_amount, k.tenor_years,
                  k.current_stage, k.application_status, k.submitted_to_bank_at,
                  k.approved_at, k.sp3k_reference_number, k.approved_loan_amount,
                  k.rejected_at, k.rejection_reason, k.cancelled_at,
                  k.cancellation_reason, k.akad_scheduled_at, k.akad_location,
                  k.notary_name, k.akad_completed_at, k.akad_deed_number,
                  k.disbursement_status, k.primary_disbursed_amount,
                  k.subsequent_disbursed_amount, k.remaining_undisbursed_amount,
                  k.first_disbursed_at, k.fully_disbursed_at, k.notes,
                  b.reference_number AS booking_reference, b.status AS booking_status,
                  l.id AS lead_id, l.full_name AS lead_full_name, l.phone AS lead_phone,
                  u.id AS unit_id, u.unit_code, u.block_number, u.status AS unit_status,
                  pp.name AS project_name, t.code AS team_code, t.name AS team_name
           FROM public.kpr_applications k
           INNER JOIN public.bookings b ON b.id = k.booking_id
           INNER JOIN public.leads l ON l.id = b.lead_id
           INNER JOIN public.units u ON u.id = b.unit_id
           INNER JOIN public.property_projects pp ON pp.id = u.project_id
           LEFT JOIN public.teams t ON t.id = k.team_id
           WHERE k.id = $1`,
          [kprId]
        ),
        queryAsUser<{
          id: string;
          title: string;
          scheduled_amount: number | string;
          verified_paid_amount: number | string;
          remaining_amount: number | string;
          due_date: string;
          status: string;
        }>(
          actor,
          `SELECT id, title, scheduled_amount, verified_paid_amount,
                  remaining_amount, due_date, status
           FROM public.payment_schedules
           WHERE booking_id = (SELECT booking_id FROM public.kpr_applications WHERE id = $1)
             AND schedule_type = 'KPR_TOPUP_DP'
           ORDER BY installment_number ASC LIMIT 1`,
          [kprId]
        ),
        queryAsUser<{
          id: string;
          document_name: string;
          is_mandatory: boolean;
          status: string;
          file_path: string | null;
          file_name: string | null;
          uploaded_by: string | null;
          uploaded_at: string | null;
          verified_by: string | null;
          verified_at: string | null;
          verification_notes: string | null;
          document_code: string | null;
        }>(
          actor,
          `SELECT d.id, d.document_name, d.is_mandatory, d.status, d.file_path,
                  d.file_name, d.uploaded_by, d.uploaded_at, d.verified_by,
                  d.verified_at, d.verification_notes, r.document_code
           FROM public.kpr_documents d
           LEFT JOIN public.kpr_bank_requirements r ON r.id = d.bank_requirement_id
           WHERE d.kpr_application_id = $1
           ORDER BY d.is_mandatory DESC, d.document_name ASC`,
          [kprId]
        ),
        queryAsUser<{
          id: string;
          from_stage: string | null;
          to_stage: string;
          notes: string | null;
          changed_by: string | null;
          changed_at: string;
        }>(
          actor,
          `SELECT id, from_stage, to_stage, notes, changed_by, changed_at
           FROM public.kpr_stage_histories
           WHERE kpr_application_id = $1 ORDER BY changed_at DESC`,
          [kprId]
        ),
        queryAsUser<{
          id: string;
          tranche_type: string;
          sequence_number: number | string;
          disbursement_reference: string;
          disbursed_amount: number | string;
          disbursement_date: string;
          proof_file_path: string;
          recorded_by_admin_id: string;
          notes: string | null;
        }>(
          actor,
          `SELECT id, tranche_type, sequence_number, disbursement_reference,
                  disbursed_amount, disbursement_date, proof_file_path,
                  recorded_by_admin_id, notes
           FROM public.kpr_disbursements
           WHERE kpr_application_id = $1 ORDER BY sequence_number ASC`,
          [kprId]
        ),
        queryAsUser<{
          id: string;
          title: string;
          description: string | null;
          due_at: string;
          priority: string;
          status: string;
          assigned_sales_id: string;
        }>(
          actor,
          `SELECT id, title, description, due_at, priority, status, assigned_sales_id
           FROM public.follow_up_tasks
           WHERE related_kpr_application_id = $1 ORDER BY due_at ASC`,
          [kprId]
        ),
        getStaffMap(actor),
      ]);

    const row = kprRows[0];
    if (!row) return null;

    const kpr: KprDetailDto = {
      id: row.id,
      referenceNumber: row.reference_number,
      bookingId: row.booking_id,
      bookingReferenceNumber: row.booking_reference ?? '-',
      bookingStatus: (row.booking_status ?? 'ACTIVE') as BookingStatus,
      leadId: row.lead_id ?? '',
      leadFullName: row.lead_full_name ?? 'Konsumen FIM',
      leadPhone: row.lead_phone ?? '-',
      unitId: row.unit_id ?? '',
      unitCode: row.unit_code ?? '-',
      blockNumber: row.block_number ?? '-',
      unitStatus: (row.unit_status ?? 'BOOKED') as UnitStatus,
      projectName: row.project_name ?? 'Proyek FIM',
      salesName: staffMap.get(row.current_sales_id) ?? 'Sales FIM',
      teamCode: row.team_code ?? '-',
      teamName: row.team_name ?? '-',
      bankName: row.bank_name,
      tenorYears: Number(row.tenor_years),
      requestedLoanAmount: Number(row.requested_loan_amount),
      approvedLoanAmount: row.approved_loan_amount === null ? null : Number(row.approved_loan_amount),
      currentStage: row.current_stage as KprStage,
      applicationStatus: row.application_status as KprApplicationStatus,
      disbursementStatus: row.disbursement_status as KprDisbursementStatus,
      primaryDisbursedAmount: Number(row.primary_disbursed_amount ?? 0),
      subsequentDisbursedAmount: Number(row.subsequent_disbursed_amount ?? 0),
      remainingUndisbursedAmount: Number(row.remaining_undisbursed_amount ?? 0),
      sp3kReferenceNumber: row.sp3k_reference_number,
      submittedToBankAt: row.submitted_to_bank_at,
      approvedAt: row.approved_at,
      rejectedAt: row.rejected_at,
      rejectionReason: row.rejection_reason,
      cancelledAt: row.cancelled_at,
      cancellationReason: row.cancellation_reason,
      akadScheduledAt: row.akad_scheduled_at,
      akadLocation: row.akad_location,
      notaryName: row.notary_name,
      akadCompletedAt: row.akad_completed_at,
      akadDeedNumber: row.akad_deed_number,
      firstDisbursedAt: row.first_disbursed_at,
      fullyDisbursedAt: row.fully_disbursed_at,
      notes: row.notes,
    };

    const topup = topupRows[0];
    const topupSchedule: KprTopupDpScheduleDto | null = topup
      ? {
          id: topup.id,
          title: topup.title,
          scheduledAmount: Number(topup.scheduled_amount),
          verifiedPaidAmount: Number(topup.verified_paid_amount),
          remainingAmount: Number(topup.remaining_amount),
          dueDate: topup.due_date,
          status: topup.status as ScheduleStatus,
        }
      : null;

    const documents: KprDocumentItemDto[] = documentRows.map((document) => ({
      id: document.id,
      documentName: document.document_name,
      documentCode: document.document_code ?? 'DOC',
      isMandatory: document.is_mandatory,
      status: document.status as KprDocStatus,
      filePath: document.file_path,
      fileName: document.file_name,
      uploadedByName: document.uploaded_by
        ? (staffMap.get(document.uploaded_by) ?? 'Staf FIM')
        : null,
      uploadedAt: document.uploaded_at,
      verifiedByName: document.verified_by
        ? (staffMap.get(document.verified_by) ?? 'Admin FIM')
        : null,
      verifiedAt: document.verified_at,
      verificationNotes: document.verification_notes,
    }));

    const stageHistories: KprStageHistoryItemDto[] = historyRows.map((history) => ({
      id: history.id,
      fromStage: history.from_stage as KprStage | null,
      toStage: history.to_stage as KprStage,
      notes: history.notes,
      changedByName: history.changed_by ? (staffMap.get(history.changed_by) ?? 'Staf FIM') : 'Staf FIM',
      changedAt: history.changed_at,
    }));

    const disbursements: KprDisbursementItemDto[] = disbursementRows.map((disbursement) => ({
      id: disbursement.id,
      trancheType: disbursement.tranche_type as DisbursementTranche,
      sequenceNumber: Number(disbursement.sequence_number),
      disbursementReference: disbursement.disbursement_reference,
      disbursedAmount: Number(disbursement.disbursed_amount),
      disbursementDate: disbursement.disbursement_date,
      proofFilePath: disbursement.proof_file_path,
      recordedByName: staffMap.get(disbursement.recorded_by_admin_id) ?? 'Admin FIM',
      notes: disbursement.notes,
    }));

    const tasks: KprTaskItemDto[] = taskRows.map((task) => ({
      id: task.id,
      title: task.title,
      description: task.description,
      dueAt: task.due_at,
      priority: task.priority as TaskPriority,
      status: task.status as TaskStatus,
      assignedSalesName: staffMap.get(task.assigned_sales_id) ?? 'Sales FIM',
    }));

    return { kpr, topupSchedule, documents, stageHistories, disbursements, tasks };
  },
};
