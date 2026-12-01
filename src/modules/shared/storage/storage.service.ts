// Lokasi: src/modules/shared/storage/storage.service.ts
// Level Topologis: L0 (Core Infrastructure — Private Storage Integration Service)

import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';
import { mkdir, stat, unlink, writeFile } from 'fs/promises';
import { dirname, resolve, sep } from 'path';
import { getDatabaseEnv } from '@/lib/env/database';
import { getServerEnv } from '@/lib/env/server';
import { AppError } from '@/lib/errors/app-error';
import { requireAuthContext } from '@/lib/auth/server';
import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { serverLogger } from '@/lib/logger/server-logger';
import { isValidStorageObjectPath } from './storage.paths';
import {
  SIGNED_URL_EXPIRES_IN_SECONDS,
  sanitizeFileName,
  validateUploadedFileServer,
  type ValidatedFileMetadata,
} from './storage.validator';

export interface UploadedStorageObject {
  filePath: string;
  originalFileName: string;
  sanitizedFileName: string;
  mimeType: string;
  sizeBytes: number;
}

interface LocalStorageTokenPayload {
  path: string;
  expiresAt: number;
  downloadFileName?: string;
}

function getStorageRoot(): string {
  return resolve(process.cwd(), getDatabaseEnv().STORAGE_ROOT);
}

export function resolveLocalStoragePath(filePath: string): string {
  if (!isValidStorageObjectPath(filePath)) {
    throw new AppError({
      message: 'Format path dokumen tidak valid.',
      category: 'VALIDATION_ERROR',
      code: 'INVALID_STORAGE_PATH',
      statusCode: 400,
    });
  }

  const root = getStorageRoot();
  const target = resolve(root, filePath);
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new AppError({
      message: 'Path dokumen berada di luar direktori penyimpanan lokal.',
      category: 'VALIDATION_ERROR',
      code: 'INVALID_STORAGE_PATH',
      statusCode: 400,
    });
  }
  return target;
}

function getStorageSigningSecret(): string {
  return getServerEnv().CRON_SECRET;
}

