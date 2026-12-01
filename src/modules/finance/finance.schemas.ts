import { z } from 'zod';

const percentage = z
  .number({ error: 'Persentase wajib berupa angka.' })
  .finite('Persentase harus berupa angka yang valid.')
  .min(0, 'Persentase tidak boleh kurang dari 0.')
  .max(100, 'Persentase tidak boleh lebih dari 100.');

const nonNegativeMoney = z
  .number({ error: 'Nominal wajib berupa angka.' })
  .finite('Nominal harus berupa angka yang valid.')
  .min(0, 'Nominal tidak boleh negatif.');

const dateOrNull = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal harus berformat YYYY-MM-DD.')
  .optional()
  .nullable();

export const financeSettingsSchema = z
  .object({
    salesSplitRate: percentage,
    supervisorSplitRate: percentage,
    salesBaseSalary: nonNegativeMoney,
    supervisorBaseSalary: nonNegativeMoney,
  })
  .refine(
    (input) => input.salesSplitRate + input.supervisorSplitRate <= 100,
    {
      path: ['supervisorSplitRate'],
      message: 'Total bagian Sales dan Supervisor tidak boleh melebihi 100%.',
    }
  );

export const projectCommissionRateSchema = z.object({
  projectId: z.string().uuid('ID proyek tidak valid.'),
  rate: percentage.nullable(),
});

export const recordDeveloperCommissionReceiptSchema = z.object({
  dealId: z.string().uuid('ID Deal tidak valid.'),
  amount: z
    .number({ error: 'Jumlah komisi diterima wajib berupa angka.' })
    .finite('Jumlah komisi harus berupa angka yang valid.')
    .positive('Jumlah komisi diterima harus lebih besar dari nol.'),
  receivedOn: dateOrNull,
  notes: z.string().trim().max(500, 'Catatan maksimal 500 karakter.').optional().nullable(),
  transferReference: z
    .string()
    .trim()
    .max(120, 'Referensi transfer maksimal 120 karakter.')
    .optional()
    .nullable(),
});

export const backfillLegacyDealCommissionSchema = z.object({
  dealId: z.string().uuid('ID Deal tidak valid.'),
  rate: percentage,
});
