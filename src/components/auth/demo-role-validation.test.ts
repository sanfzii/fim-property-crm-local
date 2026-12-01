import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getDemoRoleValidationMessage } from './demo-role-validation';

describe('demo role selection validation', () => {
  it('requires a role before submitting demo login', () => {
    assert.equal(getDemoRoleValidationMessage(true, null), 'Pilih role demo sebelum melanjutkan.');
  });

  it('allows regular login and a selected demo role', () => {
    assert.equal(getDemoRoleValidationMessage(false, null), null);
    assert.equal(getDemoRoleValidationMessage(true, 'ADMIN'), null);
  });
});
