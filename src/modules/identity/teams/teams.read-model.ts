export interface ActiveTeamMembershipRow {
  profile_id: string;
  team_id: string;
  membership_role: string;
  is_active: boolean;
}

export function mapActiveTeamMemberships(
  rows: ActiveTeamMembershipRow[]
): Map<string, ActiveTeamMembershipRow> {
  return new Map(rows.filter((row) => row.is_active).map((row) => [row.profile_id, row]));
}
