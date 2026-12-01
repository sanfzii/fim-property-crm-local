// Lokasi: src/modules/identity/auth/auth.actions.ts
// Layer 3: Application Entry Layer (Server Actions untuk Login & Logout)

'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getDemoLoginConfig } from '@/lib/env/server';
import { createLocalAuthService } from '@/lib/auth/server';
import {
  loginWithEmailPasswordActionWithDependencies,
  type LoginActionDependencies,
} from './auth.action-core';

export interface AuthActionResult {
  success: boolean;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export type { LoginActionDependencies } from './auth.action-core';

/**
 * Server Action untuk memproses login staf internal FIM-Property.
 * Verifikasi detail berada di auth.action-core agar alur dapat diuji tanpa
 * mengimpor runtime server-only ke test runner.
 */
export async function loginWithEmailPasswordAction(
  prevState: AuthActionResult | null,
  formData: FormData
): Promise<AuthActionResult> {
  const dependencies: LoginActionDependencies = {
    createAuthService: async () => createLocalAuthService(),
    getDemoLoginConfig,
    revalidatePath,
    redirect,
  };

  return loginWithEmailPasswordActionWithDependencies(prevState, formData, dependencies);
}

/**
 * Server Action untuk mengakhiri sesi pengguna (Logout) secara aman.
 */
export async function logoutAction(): Promise<void> {
  const authService = await createLocalAuthService();
  await authService.signOut();
  revalidatePath('/', 'layout');
  redirect('/login');
}
