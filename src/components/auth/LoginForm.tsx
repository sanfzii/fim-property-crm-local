// Lokasi: src/components/auth/LoginForm.tsx
// Layer 2: Presentation Layer (Client Component untuk Form Login)

'use client';

import { useActionState, useState, type FormEvent } from 'react';
import { Loader2, LogIn } from 'lucide-react';
import { loginWithEmailPasswordAction, type AuthActionResult } from '@/modules/identity/auth/auth.actions';
import type { DemoLoginRole } from '@/modules/identity/auth/demo-login';
import { getDemoRoleValidationMessage } from './demo-role-validation';

interface LoginFormProps {
  redirectTo?: string;
  enableDemoLogin?: boolean;
}

const DEMO_ROLE_OPTIONS: Array<{
  value: DemoLoginRole;
  label: string;
  description: string;
}> = [
  {
    value: 'ADMIN',
    label: 'Admin',
    description: 'Akses seluruh perusahaan',
  },
  {
    value: 'SUPERVISOR',
    label: 'Supervisor',
    description: 'Akses data tim penjualan',
  },
  {
    value: 'SALES',
    label: 'Sales',
    description: 'Akses prospek dan transaksi pribadi',
  },
];

const initialState: AuthActionResult = {
  success: false,
  message: '',
};

export function LoginForm({
  redirectTo = '/dashboard',
  enableDemoLogin = false,
}: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(
    loginWithEmailPasswordAction,
    initialState
  );
  const [isDemoMode, setIsDemoMode] = useState(enableDemoLogin);
  const [selectedDemoRole, setSelectedDemoRole] = useState<DemoLoginRole | null>(null);
  const [demoRoleError, setDemoRoleError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    const validationMessage = getDemoRoleValidationMessage(isDemoMode, selectedDemoRole);
    if (validationMessage) {
      event.preventDefault();
      setDemoRoleError(validationMessage);
      return;
    }

    setDemoRoleError(null);
  };

  const selectedRoleLabel = DEMO_ROLE_OPTIONS.find(
    (option) => option.value === selectedDemoRole
  )?.label;

  return (
    <form action={formAction} onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
      <input type="hidden" name="redirectTo" value={redirectTo} />

      {state.message && !state.success && (
        <div
          role="alert"
          className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm font-medium text-[#B91C1C]"
        >
          {state.message}
        </div>
      )}

      {isDemoMode ? (
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <p
              id="demo-role-label"
              className="text-[13px] font-medium text-[#0F172A]"
            >
              Pilih Role Demo
            </p>
            <span className="text-[11px] text-[#64748B]">Wajib dipilih</span>
          </div>
          <div
            role="radiogroup"
            aria-labelledby="demo-role-label"
            aria-required="true"
            aria-invalid={demoRoleError ? 'true' : undefined}
            aria-describedby={demoRoleError ? 'demo-role-error' : undefined}
            className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            {DEMO_ROLE_OPTIONS.map((option) => {
              const isSelected = selectedDemoRole === option.value;

              return (
                <label
                  key={option.value}
                  className={`cursor-pointer rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-[#10B981]/30 ${
                    isSelected
                      ? 'border-[#059669] bg-[#ECFDF5] ring-1 ring-[#10B981]/30'
                      : 'border-[#CBD5E1] bg-white hover:border-[#94A3B8] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <input
                    type="radio"
                    name="demoRole"
                    value={option.value}
                    checked={isSelected}
                    onChange={() => {
                      setSelectedDemoRole(option.value);
                      setDemoRoleError(null);
                    }}
                    disabled={isPending}
                    className="sr-only"
                  />
                  <span className="block text-sm font-semibold text-[#0F172A]">
                    {option.label}
                  </span>
                  <span className="mt-1 block text-[11px] leading-4 text-[#64748B]">
                    {option.description}
                  </span>
                </label>
              );
            })}
          </div>
          {demoRoleError && (
            <p id="demo-role-error" role="alert" className="mt-1 text-xs text-[#DC2626]">
              {demoRoleError}
            </p>
          )}
          <p className="mt-2 text-xs text-[#64748B]">
            Password demo yang sama digunakan untuk ketiga role.
          </p>
        </div>
      ) : (
        <div>
          <label
            htmlFor="email"
            className="block text-[13px] font-medium text-[#0F172A]"
          >
            Email Kerja FIM-Property
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            disabled={isPending}
            placeholder="nama@fimproperty.local"
            className="mt-1.5 block h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#0F172A] shadow-2xs transition-colors focus:border-[#059669] focus:ring-2 focus:ring-[#10B981]/20 focus:outline-none disabled:bg-[#F1F5F9]"
          />
          {state.fieldErrors?.email && (
            <p className="mt-1 text-xs text-[#DC2626]">{state.fieldErrors.email[0]}</p>
          )}
        </div>
      )}

      <div>
        <label
          htmlFor="password"
          className="block text-[13px] font-medium text-[#0F172A]"
        >
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          disabled={isPending}
          placeholder="••••••••"
          className="mt-1.5 block h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#0F172A] shadow-2xs transition-colors focus:border-[#059669] focus:ring-2 focus:ring-[#10B981]/20 focus:outline-none disabled:bg-[#F1F5F9]"
        />
        {state.fieldErrors?.password && (
          <p className="mt-1 text-xs text-[#DC2626]">{state.fieldErrors.password[0]}</p>
        )}
      </div>

      <button
        type="submit"
        disabled={isPending}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#14532D] px-4 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-[#0F3F22] active:bg-[#0A2E18] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
            <span>Memverifikasi Kredensial...</span>
          </>
        ) : (
          <>
            <LogIn className="h-4 w-4" strokeWidth={1.75} />
            <span>
              {isDemoMode && selectedRoleLabel
                ? `Masuk sebagai ${selectedRoleLabel}`
                : 'Masuk ke Sistem CRM'}
            </span>
          </>
        )}
      </button>

      {enableDemoLogin && (
        <button
          type="button"
          onClick={() => setIsDemoMode((current) => !current)}
          disabled={isPending}
          className="w-full text-center text-xs font-medium text-[#047857] underline-offset-4 hover:text-[#065F46] hover:underline disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isDemoMode ? 'Gunakan login dengan email kerja' : 'Gunakan login cepat berdasarkan role'}
        </button>
      )}
    </form>
  );
}

