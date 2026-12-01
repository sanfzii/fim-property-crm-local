import { z } from 'zod';

const databaseEnvSchema = z.object({
  DATABASE_URL: z.string().url(),
  DATABASE_ADMIN_URL: z.string().url().optional(),
  AUTH_COOKIE_NAME: z.string().min(1).default('fim_session'),
  AUTH_SESSION_TTL_SECONDS: z.coerce.number().int().min(300).max(2_592_000).default(28_800),
  STORAGE_ROOT: z.string().min(1).default('.data/private-documents'),
});

export type DatabaseEnv = z.infer<typeof databaseEnvSchema>;

export function parseDatabaseEnv(input: unknown): DatabaseEnv {
  const parsed = databaseEnvSchema.safeParse(input);

  if (!parsed.success) {
    const formattedErrors = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(
      `[DATABASE_ENV_CONFIGURATION_ERROR] Konfigurasi PostgreSQL lokal tidak valid: ${formattedErrors}`
    );
  }

  return parsed.data;
}

export function getDatabaseEnv(): DatabaseEnv {
  return parseDatabaseEnv({
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_ADMIN_URL: process.env.DATABASE_ADMIN_URL,
    AUTH_COOKIE_NAME: process.env.AUTH_COOKIE_NAME,
    AUTH_SESSION_TTL_SECONDS: process.env.AUTH_SESSION_TTL_SECONDS,
    STORAGE_ROOT: process.env.STORAGE_ROOT,
  });
}
