// Lokasi: src/app/(protected)/kpr/[id]/page.tsx
// Server Component Halaman Detail Aplikasi KPR 10 Tahap

import { notFound } from 'next/navigation';
import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { TransactionsReadService } from '@/modules/transactions/transactions.read.service';
import { getJakartaNowDateTimeLocalValue } from '@/lib/utils/kpr-deals-ui';
import { getJakartaTodayDateString } from '@/lib/utils/transactions-ui';
import { KprDetailClient } from '@/components/kpr/KprDetailClient';

export const dynamic = 'force-dynamic';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getServerNowMs(): number {
  return Date.now();
}

export default async function KprDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const { id } = await params;

  if (!id || !UUID_REGEX.test(id)) notFound();

  const nowMs = getServerNowMs();
  const data = await TransactionsReadService.getKprDetail(user, id);
  if (!data) notFound();

  return (
    <KprDetailClient
      userRole={user.systemRole}
      {...data}
      defaultTodayDateStr={getJakartaTodayDateString(nowMs)}
      defaultTopupDueDateStr={getJakartaTodayDateString(
        nowMs + 7 * 24 * 60 * 60 * 1000
      )}
      defaultAkadDateTimeLocal={getJakartaNowDateTimeLocalValue(
        nowMs + 3 * 24 * 60 * 60 * 1000
      )}
    />
  );
}
