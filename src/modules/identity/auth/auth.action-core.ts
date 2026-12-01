import type { DemoLoginConfig } from '@/lib/env/demo-login-env';
import { demoRoleMatchesProfile, resolveDemoLoginEmail } from './demo-login';
import { loginFormSchema } from './auth.schemas';
import type { AuthActionResult } from './auth.actions';

interface LoginProfile {
  id: string;
  full_name: string | null;
  system_role: string;
  is_active: boolean;
}

export interface LoginAuthService {
  signInWithPassword(credentials: {
    email: string;
    password: string;
  }): Promise<{ userId: string } | null>;
  getProfile(userId: string): Promise<LoginProfile | null>;
  signOut(): Promise<void>;
}

export interface LoginActionDependencies {
  createAuthService: () => Promise<LoginAuthService>;
  getDemoLoginConfig: () => DemoLoginConfig;
  revalidatePath: (path: string, type: 'layout') => void | Promise<void>;
  redirect: (path: string) => never;
}

export async function loginWithEmailPasswordActionWithDependencies(
  _prevState: AuthActionResult | null,
  formData: FormData,
  dependencies: LoginActionDependencies
): Promise<AuthActionResult> {
  const rawInput = {
    email: formData.get('email') || undefined,
    demoRole: formData.get('demoRole') || undefined,
    password: formData.get('password'),
    redirectTo: formData.get('redirectTo') ?? '/dashboard',
  };

  const parsed = loginFormSchema.safeParse(rawInput);

  if (!parsed.success) {
    return {
      success: false,
      message: 'Mohon periksa kembali email dan password yang Anda masukkan.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const { password, redirectTo, demoRole } = parsed.data;
  let email = parsed.data.email;

  if (demoRole) {
    const demoLoginConfig = dependencies.getDemoLoginConfig();
    if (!demoLoginConfig.enabled) {
      return {
        success: false,
        message: 'Login role demo sedang dinonaktifkan. Gunakan email kerja Anda.',
      };
    }

    email = resolveDemoLoginEmail(demoRole, demoLoginConfig.emails) ?? undefined;
    if (!email) {
      return {
        success: false,
        message: 'Role demo tidak valid. Silakan pilih Admin, Supervisor, atau Sales.',
      };
    }
  }

  if (!email) {
    return {
      success: false,
      message: 'Email kerja atau role demo wajib dipilih.',
    };
  }

  const authService = await dependencies.createAuthService();
  const authUser = await authService.signInWithPassword({
    email,
    password,
  });

  if (!authUser) {
    return {
      success: false,
      message: 'Email atau password salah. Pastikan akun Anda telah terdaftar oleh Admin.',
    };
  }

  const profile = await authService.getProfile(authUser.userId);

  if (!profile) {
    await authService.signOut();
    return {
      success: false,
      message: 'Profil staf tidak ditemukan di database FIM-Property. Hubungi Administrator.',
    };
  }

  if (!profile.is_active) {
    await authService.signOut();
    return {
      success: false,
      message: 'Akun Anda berstatus nonaktif (Inactive). Hubungi Administrator FIM-Property.',
    };
  }

  if (demoRole && !demoRoleMatchesProfile(demoRole, profile.system_role)) {
    await authService.signOut();
    return {
      success: false,
      message: 'Akun demo tidak sesuai dengan role yang dipilih. Hubungi Administrator.',
    };
  }

  await dependencies.revalidatePath('/', 'layout');
  dependencies.redirect(redirectTo);
}
