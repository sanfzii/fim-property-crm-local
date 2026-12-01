// Lokasi: src/modules/transactions/transactions.service.ts
// Level Topologis: L6-L9 (Service Layer untuk Modul N, O, P, dan R)

import 'server-only';
import { getDbAdminPool, getDbPool } from '@/lib/db/pool';
import { withDatabaseUser, withSystemTransaction } from '@/lib/db/transaction';
import { getServerEnv } from '@/lib/env/server';
import { AppError, translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { requireAuthContext } from '@/lib/auth/server';
import { assertResourceOwnership } from '@/modules/identity/auth/auth.guards';
import { AuditSink } from '@/modules/shared/audit/audit.sink';
import { NotificationSink } from '@/modules/shared/notifications/notification.sink';
import { PrivateStorageService } from '@/modules/shared/storage/storage.service';
import {
  buildDealContractStoragePath,
  buildKprDisbursementProofStoragePath,
  buildKprDocumentStoragePath,
  buildPaymentProofStoragePath,
  buildRefundProofStoragePath,
} from '@/modules/shared/storage/storage.paths';
import {
  ALLOWED_FILE_EXTENSIONS,
  extractFileExtension,
} from '@/modules/shared/storage/storage.validator';
import type { AuthenticatedUserContext, SystemRole } from '@/types/database.types';
import type { z } from 'zod';
import type {
  advanceKprPreApprovalStageSchema,
  cancelBookingOrDealSchema,
  cancelKprByCustomerSchema,
  completeRefundTransactionSchema,
  createBookingSchema,
  extendBookingExpirySchema,
  generateInstallmentSchedulesSchema,
  recordKprApprovalSchema,
  recordKprDisbursementSchema,
  reviewDealContractSchema,
  submitPaymentRecordSchema,
  transitionDealStatusSchema,
  uploadDealContractSchema,
  uploadKprDocumentSchema,
  verifyKprDocumentSchema,
  verifyPaymentRecordSchema,
} from './transactions.schemas';

function resolveValidatedUploadExtension(file: File | null | undefined): string {
  if (!file || typeof file.name !== 'string' || file.size <= 0) {
    throw new AppError({
      message: 'File dokumen wajib dipilih dan tidak boleh kosong.',
      category: 'VALIDATION_ERROR',
      code: 'FILE_REQUIRED',
      statusCode: 400,
    });
  }

  const ext = extractFileExtension(file.name);
  if (
    !ext ||
    !ALLOWED_FILE_EXTENSIONS.includes(ext as (typeof ALLOWED_FILE_EXTENSIONS)[number])
  ) {
    throw new AppError({
      message: 'Ekstensi file tidak diizinkan. Gunakan format JPG, PNG, WEBP, atau PDF.',
      category: 'VALIDATION_ERROR',
      code: 'INVALID_FILE_EXTENSION',
      statusCode: 400,
    });
  }

  return ext;
}

async function callPostgresRpc<T>(
  roles: SystemRole[],
  functionName: string,
  values: unknown[]
): Promise<T> {
  const actor = await requireAuthContext(roles);
  try {
    return await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      const result = await db.query<{ result: T }>(
        `SELECT public.${functionName}(${values.map((_, index) => `$${index + 1}`).join(', ')}) AS result`,
        values
      );
      const value = result.rows[0]?.result;
      if (value === undefined || value === null) {
        throw new Error('RPC_RETURNED_NO_RESULT');
      }
      return value;
    });
  } catch (error) {
    throw translateDatabaseOrRpcError(error);
  }
}

