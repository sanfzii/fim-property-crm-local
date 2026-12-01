// Lokasi: src/app/(protected)/leads/[id]/page.tsx
// Server Component Halaman Detail Lead

import { notFound } from 'next/navigation';
import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { LeadsReadService } from '@/modules/crm/leads/leads.read.service';
import { LeadDetailClient } from '@/components/leads/LeadDetailClient';

export const dynamic = 'force-dynamic';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LeadDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const { id } = await params;
  if (!id || !UUID_REGEX.test(id)) notFound();

  const data = await LeadsReadService.getDetail(user, id);
  if (!data) notFound();

  return <LeadDetailClient userRole={user.systemRole} {...data} />;
}
