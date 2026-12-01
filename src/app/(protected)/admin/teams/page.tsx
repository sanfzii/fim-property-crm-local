// Lokasi: src/app/(protected)/admin/teams/page.tsx
// Server Component Halaman Manajemen Tim Penjualan

import { requirePageAuth } from '@/modules/identity/auth/auth.guards';
import { TeamsService } from '@/modules/identity/teams/teams.service';
import {
  TeamsManagementClient,
  type AdminTeamCardDto,
  type TeamActiveMemberDto,
  type TeamMembershipHistoryDto,
  type AssignableStaffDto,
} from '@/components/admin/TeamsManagementClient';

export const dynamic = 'force-dynamic';

export default async function AdminTeamsPage() {
  const user = await requirePageAuth(['ADMIN']);
  const { teams: teamsData, memberships: membershipsData, profiles: profilesData } =
    await TeamsService.getManagementData(user);

  const profileMap = new Map(profilesData.map((profile) => [profile.id, profile]));
  const teamMap = new Map(teamsData.map((team) => [team.id, team]));
  const activeMembershipByProfile = new Map(
    membershipsData.filter((membership) => membership.is_active).map((membership) => [membership.profile_id, membership])
  );

  const teams: AdminTeamCardDto[] = teamsData.map((team) => {
    const activeInTeam = membershipsData.filter(
      (membership) => membership.team_id === team.id && membership.is_active
    );
    const supRow = activeInTeam.find(
      (membership) => membership.membership_role === 'TEAM_SUPERVISOR'
    );
    const supProfile = supRow ? profileMap.get(supRow.profile_id) : undefined;

    const supervisor: TeamActiveMemberDto | null =
      supRow && supProfile
        ? {
            membershipId: supRow.id,
            profileId: supProfile.id,
            fullName: supProfile.full_name,
            email: supProfile.email,
            phone: supProfile.phone,
            membershipRole: 'TEAM_SUPERVISOR',
            joinedAt: supRow.joined_at,
            notes: supRow.notes,
          }
        : null;

    const salesMembers: TeamActiveMemberDto[] = activeInTeam
      .filter((membership) => membership.membership_role === 'TEAM_SALES')
      .map((membership) => {
        const profile = profileMap.get(membership.profile_id);
        return {
          membershipId: membership.id,
          profileId: membership.profile_id,
          fullName: profile?.full_name ?? 'Anggota Sales',
          email: profile?.email ?? '-',
          phone: profile?.phone ?? '-',
          membershipRole: 'TEAM_SALES' as const,
          joinedAt: membership.joined_at,
          notes: membership.notes,
        };
      });

    return {
      id: team.id,
      code: team.code,
      name: team.name,
      description: team.description,
      isActive: team.is_active,
      supervisor,
      salesMembers,
    };
  });

  const assignableStaff: AssignableStaffDto[] = profilesData
    .filter(
      (profile) =>
        profile.is_active &&
        (profile.system_role === 'SUPERVISOR' || profile.system_role === 'SALES')
    )
    .map((profile) => {
      const activeMembership = activeMembershipByProfile.get(profile.id);
      const currentTeam = activeMembership
        ? teamMap.get(activeMembership.team_id)
        : undefined;
      return {
        id: profile.id,
        fullName: profile.full_name,
        email: profile.email,
        systemRole: profile.system_role,
        currentTeamCode: currentTeam?.code ?? null,
        currentTeamName: currentTeam?.name ?? null,
      };
    });

  const membershipHistory: TeamMembershipHistoryDto[] = membershipsData.map(
    (membership) => {
      const team = teamMap.get(membership.team_id);
      const profile = profileMap.get(membership.profile_id);
      return {
        id: membership.id,
        teamCode: team?.code ?? '-',
        teamName: team?.name ?? 'Tim Penjualan',
        staffName: profile?.full_name ?? 'Staf Internal',
        staffEmail: profile?.email ?? '-',
        membershipRole: membership.membership_role,
        isActive: membership.is_active,
        joinedAt: membership.joined_at,
        leftAt: membership.left_at,
        notes: membership.notes,
      };
    }
  );

  return (
    <TeamsManagementClient
      teams={teams}
      assignableStaff={assignableStaff}
      membershipHistory={membershipHistory}
    />
  );
}
