// Lokasi: src/app/(protected)/site-visits/page.tsx
// Server Component Halaman Survei Lokasi

import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { SiteVisitsService } from '@/modules/crm/site-visits/site-visits.service';
import { SiteVisitsWorkspaceClient } from '@/components/site-visits/SiteVisitsWorkspaceClient';

export const dynamic = 'force-dynamic';

export default async function SiteVisitsPage() {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const workspace = await SiteVisitsService.getWorkspace(user);

  return (
    <SiteVisitsWorkspaceClient
      userRole={user.systemRole}
      siteVisits={workspace.siteVisits}
      leads={workspace.leads}
      projects={workspace.projects}
      availableUnits={workspace.availableUnits}
    />
  );
}
