import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { FinanceService } from '@/modules/finance/finance.service';
import { FinanceManagementClient } from '@/components/admin/FinanceManagementClient';

export const dynamic = 'force-dynamic';

export default async function AdminFinancePage() {
  const user = await requirePageAuth(['ADMIN']);
  const data = await FinanceService.getAdminWorkspace(user);
  return <FinanceManagementClient data={data} />;
}
