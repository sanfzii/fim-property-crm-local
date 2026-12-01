'use server';

import { revalidatePath } from 'next/cache';
import { executeSafeServerAction } from '@/lib/errors/app-error';
import { requireActionAuth } from '@/modules/identity/auth/auth.guards';
import {
  backfillLegacyDealCommissionSchema,
  financeSettingsSchema,
  projectCommissionRateSchema,
  recordDeveloperCommissionReceiptSchema,
} from './finance.schemas';
import { FinanceService } from './finance.service';

export async function updateProjectCommissionRateAction(rawInput: unknown) {
  return executeSafeServerAction(
    { module: 'finance', action: 'updateProjectCommissionRateAction' },
    async () => {
      const actor = await requireActionAuth(['ADMIN']);
      const input = projectCommissionRateSchema.parse(rawInput);
      const data = await FinanceService.updateProjectCommissionRate(actor, input);
      revalidatePath('/admin/finance');
      revalidatePath('/dashboard');
      revalidatePath('/reports');
      return {
        message: `Rate komisi proyek ${data.name} berhasil diperbarui untuk transaksi berikutnya.`,
        data,
      };
    }
  );
}

export async function updateFinanceSettingsAction(rawInput: unknown) {
  return executeSafeServerAction(
    { module: 'finance', action: 'updateFinanceSettingsAction' },
    async () => {
      const actor = await requireActionAuth(['ADMIN']);
      const input = financeSettingsSchema.parse(rawInput);
      const data = await FinanceService.updateFinanceSettings(actor, input);
      revalidatePath('/admin/finance');
      revalidatePath('/dashboard');
      revalidatePath('/reports');
      return {
        message: 'Pengaturan pembagian komisi dan estimasi gaji berhasil disimpan.',
        data,
      };
    }
  );
}

export async function recordDeveloperCommissionReceiptAction(rawInput: unknown) {
  return executeSafeServerAction(
    { module: 'finance', action: 'recordDeveloperCommissionReceiptAction' },
    async () => {
      const actor = await requireActionAuth(['ADMIN']);
      const input = recordDeveloperCommissionReceiptSchema.parse(rawInput);
      const data = await FinanceService.recordDeveloperCommissionReceipt(actor, input);
      revalidatePath('/admin/finance');
      revalidatePath('/dashboard');
      revalidatePath('/reports');
      return {
        message: 'Penerimaan komisi dari developer berhasil dicatat.',
        data,
      };
    }
  );
}

export async function backfillLegacyDealCommissionAction(rawInput: unknown) {
  return executeSafeServerAction(
    { module: 'finance', action: 'backfillLegacyDealCommissionAction' },
    async () => {
      const actor = await requireActionAuth(['ADMIN']);
      const input = backfillLegacyDealCommissionSchema.parse(rawInput);
      const data = await FinanceService.backfillLegacyDealCommission(actor, input);
      revalidatePath('/admin/finance');
      revalidatePath('/dashboard');
      revalidatePath('/reports');
      return {
        message: 'Snapshot komisi Deal lama berhasil diisi dan dicatat dalam audit.',
        data,
      };
    }
  );
}
