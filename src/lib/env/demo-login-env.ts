import { z } from 'zod';

const DEFAULT_DEMO_LOGIN_EMAILS = {
  ADMIN: 'ichsan.admin@fimproperty.local',
  SUPERVISOR: 'muzayin.spv@fimproperty.local',
  SALES: 'fariz.sales@fimproperty.local',
} as const;

const demoLoginFlagSchema = z.enum(['true', 'false']);

const enabledDemoLoginEnvSchema = z.object({
  DEMO_LOGIN_ENABLED: demoLoginFlagSchema,
  DEMO_ADMIN_EMAIL: z.string().email(),
  DEMO_SUPERVISOR_EMAIL: z.string().email(),
  DEMO_SALES_EMAIL: z.string().email(),
});

export interface DemoLoginConfig {
  enabled: boolean;
  emails: {
    ADMIN: string;
    SUPERVISOR: string;
    SALES: string;
  };
}

export interface DemoLoginEnvironment {
  DEMO_LOGIN_ENABLED?: string;
  DEMO_ADMIN_EMAIL?: string;
  DEMO_SUPERVISOR_EMAIL?: string;
  DEMO_SALES_EMAIL?: string;
}

function configurationError(error: z.ZodError): Error {
  const formattedErrors = error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  return new Error(
    `[DEMO_LOGIN_ENV_CONFIGURATION_ERROR] Konfigurasi login demo tidak valid: ${formattedErrors}`
  );
}

export function parseDemoLoginConfig(
  raw: DemoLoginEnvironment,
  nodeEnv = process.env.NODE_ENV
): DemoLoginConfig {
  const enabledDefault = nodeEnv === 'production' ? 'false' : 'true';
  const enabledResult = demoLoginFlagSchema.safeParse(
    raw.DEMO_LOGIN_ENABLED ?? enabledDefault
  );

  if (!enabledResult.success) {
    throw configurationError(enabledResult.error);
  }

  if (enabledResult.data === 'false') {
    return {
      enabled: false,
      emails: { ...DEFAULT_DEMO_LOGIN_EMAILS },
    };
  }

  const parsed = enabledDemoLoginEnvSchema.safeParse({
    DEMO_LOGIN_ENABLED: enabledResult.data,
    DEMO_ADMIN_EMAIL: raw.DEMO_ADMIN_EMAIL ?? DEFAULT_DEMO_LOGIN_EMAILS.ADMIN,
    DEMO_SUPERVISOR_EMAIL:
      raw.DEMO_SUPERVISOR_EMAIL ?? DEFAULT_DEMO_LOGIN_EMAILS.SUPERVISOR,
    DEMO_SALES_EMAIL: raw.DEMO_SALES_EMAIL ?? DEFAULT_DEMO_LOGIN_EMAILS.SALES,
  });

  if (!parsed.success) {
    throw configurationError(parsed.error);
  }

  return {
    enabled: true,
    emails: {
      ADMIN: parsed.data.DEMO_ADMIN_EMAIL.trim().toLowerCase(),
      SUPERVISOR: parsed.data.DEMO_SUPERVISOR_EMAIL.trim().toLowerCase(),
      SALES: parsed.data.DEMO_SALES_EMAIL.trim().toLowerCase(),
    },
  };
}
