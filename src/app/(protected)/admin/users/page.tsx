// Lokasi: src/app/(protected)/admin/users/page.tsx
// Server Component Halaman Manajemen Pengguna

import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { ProfilesService } from '@/modules/identity/profiles/profiles.service';
import {
  UsersManagementClient,
  type AdminStaffListItem,
} from '@/components/admin/UsersManagementClient';

export const dynamic = 'force-dynamic';

export default async function AdminUsersPage() {
  const user = await requirePageAuth(['ADMIN']);
  const {
    profiles: profilesData,
    memberships: membershipsData,
    teams: teamsData,
    activeLeadOwners,
    activeBookingOwners,
  } = await ProfilesService.getAdminWorkspace(user);

  const teamMap = new Map(teamsData.map((team) => [team.id, team]));
  const activeMembershipByProfile = new Map(
    membershipsData.map((membership) => [membership.profile_id, membership])
  );

  const activeLeadsCountBySales = new Map<string, number>();
  for (const lead of activeLeadOwners) {
    activeLeadsCountBySales.set(
      lead.assigned_sales_id,
      (activeLeadsCountBySales.get(lead.assigned_sales_id) ?? 0) + 1
    );
  }

  const activeBookingsCountBySales = new Map<string, number>();
  for (const booking of activeBookingOwners) {
    activeBookingsCountBySales.set(
      booking.current_sales_id,
      (activeBookingsCountBySales.get(booking.current_sales_id) ?? 0) + 1
    );
  }

  const staffList: AdminStaffListItem[] = profilesData.map((profile) => {
    const membership = activeMembershipByProfile.get(profile.id);
    const team = membership ? teamMap.get(membership.team_id) : undefined;

    return {
      id: profile.id,
      fullName: profile.full_name,
      email: profile.email,
      phone: profile.phone,
      systemRole: profile.system_role,
      isActive: profile.is_active,
      activeTeamId: team?.id ?? null,
      activeTeamCode: team?.code ?? null,
      activeTeamName: team?.name ?? null,
      membershipRole: membership?.membership_role ?? null,
      activeLeadsCount: activeLeadsCountBySales.get(profile.id) ?? 0,
      activeBookingsCount: activeBookingsCountBySales.get(profile.id) ?? 0,
      createdAt: profile.created_at,
    };
  });

  return (
    <UsersManagementClient
      currentAdminId={user.userId}
      staffList={staffList}
    />
  );
}
