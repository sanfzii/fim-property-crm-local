// Lokasi: src/modules/transactions/documents/documents.actions.ts
// Layer 3: Server Action Pengambilan Metadata Dokumen Terpadu per Booking (Zero Duplication dengan transactions.actions.ts)

'use server';

import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import {
  AppError,
  executeSafeServerAction,
  type ActionResult,
} from '@/lib/errors/app-error';
import { requireActionAuth } from '@/modules/identity/auth/auth.guards';
import { isValidUuid } from '@/modules/shared/storage/storage.paths';

export interface BookingDocumentsMetadata {
  paymentProofs: Array<{
    id: string;
    reference_number: string;
    paid_amount: number;
    payment_date: string;
    proof_file_path: string;
    proof_file_name: string;
    verification_status: string;
    submitted_at: string;
  }>;
  kprApplicationStatus: string | null;
  kprCurrentStage: string | null;
  kprDocuments: Array<{
    id: string;
    document_name: string;
    is_mandatory: boolean;
    status: string;
    file_path: string | null;
    file_name: string | null;
    uploaded_at: string | null;
    verified_at: string | null;
    verification_notes: string | null;
  }>;
  kprDisbursementProofs: Array<{
    id: string;
    tranche_type: string;
    sequence_number: number;
    disbursement_reference: string;
    proof_file_path: string;
    disbursement_date: string;
  }>;
  refundProofs: Array<{
    id: string;
    reference_number: string;
    refund_amount: number;
    status: string;
    proof_file_path: string | null;
    refund_date: string | null;
  }>;
  dealContract: {
    id: string;
    reference_number: string;
    contract_document_number: string | null;
    contract_file_path: string | null;
    contract_signed_at: string | null;
  } | null;
}

/**
 * Server Action: Mengambil Seluruh Metadata Dokumen Terkait Satu Booking.
 * Digunakan untuk menampilkan repositori dokumen terpadu pada halaman detail Booking/Deal.
 * Catatan: Aksi unggah & pembuatan Signed URL ditangani secara terpusat di transactions.actions.ts.
 */
export async function listBookingDocumentsMetadataAction(
  bookingId: string
): Promise<ActionResult<BookingDocumentsMetadata>> {
  return executeSafeServerAction(
    { module: 'documents', action: 'listBookingDocumentsMetadataAction' },
    async () => {
      const actor = await requireActionAuth(['ADMIN', 'SUPERVISOR', 'SALES']);

      if (!isValidUuid(bookingId)) {
        throw new AppError({
          message: 'Identitas Booking tidak valid.',
          category: 'VALIDATION_ERROR',
          code: 'INVALID_BOOKING_ID',
          statusCode: 400,
        });
      }

      const data = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const paymentRecords = await db.query<BookingDocumentsMetadata['paymentProofs'] extends Array<infer T> ? T : never>(
          `SELECT id, reference_number, paid_amount, payment_date, proof_file_path,
                  proof_file_name, verification_status, submitted_at
           FROM public.payment_records
           WHERE booking_id = $1 ORDER BY submitted_at DESC`,
          [bookingId]
        );
        const kprApplication = await db.query<{
          id: string;
          application_status: string;
          current_stage: string;
        }>(
          `SELECT id, application_status, current_stage
           FROM public.kpr_applications WHERE booking_id = $1 LIMIT 1`,
          [bookingId]
        );
        const kprDocuments = await db.query<BookingDocumentsMetadata['kprDocuments'][number]>(
          `SELECT d.id, d.document_name, d.is_mandatory, d.status, d.file_path,
                  d.file_name, d.uploaded_at, d.verified_at, d.verification_notes
           FROM public.kpr_documents d
           INNER JOIN public.kpr_applications k ON k.id = d.kpr_application_id
           WHERE k.booking_id = $1 ORDER BY d.document_name ASC`,
          [bookingId]
        );
        const kprDisbursements = await db.query<BookingDocumentsMetadata['kprDisbursementProofs'][number]>(
          `SELECT d.id, d.tranche_type, d.sequence_number, d.disbursement_reference,
                  d.proof_file_path, d.disbursement_date
           FROM public.kpr_disbursements d
           INNER JOIN public.kpr_applications k ON k.id = d.kpr_application_id
           WHERE k.booking_id = $1 ORDER BY d.sequence_number ASC`,
          [bookingId]
        );
        const refunds = await db.query<BookingDocumentsMetadata['refundProofs'][number]>(
          `SELECT id, reference_number, refund_amount, status, proof_file_path, refund_date
           FROM public.refund_transactions
           WHERE booking_id = $1 ORDER BY created_at DESC`,
          [bookingId]
        );
        const deal = await db.query<NonNullable<BookingDocumentsMetadata['dealContract']>>(
          `SELECT id, reference_number, contract_document_number, contract_file_path,
                  contract_signed_at
           FROM public.deals WHERE booking_id = $1 LIMIT 1`,
          [bookingId]
        );

        return {
          paymentProofs: paymentRecords.rows,
          kprApplicationStatus: kprApplication.rows[0]?.application_status ?? null,
          kprCurrentStage: kprApplication.rows[0]?.current_stage ?? null,
          kprDocuments: kprDocuments.rows,
          kprDisbursementProofs: kprDisbursements.rows,
          refundProofs: refunds.rows,
          dealContract: deal.rows[0] ?? null,
        };
      });

      return {
        message: 'Metadata dokumen Booking berhasil dimuat.',
        data,
      };
    }
  );
}
