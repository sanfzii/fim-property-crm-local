// Lokasi: src/modules/identity/auth/auth.schemas.ts
// Level Topologis: L0/L1 (Validation Schema untuk Autentikasi)

import { z } from 'zod';

/**
 * Sanitasi parameter redirectTo agar kebal terhadap Open Redirect
 * (menolak URL eksternal, protocol-relative '//', maupun backslash '/\').
 */
export function sanitizeInternalRedirectPath(rawPath: string | undefined | null): string {
  if (!rawPath) {
    return '/dashboard';
  }
  const trimmed = rawPath.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('\\') ||
    /[\r\n\t]/.test(trimmed)
  ) {
    return '/dashboard';
  }
  return trimmed;
}

export const demoRoleSchema = z.enum(['ADMIN', 'SUPERVISOR', 'SALES']);

const optionalEmailSchema = z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  z
    .string({ error: 'Email wajib diisi.' })
    .trim()
    .toLowerCase()
    .email('Format alamat email tidak valid.')
    .optional()
);

const optionalDemoRoleSchema = z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  demoRoleSchema.optional()
);

export const loginFormSchema = z
  .object({
    email: optionalEmailSchema,
    demoRole: optionalDemoRoleSchema,
    password: z
      .string({ error: 'Password wajib diisi.' })
      .min(6, 'Password minimal terdiri dari 6 karakter.'),
    redirectTo: z
      .string()
      .optional()
      .default('/dashboard')
      .transform((val) => sanitizeInternalRedirectPath(val)),
  })
  .superRefine((data, ctx) => {
    if (!data.email && !data.demoRole) {
      ctx.addIssue({
        code: 'custom',
        path: ['demoRole'],
        message: 'Pilih role demo atau masukkan email kerja.',
      });
    }

    if (data.email && data.demoRole) {
      ctx.addIssue({
        code: 'custom',
        path: ['demoRole'],
        message: 'Gunakan email kerja atau login demo, bukan keduanya.',
      });
    }
  });

export type LoginFormInput = z.infer<typeof loginFormSchema>;
