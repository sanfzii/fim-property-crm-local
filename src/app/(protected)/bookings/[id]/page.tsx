// Lokasi: src/app/(protected)/bookings/[id]/page.tsx
// Server Component Halaman Detail Booking

import { notFound } from 'next/navigation';
import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { TransactionsReadService } from '@/modules/transactions/transactions.read.service';
import { BookingDetailClient } from '@/components/bookings/BookingDetailClient';

export const dynamic = 'force-dynamic';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getServerNowMs(): number {
  return Date.now();
}

export default async function BookingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const { id } = await params;

  if (!id || !UUID_REGEX.test(id)) notFound();

  const data = await TransactionsReadService.getBookingDetail(user, id);
  if (!data) notFound();

  return (
    <BookingDetailClient
      userRole={user.systemRole}
      {...data}
      referenceNowMs={getServerNowMs()}
    />
  );
}
