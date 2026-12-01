import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  loginWithEmailPasswordActionWithDependencies,
  type LoginActionDependencies,
} from './auth.action-core';

const demoConfig = {
  enabled: true,
  emails: {
    ADMIN: 'admin@example.com',
    SUPERVISOR: 'supervisor@example.com',
    SALES: 'sales@example.com',
  },
} as const;

class RedirectSignal extends Error {
  constructor(readonly path: string) {
    super(`redirected to ${path}`);
  }
}

function createAuthService(profile: { system_role: string; is_active: boolean }) {
  const calls = {
    signIn: [] as Array<{ email: string; password: string }>,
    signOut: 0,
  };

  const service = {
    async signInWithPassword(credentials: { email: string; password: string }) {
      calls.signIn.push(credentials);
      return { userId: 'user-1' };
    },
    async getProfile() {
      return {
        id: 'user-1',
        full_name: 'Demo User',
        system_role: profile.system_role,
        is_active: profile.is_active,
      };
    },
    async signOut() {
      calls.signOut += 1;
    },
  };

  return { service, calls };
}

function makeDependencies(
  service: ReturnType<typeof createAuthService>['service'],
  overrides: Partial<LoginActionDependencies> = {}
): LoginActionDependencies {
  return {
    createAuthService: async () => service,
    getDemoLoginConfig: () => demoConfig,
    revalidatePath: () => undefined,
    redirect: (path: string): never => {
      throw new RedirectSignal(path);
    },
    ...overrides,
  };
}

function formData(values: Record<string, string>) {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
}

describe('loginWithEmailPasswordAction', () => {
  it('rejects demo login while disabled without contacting the local auth service', async () => {
    const { service, calls } = createAuthService({ system_role: 'ADMIN', is_active: true });
    const dependencies = makeDependencies(service, {
      getDemoLoginConfig: () => ({ ...demoConfig, enabled: false }),
    });

    const result = await loginWithEmailPasswordActionWithDependencies(
      null,
      formData({ demoRole: 'ADMIN', password: 'secret123' }),
      dependencies
    );

    assert.equal(result.success, false);
    assert.match(result.message, /dinonaktifkan/i);
    assert.equal(calls.signIn.length, 0);
  });

  it('rejects an unknown demo role before contacting the local auth service', async () => {
    const { service, calls } = createAuthService({ system_role: 'ADMIN', is_active: true });

    const result = await loginWithEmailPasswordActionWithDependencies(
      null,
      formData({ demoRole: 'MANAGER', password: 'secret123' }),
      makeDependencies(service)
    );

    assert.equal(result.success, false);
    assert.match(result.message, /periksa kembali/i);
    assert.equal(calls.signIn.length, 0);
  });

  it('signs out when the selected demo role does not match the profile', async () => {
    const { service, calls } = createAuthService({ system_role: 'SALES', is_active: true });

    const result = await loginWithEmailPasswordActionWithDependencies(
      null,
      formData({ demoRole: 'ADMIN', password: 'secret123' }),
      makeDependencies(service)
    );

    assert.equal(result.success, false);
    assert.match(result.message, /tidak sesuai/i);
    assert.equal(calls.signOut, 1);
  });

  it('signs out and rejects an inactive selected demo account', async () => {
    const { service, calls } = createAuthService({ system_role: 'ADMIN', is_active: false });

    const result = await loginWithEmailPasswordActionWithDependencies(
      null,
      formData({ demoRole: 'ADMIN', password: 'secret123' }),
      makeDependencies(service)
    );

    assert.equal(result.success, false);
    assert.match(result.message, /nonaktif/i);
    assert.equal(calls.signOut, 1);
  });

  it('uses the typed email for regular login and redirects after success', async () => {
    const { service, calls } = createAuthService({ system_role: 'ADMIN', is_active: true });
    let revalidated = false;

    await assert.rejects(
      loginWithEmailPasswordActionWithDependencies(
        null,
        formData({ email: 'staff@example.com', password: 'secret123' }),
        makeDependencies(service, {
          revalidatePath: () => {
            revalidated = true;
          },
        })
      ),
      (error: unknown) => error instanceof RedirectSignal && error.path === '/dashboard'
    );

    assert.deepEqual(calls.signIn, [{ email: 'staff@example.com', password: 'secret123' }]);
    assert.equal(revalidated, true);
  });
});
