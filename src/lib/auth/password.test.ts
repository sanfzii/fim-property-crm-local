import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from './password';

describe('local password hashing', () => {
  it('creates a salted hash and verifies only the original password', async () => {
    const firstHash = await hashPassword('FimDemo2026!');
    const secondHash = await hashPassword('FimDemo2026!');

    assert.notEqual(firstHash, secondHash);
    assert.equal(await verifyPassword('FimDemo2026!', firstHash), true);
    assert.equal(await verifyPassword('wrong-password', firstHash), false);
  });

  it('rejects malformed or unsupported encoded hashes', async () => {
    assert.equal(await verifyPassword('FimDemo2026!', 'not-a-valid-hash'), false);
    assert.equal(await verifyPassword('FimDemo2026!', 'v0$1$bad$hash'), false);
  });
});
