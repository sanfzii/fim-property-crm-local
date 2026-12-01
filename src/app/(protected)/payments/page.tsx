// Lokasi: src/app/(protected)/payments/page.tsx
// Server Component Halaman Pusat Pembayaran, Verifikasi SLA & Refund

import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { TransactionsReadService } from '@/modules/transactions/transactions.read.service';
import { PaymentsWorkspaceClient } from '@/components/payments/PaymentsWorkspaceClient';

export const dynamic = 'force-dynamic';

function getServerNowMs(): number {
  return Date.now();
}

export default async function PaymentsPage() {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const workspace = await TransactionsReadService.getPaymentsWorkspace(user);

  return (
    <PaymentsWorkspaceClient
      userRole={user.systemRole}
      records={workspace.records}
      schedules={workspace.schedules}
      refunds={workspace.refunds}
      referenceNowMs={getServerNowMs()}
    />
  );
}
