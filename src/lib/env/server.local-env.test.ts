import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseDatabaseEnv } from './database';

describe('parseDatabaseEnv', () => {
  it('requires a local runtime database URL and validates auth/storage settings', () => {
    assert.deepEqual(
      parseDatabaseEnv({
        DATABASE_URL: 'postgresql://fim_runtime:secret@localhost:5432/fim_property',
        DATABASE_ADMIN_URL: 'postgresql://fim_admin:secret@localhost:5432/fim_property',
        AUTH_COOKIE_NAME: 'fim_session',
        AUTH_SESSION_TTL_SECONDS: '28800',
        STORAGE_ROOT: '.data/private-documents',
      }),
      {
        DATABASE_URL: 'postgresql://fim_runtime:secret@localhost:5432/fim_property',
        DATABASE_ADMIN_URL: 'postgresql://fim_admin:secret@localhost:5432/fim_property',
        AUTH_COOKIE_NAME: 'fim_session',
        AUTH_SESSION_TTL_SECONDS: 28800,
        STORAGE_ROOT: '.data/private-documents',
      }
    );
  });

  it('rejects a missing or invalid local database URL', () => {
    assert.throws(
      () => parseDatabaseEnv({ DATABASE_URL: 'not-a-url' }),
      /DATABASE_ENV_CONFIGURATION_ERROR/
    );
  });
});
