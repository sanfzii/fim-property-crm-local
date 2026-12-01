// Lokasi: src/app/(protected)/catalog/page.tsx
// Server Component Halaman Katalog Properti, Matriks Unit & Promo

import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { CatalogService } from '@/modules/catalog/catalog.service';
import { CatalogWorkspaceClient } from '@/components/catalog/CatalogWorkspaceClient';

export const dynamic = 'force-dynamic';

export default async function CatalogPage() {
  const user = await requirePageAuth(['ADMIN', 'SUPERVISOR', 'SALES']);
  const [units, workspace] = await Promise.all([
    CatalogService.listUnitCatalog(),
    CatalogService.getWorkspaceData(),
  ]);

  return (
    <CatalogWorkspaceClient
      userRole={user.systemRole}
      units={units}
      developers={workspace.developers}
      projects={workspace.projects}
      propertyTypes={workspace.propertyTypes}
      promotions={workspace.promotions}
      priceHistories={workspace.priceHistories}
    />
  );
}
