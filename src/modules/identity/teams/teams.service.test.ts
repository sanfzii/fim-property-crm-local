import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapActiveTeamMemberships } from './teams.read-model';

describe('team read model', () => {
  it('lists active team memberships keyed by profile', () => {
    const result = mapActiveTeamMemberships([
      {
        profile_id: 'profile-1',
        team_id: 'team-1',
        membership_role: 'TEAM_SALES',
        is_active: true,
      },
      {
        profile_id: 'profile-2',
        team_id: 'team-old',
        membership_role: 'TEAM_SALES',
        is_active: false,
      },
    ]);

    assert.deepEqual(result.get('profile-1'), {
      profile_id: 'profile-1',
      team_id: 'team-1',
      membership_role: 'TEAM_SALES',
      is_active: true,
    });
    assert.equal(result.has('profile-2'), false);
  });
});
