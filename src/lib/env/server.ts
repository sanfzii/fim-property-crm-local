// Lokasi: src/lib/env/server.ts
// Level Topologis: L0 (Core Infrastructure — Server-Only Environment Validator)

import 'server-only';
import { z } from 'zod';
import { getPublicEnv } from './client';
import {
  parseDemoLoginConfig,
  type DemoLoginConfig,
} from './demo-login-env';

export {
  getDatabaseEnv,
  parseDatabaseEnv,
  type DatabaseEnv,
} from './database';

const serverOnlyEnvSchema = z.object({
  CRON_SECRET: z
    .string()
    .min(32, 'fim2026_kunci_rahasia_cron_panjang_aman_463799'),
  /**
   * Keputusan Bisnis Final (TC-01A — PRD v1.1 & File 02 v1.4–06 v1.1):
   * Unit pada transaksi KPR dengan pencairan bertahap berubah menjadi SOLD
   * hanya saat pencairan mencapai 100% (FULLY_DISBURSED).
   */
  KPR_SOLD_POLICY_MODE: z.literal('TC-01A').default('TC-01A'),
});

export type { DemoLoginConfig } from './demo-login-env';

export type ServerEnv = ReturnType<typeof getPublicEnv> & z.infer<typeof serverOnlyEnvSchema>;

let cachedServerEnv: ServerEnv | null = null;
let cachedDemoLoginConfig: DemoLoginConfig | null = null;

export function getDemoLoginConfig(): DemoLoginConfig {
  if (cachedDemoLoginConfig) {
    return cachedDemoLoginConfig;
  }

  cachedDemoLoginConfig = parseDemoLoginConfig({
    DEMO_LOGIN_ENABLED: process.env.DEMO_LOGIN_ENABLED,
    DEMO_ADMIN_EMAIL: process.env.DEMO_ADMIN_EMAIL,
    DEMO_SUPERVISOR_EMAIL: process.env.DEMO_SUPERVISOR_EMAIL,
    DEMO_SALES_EMAIL: process.env.DEMO_SALES_EMAIL,
  });

  return cachedDemoLoginConfig;
}

export function getServerEnv(): ServerEnv {
  if (cachedServerEnv) {
    return cachedServerEnv;
  }

  const publicEnv = getPublicEnv();
  const parsed = serverOnlyEnvSchema.safeParse({
    CRON_SECRET: process.env.CRON_SECRET,
    KPR_SOLD_POLICY_MODE: process.env.KPR_SOLD_POLICY_MODE ?? 'TC-01A',
  });

  if (!parsed.success) {
    const formattedErrors = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`[SERVER_ENV_CONFIGURATION_ERROR] Konfigurasi environment server tidak valid: ${formattedErrors}`);
  }

  cachedServerEnv = {
    ...publicEnv,
    ...parsed.data,
  };

  return cachedServerEnv;
}
