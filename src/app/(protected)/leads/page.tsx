// Lokasi: src/app/(protected)/leads/page.tsx
// Server Component Halaman Daftar Leads & Pipeline Kanban

import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { LeadsService } from '@/modules/crm/leads/leads.service';
import { LeadsWorkspaceClient } from '@/components/leads/LeadsWorkspaceClient';

export const dynamic = 'force-dynamic';

export default async function LeadsPage() {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const workspace = await LeadsService.getWorkspace(user);

  return (
    <LeadsWorkspaceClient
      userRole={user.systemRole}
      userId={user.userId}
      userActiveTeamId={user.activeTeamId}
      leads={workspace.leads}
      projects={workspace.projects}
      propertyTypes={workspace.propertyTypes}
      teams={workspace.teams}
      salesOptions={workspace.salesOptions}
    />
  );
}
