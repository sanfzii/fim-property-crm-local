import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loginFormSchema } from './auth.schemas';

describe('loginFormSchema', () => {
  it('accepts demo role login without an email', () => {
    const result = loginFormSchema.safeParse({
      demoRole: 'ADMIN',
      password: 'FimDemo2026!',
    });

    assert.equal(result.success, true);
    if (result.success) {
      assert.equal(result.data.demoRole, 'ADMIN');
      assert.equal(result.data.email, undefined);
    }
  });

  it('accepts regular email login without a demo role', () => {
    const result = loginFormSchema.safeParse({
      email: 'staff@example.com',
      password: 'secret123',
    });

    assert.equal(result.success, true);
    if (result.success) {
      assert.equal(result.data.email, 'staff@example.com');
      assert.equal(result.data.demoRole, undefined);
    }
  });

  it('requires either a valid demo role or an email', () => {
    assert.equal(loginFormSchema.safeParse({ password: 'secret123' }).success, false);
    assert.equal(
      loginFormSchema.safeParse({ demoRole: 'MANAGER', password: 'secret123' }).success,
      false
    );
  });
});
