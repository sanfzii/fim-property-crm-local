import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  demoRoleMatchesProfile,
  isDemoLoginRole,
  resolveDemoLoginEmail,
} from './demo-login';

const emails = {
  ADMIN: 'admin@example.com',
  SUPERVISOR: 'supervisor@example.com',
  SALES: 'sales@example.com',
} as const;

describe('demo login role mapping', () => {
  it('resolves each supported role to its configured demo email', () => {
    assert.equal(resolveDemoLoginEmail('ADMIN', emails), emails.ADMIN);
    assert.equal(resolveDemoLoginEmail('SUPERVISOR', emails), emails.SUPERVISOR);
    assert.equal(resolveDemoLoginEmail('SALES', emails), emails.SALES);
  });

  it('rejects unknown or empty role values', () => {
    assert.equal(isDemoLoginRole('MANAGER'), false);
    assert.equal(resolveDemoLoginEmail('MANAGER', emails), null);
    assert.equal(resolveDemoLoginEmail('', emails), null);
    assert.equal(resolveDemoLoginEmail(undefined, emails), null);
  });

  it('accepts only a profile role matching the selected demo role', () => {
    assert.equal(demoRoleMatchesProfile('ADMIN', 'ADMIN'), true);
    assert.equal(demoRoleMatchesProfile('SUPERVISOR', 'SALES'), false);
  });
});
