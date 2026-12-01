// Lokasi: src/app/(protected)/kpr/page.tsx
// Server Component Halaman Daftar Pengajuan KPR

import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { TransactionsReadService } from '@/modules/transactions/transactions.read.service';
import { KprWorkspaceClient } from '@/components/kpr/KprWorkspaceClient';

export const dynamic = 'force-dynamic';

export default async function KprListPage() {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const applications = await TransactionsReadService.listKpr(user);

  return <KprWorkspaceClient applications={applications} />;
}
