// Lokasi: src/app/(protected)/deals/page.tsx
// Server Component Halaman Deals & Kontrak 3 Dimensi

import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { TransactionsReadService } from '@/modules/transactions/transactions.read.service';
import { DealsWorkspaceClient } from '@/components/deals/DealsWorkspaceClient';

export const dynamic = 'force-dynamic';

export default async function DealsPage() {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const deals = await TransactionsReadService.listDeals(user);

  return <DealsWorkspaceClient userRole={user.systemRole} deals={deals} />;
}
