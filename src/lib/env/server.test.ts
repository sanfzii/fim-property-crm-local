import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseDemoLoginConfig } from './demo-login-env';

describe('parseDemoLoginConfig', () => {
  it('does not validate demo emails when the feature is disabled', () => {
    const result = parseDemoLoginConfig(
      {
        DEMO_LOGIN_ENABLED: 'false',
        DEMO_ADMIN_EMAIL: 'not-an-email',
        DEMO_SUPERVISOR_EMAIL: '',
        DEMO_SALES_EMAIL: 'also-invalid',
      },
      'production'
    );

    assert.deepEqual(result, {
      enabled: false,
      emails: {
        ADMIN: 'ichsan.admin@fimproperty.local',
        SUPERVISOR: 'muzayin.spv@fimproperty.local',
        SALES: 'fariz.sales@fimproperty.local',
      },
    });
  });

  it('validates configured demo emails when the feature is enabled', () => {
    assert.throws(
      () =>
        parseDemoLoginConfig(
          {
            DEMO_LOGIN_ENABLED: 'true',
            DEMO_ADMIN_EMAIL: 'not-an-email',
          },
          'development'
        ),
      /DEMO_LOGIN_ENV_CONFIGURATION_ERROR/
    );
  });
});