export const TransactionsService = {
  /**
   * 1. Mengajukan Booking baru melalui RPC Atomik TX-01 (rpc_create_booking).
   */
  async createBookingViaRpc(input: z.infer<typeof createBookingSchema>) {
    return callPostgresRpc<{
      booking_id: string;
      reference_number: string;
      unit_id: string;
      unit_status: string;
      agreed_final_price: number;
      booking_fee_schedule_id: string;
      expires_at: string;
    }>(['ADMIN', 'SUPERVISOR', 'SALES'], 'rpc_create_booking', [
      input.leadId,
      input.unitId,
      input.paymentMethod,
      input.bookingFeeAmount,
      input.promoId ?? null,
      input.isBookingFeePartOfDp,
      input.agreedDpTotalAmount,
      input.notes ?? null,
    ]);
  },

  /**
   * 2. Memperpanjang masa berlaku Booking oleh Admin dengan alasan tercatat (OQ-03).
   *    Memperbarui bookings.expires_at terlebih dahulu dengan optimistic lock sebelum
   *    mencatat ke tabel append-only booking_extensions (beserta compensating restore).
   */
  async extendBookingExpiry(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof extendBookingExpirySchema>
  ) {
    let booking: { id: string; reference_number: string; status: string; expires_at: string };
    let newExpiresAt: string;
    try {
      ({ booking, newExpiresAt } = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const bookingResult = await db.query<typeof booking>(
          `SELECT id, reference_number, status, expires_at
           FROM public.bookings WHERE id = $1`,
          [input.bookingId]
        );
        const currentBooking = bookingResult.rows[0];
        if (!currentBooking) throw new Error('BOOKING_NOT_FOUND');

        if (currentBooking.status !== 'PENDING_FEE') {
      throw new AppError({
        message: `Hanya Booking dengan status PENDING_FEE yang dapat diperpanjang masa berlakunya (status saat ini: ${currentBooking.status}).`,
        category: 'BUSINESS_RULE_ERROR',
        code: 'INVALID_BOOKING_EXTENSION_STATE',
        statusCode: 422,
      });
        }

        const baseTime = Math.max(Date.now(), new Date(currentBooking.expires_at).getTime());
        const nextExpiresAt = new Date(baseTime + input.additionalHours * 3600 * 1000).toISOString();

        const updated = await db.query<{ id: string }>(
          `UPDATE public.bookings
           SET expires_at = $2, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND status = 'PENDING_FEE' AND expires_at = $3
           RETURNING id`,
          [currentBooking.id, nextExpiresAt, currentBooking.expires_at]
        );
        if (!updated.rows[0]) throw new Error('BOOKING_EXTENSION_CONCURRENCY_CONFLICT');

        await db.query(
          `INSERT INTO public.booking_extensions
             (booking_id, old_expires_at, new_expires_at, reason, extended_by)
           VALUES ($1, $2, $3, $4, $5)`,
          [currentBooking.id, currentBooking.expires_at, nextExpiresAt, input.reason, actor.userId]
        );
        return { booking: currentBooking, newExpiresAt: nextExpiresAt };
      }));
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'BOOKING_EXPIRY_EXTENDED',
      entityTable: 'bookings',
      entityId: booking.id,
      oldValues: { expires_at: booking.expires_at },
      newValues: { expires_at: newExpiresAt },
      reason: input.reason,
    });

    return { bookingId: booking.id, newExpiresAt };
  },

  /**
   * 3. Menyusun jadwal cicilan Cash Bertahap (INSTALLMENT 1..N) dengan rekonsiliasi
   *    matematis tepat sama dengan agreed_final_price (BR-06).
   */
  async generateCashBertahapInstallments(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof generateInstallmentSchedulesSchema>
  ) {
    let bookingId = input.bookingId;
    let inserted: Record<string, unknown>[] = [];
    let remainingPrincipal = 0;
    try {
      ({ bookingId, inserted, remainingPrincipal } = await withDatabaseUser(
        getDbPool(),
        actor.userId,
        async (db) => {
          const bookingResult = await db.query<{
            id: string;
            payment_method: string;
            agreed_final_price: number | string;
            booking_fee_amount: number | string;
            is_booking_fee_part_of_dp: boolean;
            agreed_dp_total_amount: number | string;
            status: string;
          }>(
            `SELECT id, payment_method, agreed_final_price, booking_fee_amount,
                    is_booking_fee_part_of_dp, agreed_dp_total_amount, status
             FROM public.bookings WHERE id = $1`,
            [input.bookingId]
          );
          const booking = bookingResult.rows[0];
          if (!booking) throw new Error('BOOKING_NOT_FOUND');
          if (booking.status !== 'ACTIVE') {
            throw new AppError({
              message: `Jadwal cicilan Cash Bertahap hanya dapat disusun saat Booking berstatus ACTIVE (status saat ini: ${booking.status}).`,
              category: 'BUSINESS_RULE_ERROR',
              code: 'INVALID_BOOKING_STATUS_FOR_INSTALLMENTS',
              statusCode: 422,
            });
          }
          if (booking.payment_method !== 'CASH_BERTAHAP') {
            throw new AppError({
              message: 'Pembuatan termin cicilan bertahap hanya berlaku untuk metode CASH_BERTAHAP.',
              category: 'BUSINESS_RULE_ERROR',
              code: 'NOT_CASH_BERTAHAP',
              statusCode: 422,
            });
          }
          const countResult = await db.query<{ count: string }>(
            `SELECT count(*)::text AS count
             FROM public.payment_schedules
             WHERE booking_id = $1 AND schedule_type = 'INSTALLMENT' AND status <> 'CANCELLED'`,
            [booking.id]
          );
          if (Number(countResult.rows[0]?.count ?? 0) > 0) {
            throw new AppError({
              message: 'Jadwal cicilan bertahap untuk Booking ini sudah dibuat sebelumnya.',
              category: 'CONFLICT_ERROR',
              code: 'INSTALLMENTS_ALREADY_GENERATED',
              statusCode: 409,
            });
          }

          const totalUpfront = booking.is_booking_fee_part_of_dp
            ? Math.max(Number(booking.agreed_dp_total_amount), Number(booking.booking_fee_amount))
            : Number(booking.agreed_dp_total_amount) + Number(booking.booking_fee_amount);
          const principal = Number(booking.agreed_final_price) - totalUpfront;
          if (principal < input.installmentCount) {
            throw new AppError({
              message: 'Sisa pokok cicilan setelah dikurangi Booking Fee dan DP tidak mencukupi untuk jumlah termin yang diminta.',
              category: 'BUSINESS_RULE_ERROR',
              code: 'INSUFFICIENT_INSTALLMENT_PRINCIPAL',
              statusCode: 422,
            });
          }
          const baseInstallment = Math.floor(principal / input.installmentCount);
          const remainder = principal - baseInstallment * (input.installmentCount - 1);
          const startDate = new Date(`${input.firstDueDate}T00:00:00Z`);
          const rows: Record<string, unknown>[] = [];
          for (let i = 1; i <= input.installmentCount; i++) {
            const dueDate = new Date(startDate);
            dueDate.setUTCMonth(dueDate.getUTCMonth() + (i - 1));
            const amount = i === input.installmentCount ? remainder : baseInstallment;
            const row = await db.query<Record<string, unknown>>(
              `INSERT INTO public.payment_schedules
                 (booking_id, schedule_type, installment_number, title,
                  scheduled_amount, verified_paid_amount, remaining_amount, due_date, status)
               VALUES ($1, 'INSTALLMENT', $2, $3, $4, 0, $4, $5, 'UNPAID')
               RETURNING *`,
              [booking.id, i, `Cicilan Cash Bertahap Termin Ke-${i} dari ${input.installmentCount}`, amount, dueDate.toISOString().slice(0, 10)]
            );
            if (row.rows[0]) rows.push(row.rows[0]);
          }
          return { bookingId: booking.id, inserted: rows, remainingPrincipal: principal };
        }
      ));
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'INSTALLMENT_SCHEDULES_GENERATED',
      entityTable: 'bookings',
      entityId: bookingId,
      newValues: {
        installment_count: input.installmentCount,
        total_installment_principal: remainingPrincipal,
      },
      reason: `Pembuatan ${input.installmentCount} termin jadwal cicilan Cash Bertahap.`,
    });

    return inserted;
  },

  /**
   * 4. Pra-cek validitas tagihan + mengunggah bukti pembayaran ke Private Storage
   *    + mencatat ke payment_records. Menerapkan Compensating Cleanup jika insert gagal.
   */
  async submitPaymentProofAndRecord(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof submitPaymentRecordSchema>,
    proofFile: File | null | undefined
  ) {
    const ext = resolveValidatedUploadExtension(proofFile);

    // Pra-cek DB sebelum upload agar tidak mengirim file yatim ke Storage
    const scheduleResult = await withDatabaseUser(getDbPool(), actor.userId, (db) =>
      db.query<{
        id: string;
        booking_id: string;
        remaining_amount: number | string;
        schedule_status: string;
        booking_status: string;
      }>(
        `SELECT ps.id, ps.booking_id, ps.remaining_amount,
                ps.status AS schedule_status, b.status AS booking_status
         FROM public.payment_schedules AS ps
         INNER JOIN public.bookings AS b ON b.id = ps.booking_id
         WHERE ps.id = $1 AND ps.booking_id = $2`,
        [input.paymentScheduleId, input.bookingId]
      )
    );
    const schedule = scheduleResult.rows[0];

    if (!schedule) {
      throw new AppError({
        message: 'Jadwal pembayaran tidak ditemukan atau Anda tidak berwenang mengakses Booking ini.',
        category: 'NOT_FOUND_ERROR',
        code: 'PAYMENT_SCHEDULE_NOT_FOUND',
        statusCode: 404,
      });
    }

    if (!['PENDING_FEE', 'ACTIVE'].includes(schedule.booking_status)) {
      throw new AppError({
        message: `Booking berstatus [${schedule.booking_status}] dan tidak lagi menerima pengajuan bukti pembayaran.`,
        category: 'BUSINESS_RULE_ERROR',
        code: 'BOOKING_NOT_PAYABLE',
        statusCode: 422,
      });
    }

    if (schedule.schedule_status === 'PAID' || schedule.schedule_status === 'CANCELLED') {
      throw new AppError({
        message: `Jadwal tagihan berstatus [${schedule.schedule_status}] dan tidak dapat menerima pembayaran baru.`,
        category: 'BUSINESS_RULE_ERROR',
        code: 'SCHEDULE_NOT_PAYABLE',
        statusCode: 422,
      });
    }

    if (input.paidAmount > Number(schedule.remaining_amount)) {
      throw new AppError({
        message: `Nominal pembayaran (Rp ${input.paidAmount.toLocaleString('id-ID')}) melebihi sisa tagihan (Rp ${Number(schedule.remaining_amount).toLocaleString('id-ID')}).`,
        category: 'BUSINESS_RULE_ERROR',
        code: 'OVERPAYMENT_BLOCKED',
        statusCode: 422,
      });
    }

    const storagePath = buildPaymentProofStoragePath({
      bookingId: input.bookingId,
      paymentScheduleId: input.paymentScheduleId,
      extension: ext,
    });

    // 1. Validasi biner Magic Bytes & unggah ke bucket privat
    const uploaded = await PrivateStorageService.validateAndUpload({
      file: proofFile,
      targetPath: storagePath,
    });

    try {
      // 2. Simpan metadata ke tabel payment_records (Nomor PAY-YYYYMM-XXXX diisi otomatis oleh trigger!)
      const record = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const result = await db.query<Record<string, unknown>>(
          `INSERT INTO public.payment_records
             (reference_number, booking_id, payment_schedule_id, submitted_by_sales_id,
              paid_amount, payment_date, payment_channel, proof_file_path,
              proof_file_name, replaces_payment_id, verification_status, sales_notes)
           VALUES ('', $1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING_VERIFICATION', $10)
           RETURNING *`,
          [
            input.bookingId,
            input.paymentScheduleId,
            actor.userId,
            input.paidAmount,
            input.paymentDate,
            input.paymentChannel,
            uploaded.filePath,
            uploaded.sanitizedFileName,
            input.replacesPaymentId ?? null,
            input.salesNotes ?? null,
          ]
        );
        const row = result.rows[0];
        if (!row) throw new Error('PAYMENT_RECORD_CREATION_FAILED');
        return row;
      });

      return record;
    } catch (dbErr) {
      // Compensating Cleanup: hapus file dari Storage agar tidak menjadi orphan object
      await PrivateStorageService.rollbackOrphanedUploadSafe(uploaded.filePath);
      throw dbErr;
    }
  },

  /**
   * 5. Memverifikasi atau menolak bukti pembayaran melalui RPC Atomik TX-02.
   */
  async verifyPaymentRecordViaRpc(input: z.infer<typeof verifyPaymentRecordSchema>) {
    return callPostgresRpc(['ADMIN'], 'rpc_verify_payment_record', [
      input.paymentRecordId,
      input.decision,
      input.verificationNotes ?? null,
      input.expiredBookingAction ?? null,
      input.kprBankName,
      input.kprTenorYears,
    ]);
  },

  /**
   * 6. Pra-cek KPR + mengunggah berkas persyaratan KPR ke Private Storage & memperbarui kpr_documents.
   *    Mencegah penimpaan dokumen berstatus VERIFIED (selaras dengan File 03 v1.1 & File 05 v1.1).
   */
  async uploadKprRequirementDocument(
    actor: AuthenticatedUserContext,
    params: z.infer<typeof uploadKprDocumentSchema>,
    file: File | null | undefined
  ) {
    const ext = resolveValidatedUploadExtension(file);

    // Pra-cek dokumen dan status pengajuan KPR sebelum upload ke Storage
    const existingResult = await withDatabaseUser(getDbPool(), actor.userId, (db) =>
      db.query<{
        id: string;
        status: string;
        kpr_application_id: string;
        booking_id: string;
        application_status: string;
      }>(
        `SELECT d.id, d.status, d.kpr_application_id,
                k.booking_id, k.application_status
         FROM public.kpr_documents AS d
         INNER JOIN public.kpr_applications AS k ON k.id = d.kpr_application_id
         WHERE d.id = $1 AND d.kpr_application_id = $2`,
        [params.kprDocumentId, params.kprApplicationId]
      )
    );
    const existingDoc = existingResult.rows[0];

    if (!existingDoc || existingDoc.booking_id !== params.bookingId) {
      throw new AppError({
        message: 'Item dokumen KPR tidak ditemukan atau Anda tidak berwenang mengakses pengajuan ini.',
        category: 'NOT_FOUND_ERROR',
        code: 'KPR_DOCUMENT_NOT_FOUND',
        statusCode: 404,
      });
    }

    if (!['IN_PROGRESS', 'APPROVED'].includes(existingDoc.application_status)) {
      throw new AppError({
        message: `Dokumen tidak dapat diunggah karena status pengajuan KPR adalah [${existingDoc.application_status}].`,
        category: 'BUSINESS_RULE_ERROR',
        code: 'KPR_APPLICATION_CLOSED',
        statusCode: 422,
      });
    }

    if (existingDoc.status === 'VERIFIED') {
      throw new AppError({
        message: 'Dokumen KPR yang sudah berstatus VERIFIED terkunci dan tidak dapat ditimpa.',
        category: 'BUSINESS_RULE_ERROR',
        code: 'KPR_DOCUMENT_LOCKED_VERIFIED',
        statusCode: 422,
      });
    }

    const storagePath = buildKprDocumentStoragePath({
      bookingId: params.bookingId,
      kprApplicationId: params.kprApplicationId,
      documentCode: params.documentCode,
      extension: ext,
    });

    const uploaded = await PrivateStorageService.validateAndUpload({
      file,
      targetPath: storagePath,
    });

    try {
      const data = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const result = await db.query<Record<string, unknown>>(
          `UPDATE public.kpr_documents
           SET status = 'UPLOADED', file_path = $3, file_name = $4,
               uploaded_by = $5, uploaded_at = CURRENT_TIMESTAMP,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND kpr_application_id = $2 AND status <> 'VERIFIED'
           RETURNING *`,
          [params.kprDocumentId, params.kprApplicationId, uploaded.filePath, uploaded.sanitizedFileName, actor.userId]
        );
        const row = result.rows[0];
        if (!row) throw new Error('KPR_DOCUMENT_UPDATE_FAILED');
        return row;
      });

      return data;
    } catch (dbErr) {
      await PrivateStorageService.rollbackOrphanedUploadSafe(uploaded.filePath);
      throw dbErr;
    }
  },

  /**
   * 6b. Verifikasi atau permintaan revisi dokumen persyaratan KPR oleh ADMIN.
   *     Syarat agar dokumen wajib memenuhi ketentuan TX-09 sebelum pengajuan dikirim ke bank (SUBMITTED).
   */
  async verifyKprDocument(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof verifyKprDocumentSchema>
  ) {
    const docResult = await withDatabaseUser(getDbPool(), actor.userId, (db) =>
      db.query<{
        id: string;
        kpr_application_id: string;
        document_name: string;
        status: string;
        file_path: string | null;
        reference_number: string;
        application_status: string;
        current_sales_id: string;
      }>(
        `SELECT d.id, d.kpr_application_id, d.document_name, d.status,
                d.file_path, k.reference_number, k.application_status,
                k.current_sales_id
         FROM public.kpr_documents AS d
         INNER JOIN public.kpr_applications AS k ON k.id = d.kpr_application_id
         WHERE d.id = $1`,
        [input.kprDocumentId]
      )
    );
    const doc = docResult.rows[0];

    if (!doc) {
      throw new AppError({
        message: 'Dokumen KPR tidak ditemukan.',
        category: 'NOT_FOUND_ERROR',
        code: 'KPR_DOCUMENT_NOT_FOUND',
        statusCode: 404,
      });
    }

    if (!['IN_PROGRESS', 'APPROVED'].includes(doc.application_status)) {
      throw new AppError({
        message: `Dokumen tidak dapat diverifikasi karena pengajuan KPR berstatus [${doc.application_status}].`,
        category: 'BUSINESS_RULE_ERROR',
        code: 'KPR_APPLICATION_NOT_OPEN_FOR_VERIFICATION',
        statusCode: 422,
      });
    }

    if (input.decision === 'VERIFIED' && (!doc.file_path || doc.status === 'MISSING')) {
      throw new AppError({
        message: 'Dokumen belum memiliki file unggahan sehingga tidak dapat disahkan sebagai VERIFIED.',
        category: 'BUSINESS_RULE_ERROR',
        code: 'KPR_DOCUMENT_FILE_MISSING',
        statusCode: 422,
      });
    }

    if (doc.status === 'VERIFIED') {
      throw new AppError({
        message: 'Dokumen KPR ini sudah berstatus VERIFIED.',
        category: 'CONFLICT_ERROR',
        code: 'KPR_DOCUMENT_ALREADY_VERIFIED',
        statusCode: 409,
      });
    }

    const nowIso = new Date().toISOString();

    const updated = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      const result = await db.query<Record<string, unknown> & { id: string; status: string; verification_notes: string | null }>(
        `UPDATE public.kpr_documents
         SET status = $2, verified_by = $3, verified_at = $4,
             verification_notes = $5, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status <> 'VERIFIED'
         RETURNING *`,
        [doc.id, input.decision, actor.userId, nowIso, input.verificationNotes ?? null]
      );
      const row = result.rows[0];
      if (!row) throw new Error('KPR_DOCUMENT_UPDATE_FAILED');
      return row;
    });

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: `KPR_DOCUMENT_${input.decision}`,
      entityTable: 'kpr_documents',
      entityId: updated.id,
      oldValues: { status: doc.status },
      newValues: {
        status: updated.status,
        verified_by: actor.userId,
        verification_notes: updated.verification_notes,
      },
      reason:
        input.verificationNotes ?? `Verifikasi dokumen KPR ${doc.document_name} oleh Admin.`,
    });

    await NotificationSink.publishDirectSafe({
      recipientUserId: doc.current_sales_id,
      notificationType: 'KPR_DOCUMENT_UPDATE',
      title:
        input.decision === 'VERIFIED'
          ? `Dokumen KPR Terverifikasi (${doc.reference_number})`
          : `Revisi Dokumen KPR Diperlukan (${doc.reference_number})`,
      description:
        input.decision === 'VERIFIED'
          ? `Dokumen "${doc.document_name}" telah diverifikasi oleh Admin.`
          : `Dokumen "${doc.document_name}" perlu diperbaiki oleh Sales. Catatan: ${input.verificationNotes ?? '-'}`,
      referenceType: 'KPR',
      referenceId: doc.kpr_application_id,
      deduplicationKey: `KPR_DOC_REVIEW:${updated.id}:${input.decision}:${nowIso}`,
    });

    return updated;
  },

  /**
   * 7. Memajukan tahapan KPR pra-persetujuan & penjadwalan Akad secara atomik melalui RPC TX-09.
   */
  async advanceKprStageViaRpc(input: z.infer<typeof advanceKprPreApprovalStageSchema>) {
    return callPostgresRpc<{
      kpr_application_id: string;
      from_stage: string;
      current_stage: string;
      application_status: string;
      updated_at: string;
    }>(['ADMIN'], 'rpc_advance_kpr_stage', [
      input.kprApplicationId,
      input.targetStage,
      input.akadScheduledAt ?? null,
      input.akadLocation ?? null,
      input.notaryName ?? null,
      input.notes ?? null,
    ]);
  },

  /**
   * 8. Mencatat keputusan persetujuan KPR bank (SP3K / Turun Plafon / Ditolak Bank) melalui RPC TX-04.
   */
  async recordKprApprovalViaRpc(input: z.infer<typeof recordKprApprovalSchema>) {
    return callPostgresRpc(['ADMIN'], 'rpc_record_kpr_approval', [
      input.kprApplicationId,
      input.decision,
      input.sp3kReferenceNumber ?? null,
      input.approvedLoanAmount ?? null,
      input.topupDpDueDate ?? null,
      input.notes ?? null,
    ]);
  },

  /**
   * 9. Mencatat pembatalan pengajuan KPR oleh konsumen secara atomik melalui RPC TX-10.
   */
  async cancelKprByCustomerViaRpc(input: z.infer<typeof cancelKprByCustomerSchema>) {
    return callPostgresRpc<{
      kpr_application_id: string;
      application_status: 'CANCELLED_BY_CUSTOMER';
      current_stage: string;
      cancelled_at: string;
    }>(['ADMIN'], 'rpc_cancel_kpr_by_customer', [
      input.kprApplicationId,
      input.cancellationReason,
      input.notes ?? null,
    ]);
  },

  /**
   * 10. Pra-cek KPR + mengunggah bukti pencairan KPR + memanggil RPC Atomik TX-08 (rpc_record_kpr_disbursement).
   *     Selaras dengan kebijakan final TC-01A (Unit hanya menjadi SOLD saat pencairan mencapai 100%).
   */
  async recordKprDisbursementWithProof(
    input: z.infer<typeof recordKprDisbursementSchema>,
    proofFile: File | null | undefined
  ) {
    const serverEnv = getServerEnv();
    if (serverEnv.KPR_SOLD_POLICY_MODE !== 'TC-01A') {
      throw new AppError({
        message: 'Konfigurasi kebijakan KPR_SOLD_POLICY_MODE harus bernilai TC-01A.',
        category: 'BUSINESS_RULE_ERROR',
        code: 'INVALID_KPR_SOLD_POLICY_MODE',
        statusCode: 422,
      });
    }

    const ext = resolveValidatedUploadExtension(proofFile);
    const actor = await requireAuthContext(['ADMIN']);

    // Pra-cek KPR & hitung sequence_number berikutnya sebelum mengunggah ke Storage
    const kprResult = await withDatabaseUser(getDbPool(), actor.userId, (db) =>
      db.query<{
        id: string;
        booking_id: string;
        application_status: string;
        remaining_undisbursed_amount: number | string;
      }>(
        `SELECT id, booking_id, application_status, remaining_undisbursed_amount
         FROM public.kpr_applications
         WHERE id = $1 AND booking_id = $2`,
        [input.kprApplicationId, input.bookingId]
      )
    );
    const kpr = kprResult.rows[0];

    if (!kpr) {
      throw new AppError({
        message: 'Pengajuan KPR tidak ditemukan untuk Booking tersebut.',
        category: 'NOT_FOUND_ERROR',
        code: 'KPR_APPLICATION_NOT_FOUND',
        statusCode: 404,
      });
    }

    if (kpr.application_status !== 'APPROVED') {
      throw new AppError({
        message: `Pencairan KPR hanya dapat dicatat pada pengajuan berstatus APPROVED (status saat ini: ${kpr.application_status}).`,
        category: 'BUSINESS_RULE_ERROR',
        code: 'KPR_NOT_APPROVED_FOR_DISBURSEMENT',
        statusCode: 422,
      });
    }

    if (input.disbursedAmount > Number(kpr.remaining_undisbursed_amount ?? 0)) {
      throw new AppError({
        message: `Nominal pencairan melebihi sisa plafon KPR yang belum cair (Rp ${Number(kpr.remaining_undisbursed_amount ?? 0).toLocaleString('id-ID')}).`,
        category: 'BUSINESS_RULE_ERROR',
        code: 'DISBURSEMENT_EXCEEDS_LOAN',
        statusCode: 422,
      });
    }

    const sequenceResult = await withDatabaseUser(getDbPool(), actor.userId, (db) =>
      db.query<{ sequence_number: number | string }>(
        `SELECT sequence_number
         FROM public.kpr_disbursements
         WHERE kpr_application_id = $1
         ORDER BY sequence_number DESC
         LIMIT 1`,
        [kpr.id]
      )
    );
    const nextSeq = Number(sequenceResult.rows[0]?.sequence_number ?? 0) + 1;

    const storagePath = buildKprDisbursementProofStoragePath({
      bookingId: input.bookingId,
      kprApplicationId: input.kprApplicationId,
      sequenceNumber: nextSeq,
      extension: ext,
    });

    const uploaded = await PrivateStorageService.validateAndUpload({
      file: proofFile,
      targetPath: storagePath,
    });

    try {
      return await callPostgresRpc(['ADMIN'], 'rpc_record_kpr_disbursement', [
        input.kprApplicationId,
        input.trancheType,
        input.disbursementReference,
        input.disbursedAmount,
        input.disbursementDate,
        uploaded.filePath,
        input.notes ?? null,
      ]);
    } catch (rpcErr) {
      await PrivateStorageService.rollbackOrphanedUploadSafe(uploaded.filePath);
      throw rpcErr;
    }
  },

  /**
   * 11. Mengelola transisi 3 dimensi Deal melalui RPC Atomik TX-05 (rpc_transition_deal_status).
   */
  async transitionDealStatusWithOptionalContract(
    input: z.infer<typeof transitionDealStatusSchema>,
    contractPdfFile?: File | null
  ) {
    const actor = await requireAuthContext(['ADMIN', 'SUPERVISOR', 'SALES']);

    // Pra-cek Deal & kesesuaian Booking sebelum mengunggah kontrak PDF ke Storage
    const dealResult = await withDatabaseUser(getDbPool(), actor.userId, (db) =>
      db.query<{
        id: string;
        booking_id: string;
        sales_outcome_status: string;
        contract_verification_status: string;
      }>(
        `SELECT id, booking_id, sales_outcome_status, contract_verification_status
         FROM public.deals
         WHERE id = $1 AND booking_id = $2`,
        [input.dealId, input.bookingId]
      )
    );
    const deal = dealResult.rows[0];

    if (!deal) {
      throw new AppError({
        message: 'Data Deal tidak ditemukan atau tidak cocok dengan Booking terkait.',
        category: 'NOT_FOUND_ERROR',
        code: 'DEAL_NOT_FOUND',
        statusCode: 404,
      });
    }

    if (deal.sales_outcome_status === 'CANCELLED_FAILED') {
      throw new AppError({
        message: 'Deal yang sudah dibatalkan tidak dapat diproses lebih lanjut.',
        category: 'BUSINESS_RULE_ERROR',
        code: 'DEAL_ALREADY_CANCELLED',
        statusCode: 422,
      });
    }

    let uploadedPath: string | null = null;

    if (contractPdfFile && contractPdfFile.size > 0) {
      const storagePath = buildDealContractStoragePath({
        bookingId: input.bookingId,
        dealId: input.dealId,
      });
      const uploaded = await PrivateStorageService.validateAndUpload({
        file: contractPdfFile,
        targetPath: storagePath,
        pdfOnly: true,
      });
      uploadedPath = uploaded.filePath;
    }

    let transitionCommitted = false;
    try {
      const result = await callPostgresRpc(['ADMIN', 'SUPERVISOR', 'SALES'], 'rpc_transition_deal_status', [
        input.dealId,
        input.transitionAction,
        input.contractDocNumber ?? null,
        uploadedPath,
        input.notaryName ?? null,
        input.notes ?? null,
      ]);
      transitionCommitted = true;
      if (uploadedPath) {
        await withSystemTransaction(getDbAdminPool(), async (db) => {
          await db.query(
            `UPDATE public.deals
             SET contract_verification_status = 'VERIFIED',
                 contract_submitted_by = $2,
                 contract_verified_by_admin_id = $2,
                 contract_verified_at = CURRENT_TIMESTAMP,
                 contract_verification_notes = NULL,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND contract_file_path = $3`,
            [input.dealId, actor.userId, uploadedPath]
          );
          await db.query(
            `INSERT INTO public.deal_status_histories
               (deal_id, changed_dimension, old_status, new_status, reason, changed_by, changed_at)
             VALUES ($1, 'CONTRACT_VERIFICATION', $2, 'VERIFIED',
                     'Kontrak dilampirkan saat transisi Deal dan disahkan Admin.', $3, CURRENT_TIMESTAMP)`,
            [input.dealId, deal.contract_verification_status, actor.userId]
          );
        });
      }
      return result;
    } catch (rpcErr) {
      if (uploadedPath && !transitionCommitted) {
        await PrivateStorageService.rollbackOrphanedUploadSafe(uploadedPath);
      }
      throw rpcErr;
    }
  },

  /** Attach a signed contract PDF even after automatic settlement finalized the Deal. */
  async uploadDealContract(
    input: z.infer<typeof uploadDealContractSchema>,
    contractPdfFile?: File | null
  ) {
    const actor = await requireAuthContext(['ADMIN', 'SALES']);
    if (!contractPdfFile || contractPdfFile.size <= 0) {
      throw new AppError({
        message: 'Pilih file PDF kontrak terlebih dahulu.',
        category: 'VALIDATION_ERROR',
        code: 'CONTRACT_FILE_REQUIRED',
        statusCode: 400,
      });
    }

    const dealResult = await withDatabaseUser(getDbPool(), actor.userId, (db) =>
      db.query<{
        id: string;
        booking_id: string;
        team_id: string;
        current_sales_id: string;
        contract_file_path: string | null;
        contract_document_number: string | null;
        contract_verification_status: string;
      }>(
        `SELECT id, booking_id, team_id, current_sales_id, contract_file_path,
                contract_document_number, contract_verification_status
         FROM public.deals WHERE id = $1 AND booking_id = $2`,
        [input.dealId, input.bookingId]
      )
    );
    const deal = dealResult.rows[0];
    if (!deal) {
      throw new AppError({
        message: 'Data Deal tidak ditemukan atau tidak cocok dengan Booking terkait.',
        category: 'NOT_FOUND_ERROR',
        code: 'DEAL_NOT_FOUND',
        statusCode: 404,
      });
    }
    assertResourceOwnership(actor, deal.current_sales_id, deal.team_id);
    if (!['NOT_SUBMITTED', 'REJECTED'].includes(deal.contract_verification_status)) {
      throw new AppError({
        message: 'Dokumen hanya dapat diunggah saat belum pernah diajukan atau setelah pengajuan sebelumnya ditolak.',
        category: 'CONFLICT_ERROR',
        code: 'CONTRACT_SUBMISSION_NOT_ALLOWED',
        statusCode: 409,
      });
    }

    const uploaded = await PrivateStorageService.validateAndUpload({
      file: contractPdfFile,
      targetPath: buildDealContractStoragePath({
        bookingId: input.bookingId,
        dealId: input.dealId,
      }),
      pdfOnly: true,
    });

    let saved = false;
    let updated: {
      id: string;
      contract_file_path: string;
      contract_document_number: string | null;
      contract_verification_status: string;
    };
    try {
      updated = await withSystemTransaction(getDbAdminPool(), async (db) => {
        const result = await db.query<{
          id: string;
          contract_file_path: string;
          contract_document_number: string | null;
          contract_verification_status: string;
        }>(
          `UPDATE public.deals
           SET contract_file_path = $3,
               contract_document_number = COALESCE($4, contract_document_number),
               contract_verification_status = 'PENDING_VERIFICATION',
               contract_submitted_by = $5,
               contract_verified_by_admin_id = NULL,
               contract_verified_at = NULL,
               contract_verification_notes = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND booking_id = $2
             AND contract_verification_status = ANY($6::text[])
             AND ($7::boolean OR (current_sales_id = $5 AND team_id = $8))
           RETURNING id, contract_file_path, contract_document_number, contract_verification_status`,
          [
            input.dealId,
            input.bookingId,
            uploaded.filePath,
            input.contractDocNumber ?? null,
            actor.userId,
            ['NOT_SUBMITTED', 'REJECTED'],
            actor.systemRole === 'ADMIN',
            actor.activeTeamId,
          ]
        );
        const row = result.rows[0];
        if (!row) {
          throw new AppError({
            message: 'Kontrak baru saja diajukan atau hak penugasan Deal berubah. Muat ulang halaman lalu periksa status dokumen.',
            category: 'CONFLICT_ERROR',
            code: 'CONTRACT_UPLOAD_CONFLICT',
            statusCode: 409,
          });
        }
        await db.query(
          `INSERT INTO public.deal_status_histories
             (deal_id, changed_dimension, old_status, new_status, reason, changed_by, changed_at)
           VALUES ($1, 'CONTRACT_VERIFICATION', $2, 'PENDING_VERIFICATION',
                   'Salinan kontrak diajukan untuk diverifikasi Admin.', $3, CURRENT_TIMESTAMP)`,
          [input.dealId, deal.contract_verification_status, actor.userId]
        );
        return row;
      });
      saved = true;

      await AuditSink.record({
        actorUserId: actor.userId,
        actorRole: actor.systemRole,
        actionType: 'DEAL_CONTRACT_UPLOADED',
        entityTable: 'deals',
        entityId: updated.id,
        oldValues: {
          contract_file_path: deal.contract_file_path,
          contract_document_number: deal.contract_document_number,
        },
        newValues: {
          contract_file_path: updated.contract_file_path,
          contract_document_number: updated.contract_document_number,
          contract_verification_status: updated.contract_verification_status,
          contract_submitted_by: actor.userId,
        },
        reason: 'Pengajuan salinan kontrak Deal untuk diverifikasi Admin.',
      });

      if (deal.contract_file_path) {
        await PrivateStorageService.rollbackOrphanedUploadSafe(deal.contract_file_path);
      }

      return updated;
    } catch (error) {
      if (!saved) await PrivateStorageService.rollbackOrphanedUploadSafe(uploaded.filePath);
      throw error;
    }
  },

  async reviewDealContract(input: z.infer<typeof reviewDealContractSchema>) {
    const actor = await requireAuthContext(['ADMIN']);
    const existingResult = await withDatabaseUser(getDbPool(), actor.userId, (db) =>
      db.query<{
        id: string;
        contract_file_path: string | null;
        contract_verification_status: string;
        contract_submitted_by: string | null;
        contract_verification_notes: string | null;
      }>(
        `SELECT id, contract_file_path, contract_verification_status,
                contract_submitted_by, contract_verification_notes
         FROM public.deals WHERE id = $1 AND booking_id = $2`,
        [input.dealId, input.bookingId]
      )
    );
    const existing = existingResult.rows[0];
    if (!existing) {
      throw new AppError({
        message: 'Data Deal tidak ditemukan atau tidak cocok dengan Booking terkait.',
        category: 'NOT_FOUND_ERROR',
        code: 'DEAL_NOT_FOUND',
        statusCode: 404,
      });
    }
    if (!existing.contract_file_path || existing.contract_verification_status !== 'PENDING_VERIFICATION') {
      throw new AppError({
        message: 'Tidak ada kontrak yang sedang menunggu verifikasi.',
        category: 'CONFLICT_ERROR',
        code: 'CONTRACT_NOT_PENDING_REVIEW',
        statusCode: 409,
      });
    }

    const updated = await withSystemTransaction(getDbAdminPool(), async (db) => {
      const result = await db.query<{
        id: string;
        contract_verification_status: string;
        contract_verified_at: string;
        contract_verification_notes: string | null;
      }>(
        `UPDATE public.deals
         SET contract_verification_status = $3,
             contract_verified_by_admin_id = $4,
             contract_verified_at = CURRENT_TIMESTAMP,
             contract_verification_notes = $5,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND booking_id = $2
           AND contract_verification_status = 'PENDING_VERIFICATION'
         RETURNING id, contract_verification_status, contract_verified_at,
                   contract_verification_notes`,
        [input.dealId, input.bookingId, input.decision, actor.userId, input.notes ?? null]
      );
      const row = result.rows[0];
      if (!row) {
        throw new AppError({
          message: 'Status kontrak berubah sebelum keputusan tersimpan. Muat ulang daftar Deal.',
          category: 'CONFLICT_ERROR',
          code: 'CONTRACT_REVIEW_CONFLICT',
          statusCode: 409,
        });
      }
      await db.query(
        `INSERT INTO public.deal_status_histories
           (deal_id, changed_dimension, old_status, new_status, reason, changed_by, changed_at)
         VALUES ($1, 'CONTRACT_VERIFICATION', 'PENDING_VERIFICATION', $2, $3, $4, CURRENT_TIMESTAMP)`,
        [input.dealId, input.decision, input.notes ?? `Kontrak ${input.decision.toLowerCase()} oleh Admin.`, actor.userId]
      );
      return row;
    });

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: `DEAL_CONTRACT_${input.decision}`,
      entityTable: 'deals',
      entityId: updated.id,
      oldValues: {
        contract_verification_status: existing.contract_verification_status,
        contract_verification_notes: existing.contract_verification_notes,
      },
      newValues: {
        contract_verification_status: updated.contract_verification_status,
        contract_verified_by_admin_id: actor.userId,
        contract_verification_notes: updated.contract_verification_notes,
      },
      reason: input.notes ?? 'Verifikasi kontrak Deal oleh Admin.',
    });

    return updated;
  },

  /**
   * 12. Membatalkan Booking atau Deal melalui RPC Atomik TX-06 (rpc_cancel_booking_or_deal).
   */
  async cancelBookingOrDealViaRpc(input: z.infer<typeof cancelBookingOrDealSchema>) {
    return callPostgresRpc(['ADMIN'], 'rpc_cancel_booking_or_deal', [
      input.bookingId,
      input.cancellationReason,
      input.refundPolicyType,
      input.agreedRefundAmount,
      input.notes ?? null,
    ]);
  },

  /**
   * 13. Pra-cek + menyelesaikan pencairan pengembalian dana (Refund) beserta unggah bukti transfer (PD-04).
   */
  async completeRefundDisbursement(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof completeRefundTransactionSchema>,
    proofFile: File | null | undefined
  ) {
    const ext = resolveValidatedUploadExtension(proofFile);

    const refundResult = await withDatabaseUser(getDbPool(), actor.userId, (db) =>
      db.query<{ id: string; booking_id: string; status: string }>(
        `SELECT id, booking_id, status
         FROM public.refund_transactions
         WHERE id = $1 AND booking_id = $2`,
        [input.refundTransactionId, input.bookingId]
      )
    );
    const existingRefund = refundResult.rows[0];

    if (!existingRefund) {
      throw new AppError({
        message: 'Catatan transaksi refund tidak ditemukan untuk Booking terkait.',
        category: 'NOT_FOUND_ERROR',
        code: 'REFUND_RECORD_NOT_FOUND',
        statusCode: 404,
      });
    }

    if (existingRefund.status !== 'PENDING_REFUND') {
      throw new AppError({
        message: `Transaksi refund berstatus [${existingRefund.status}] dan tidak dapat diproses ulang.`,
        category: 'CONFLICT_ERROR',
        code: 'REFUND_ALREADY_FINALIZED',
        statusCode: 409,
      });
    }

    const storagePath = buildRefundProofStoragePath({
      bookingId: input.bookingId,
      refundTransactionId: input.refundTransactionId,
      extension: ext,
    });

    const uploaded = await PrivateStorageService.validateAndUpload({
      file: proofFile,
      targetPath: storagePath,
    });

    try {
      const data = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const result = await db.query<Record<string, unknown> & { id: string }>(
          `UPDATE public.refund_transactions
           SET refund_date = $3, refund_method = $4, proof_file_path = $5,
               status = 'COMPLETED', processed_by_admin_id = $6, notes = $7,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND booking_id = $2 AND status = 'PENDING_REFUND'
           RETURNING *`,
          [
            input.refundTransactionId,
            input.bookingId,
            input.refundDate,
            input.refundMethod,
            uploaded.filePath,
            actor.userId,
            input.notes ?? null,
          ]
        );
        const row = result.rows[0];
        if (!row) throw new Error('REFUND_UPDATE_FAILED');
        return row;
      });

      await AuditSink.record({
        actorUserId: actor.userId,
        actorRole: actor.systemRole,
        actionType: 'REFUND_COMPLETED',
        entityTable: 'refund_transactions',
        entityId: data.id,
        oldValues: { status: 'PENDING_REFUND' },
        newValues: data,
        reason: input.notes ?? 'Penyelesaian transfer pengembalian dana (Refund).',
      });

      return data;
    } catch (dbErr) {
      await PrivateStorageService.rollbackOrphanedUploadSafe(uploaded.filePath);
      throw dbErr;
    }
  },
};
