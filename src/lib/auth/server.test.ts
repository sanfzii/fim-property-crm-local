import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveAuthenticatedContext } from './server-core';

describe('local authenticated session context', () => {
  it('returns null when the cookie has no valid session', async () => {
    const context = await resolveAuthenticatedContext({
      rawToken: 'expired-token',
      findSession: async () => null,
      loadContext: async () => {
        throw new Error('must not load context');
      },
    });

    assert.equal(context, null);
  });

  it('loads the profile and active team context for a valid session', async () => {
    const context = await resolveAuthenticatedContext({
      rawToken: 'valid-token',
      findSession: async () => ({
        id: 'session-1',
        userId: '11111111-1111-4111-8111-111111111111',
        expiresAt: '2026-11-25T11:00:00.000Z',
      }),
      loadContext: async (userId) => ({
        userId,
        email: 'staff@example.com',
        fullName: 'Staff User',
        systemRole: 'SALES',
        isActive: true,
        activeTeamId: '22222222-2222-4222-8222-222222222222',
        activeTeamCode: 'TIM-01',
        activeTeamName: 'Tim 01',
        membershipRole: 'TEAM_SALES',
      }),
    });

    assert.equal(context?.userId, '11111111-1111-4111-8111-111111111111');
    assert.equal(context?.activeTeamCode, 'TIM-01');
  });
});
