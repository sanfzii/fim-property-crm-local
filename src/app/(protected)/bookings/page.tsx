// Lokasi: src/app/(protected)/bookings/page.tsx
// Server Component Halaman Daftar Booking & Reservasi

import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { TransactionsReadService } from '@/modules/transactions/transactions.read.service';
import { BookingsWorkspaceClient } from '@/components/bookings/BookingsWorkspaceClient';

export const dynamic = 'force-dynamic';

function getServerNowMs(): number {
  return Date.now();
}

export default async function BookingsPage() {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const bookings = await TransactionsReadService.listBookings(user);

  return (
    <BookingsWorkspaceClient
      bookings={bookings}
      referenceNowMs={getServerNowMs()}
    />
  );
}