function signStorageToken(payload: LocalStorageTokenPayload): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', getStorageSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifyStorageToken(token: string): LocalStorageTokenPayload | null {
  const [encodedPayload, encodedSignature] = token.split('.');
  if (!encodedPayload || !encodedSignature) return null;

  const expectedSignature = createHmac('sha256', getStorageSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
  const actual = Buffer.from(encodedSignature);
  const expected = Buffer.from(expectedSignature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as LocalStorageTokenPayload;
    if (
      !payload ||
      typeof payload.path !== 'string' ||
      typeof payload.expiresAt !== 'number' ||
      payload.expiresAt <= Date.now()
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function assertStorageReadAccess(userId: string, filePath: string): Promise<void> {
  const bookingId = filePath.split('/')[1];
  const allowed = await withDatabaseUser(getDbPool(), userId, async (db) => {
    const result = await db.query<{ allowed: boolean }>(
      `SELECT (
         EXISTS (SELECT 1 FROM public.payment_records WHERE proof_file_path = $1) OR
         EXISTS (SELECT 1 FROM public.kpr_documents WHERE file_path = $1) OR
         EXISTS (SELECT 1 FROM public.kpr_disbursements WHERE proof_file_path = $1) OR
         EXISTS (SELECT 1 FROM public.refund_transactions WHERE proof_file_path = $1) OR
         EXISTS (SELECT 1 FROM public.deals WHERE contract_file_path = $1)
       ) AS allowed
       FROM public.bookings
       WHERE id = $2`,
      [filePath, bookingId]
    );
    return result.rows[0]?.allowed === true;
  });

  if (!allowed) {
    throw new AppError({
      message: 'Dokumen tidak ditemukan atau Anda tidak berwenang mengakses dokumen transaksi ini.',
      category: 'AUTHORIZATION_ERROR',
      code: 'SIGNED_URL_ACCESS_DENIED',
      statusCode: 403,
    });
  }
}

export const PrivateStorageService = {
  /** Memvalidasi file lalu menyimpannya di STORAGE_ROOT tanpa overwrite. */
  async validateAndUpload(params: {
    file: File | null | undefined;
    targetPath: string;
    pdfOnly?: boolean;
  }): Promise<UploadedStorageObject> {
    if (!isValidStorageObjectPath(params.targetPath)) {
      throw new AppError({
        message: 'Format path tujuan dokumen tidak valid.',
        category: 'VALIDATION_ERROR',
        code: 'INVALID_STORAGE_PATH',
        statusCode: 400,
      });
    }

    let validated: ValidatedFileMetadata;
    try {
      validated = await validateUploadedFileServer(params.file, {
        pdfOnly: params.pdfOnly,
      });
    } catch (validationErr) {
      const rawMsg =
        validationErr instanceof Error ? validationErr.message : 'File dokumen tidak valid.';
      const match = rawMsg.match(/^([A-Z0-9_]+):\s*(.+)$/);
      throw new AppError({
        message: match?.[2] ?? rawMsg,
        category: 'VALIDATION_ERROR',
        code: match?.[1] ?? 'INVALID_UPLOAD_FILE',
        statusCode: 400,
      });
    }

    await requireAuthContext();
    const targetPath = resolveLocalStoragePath(params.targetPath);
    try {
      await mkdir(dirname(targetPath), { recursive: true });
      await writeFile(targetPath, validated.buffer, { flag: 'wx' });
    } catch (error) {
      throw new AppError({
        message: `Gagal menyimpan dokumen ke penyimpanan lokal: ${
          error instanceof Error ? error.message : String(error)
        }`,
        category: 'STORAGE_ERROR',
        code: 'STORAGE_UPLOAD_FAILED',
        statusCode: 400,
      });
    }

    return {
      filePath: params.targetPath,
      originalFileName: validated.originalFileName,
      sanitizedFileName: validated.sanitizedFileName,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
    };
  },

  /** Membuat URL lokal bertanda tangan berbatas waktu (300 detik / 5 menit). */
  async createAuthorizedSignedUrl(
    filePath: string,
    options?: { downloadFileName?: string }
  ): Promise<{ signedUrl: string; expiresAt: string; expiresInSeconds: number }> {
    const actor = await requireAuthContext(['ADMIN', 'SUPERVISOR', 'SALES']);
    resolveLocalStoragePath(filePath);
    await assertStorageReadAccess(actor.userId, filePath);
    const safeDownloadName = options?.downloadFileName?.trim()
      ? sanitizeFileName(options.downloadFileName)
      : undefined;

    try {
      await stat(resolveLocalStoragePath(filePath));
    } catch {
      throw new AppError({
        message: 'Dokumen tidak ditemukan atau Anda tidak berwenang mengakses dokumen transaksi ini.',
        category: 'AUTHORIZATION_ERROR',
        code: 'SIGNED_URL_ACCESS_DENIED',
        statusCode: 403,
      });
    }

    const expiresAtMs = Date.now() + SIGNED_URL_EXPIRES_IN_SECONDS * 1000;
    const expiresAt = new Date(expiresAtMs).toISOString();
    const token = signStorageToken({
      path: filePath,
      expiresAt: expiresAtMs,
      downloadFileName: safeDownloadName,
    });

    return {
      signedUrl: `/api/private-documents/${filePath}?token=${encodeURIComponent(token)}`,
      expiresAt,
      expiresInSeconds: SIGNED_URL_EXPIRES_IN_SECONDS,
    };
  },

  /** Compensating cleanup agar kegagalan metadata tidak meninggalkan file yatim. */
  async rollbackOrphanedUploadSafe(filePath: string): Promise<void> {
    if (!isValidStorageObjectPath(filePath)) {
      serverLogger.warn('Skipped compensating storage cleanup due to invalid path', {
        module: 'PrivateStorageService',
        action: 'rollbackOrphanedUploadSafe',
        metadata: { filePath },
      });
      return;
    }

    try {
      await unlink(resolveLocalStoragePath(filePath));
    } catch (err) {
      if (err instanceof Error && 'code' in err && err.code === 'ENOENT') {
        return;
      }
      serverLogger.warn('Failed to remove orphaned storage object during rollback', {
        module: 'PrivateStorageService',
        action: 'rollbackOrphanedUploadSafe',
        metadata: { filePath, error: err instanceof Error ? err.message : String(err) },
      });
    }
  },
};
