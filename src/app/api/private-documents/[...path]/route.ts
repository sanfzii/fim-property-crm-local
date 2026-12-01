import { readFile } from 'fs/promises';
import { NextResponse } from 'next/server';
import {
  assertStorageReadAccess,
  resolveLocalStoragePath,
  verifyStorageToken,
} from '@/modules/shared/storage/storage.service';
import { requireAuthContext } from '@/lib/auth/server';

const MIME_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const token = new URL(request.url).searchParams.get('token');
  const pathParts = (await params).path ?? [];
  const filePath = pathParts.join('/');
  const payload = token ? verifyStorageToken(token) : null;

  if (!payload || payload.path !== filePath) {
    return NextResponse.json({ message: 'Dokumen tidak tersedia.' }, { status: 404 });
  }

  try {
    const actor = await requireAuthContext(['ADMIN', 'SUPERVISOR', 'SALES']);
    await assertStorageReadAccess(actor.userId, filePath);
    const file = await readFile(resolveLocalStoragePath(filePath));
    const extension = filePath.split('.').pop()?.toLowerCase() ?? '';
    const headers = new Headers({
      'Content-Type': MIME_TYPES[extension] ?? 'application/octet-stream',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });

    if (payload.downloadFileName) {
      headers.set(
        'Content-Disposition',
        `attachment; filename="${payload.downloadFileName.replace(/"/g, '')}"`
      );
    } else {
      headers.set('Content-Disposition', 'inline');
    }

    return new NextResponse(new Uint8Array(file), { headers });
  } catch {
    return NextResponse.json({ message: 'Dokumen tidak tersedia.' }, { status: 404 });
  }
}
