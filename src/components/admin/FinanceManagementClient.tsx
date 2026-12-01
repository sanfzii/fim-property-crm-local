'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Banknote,
  Calculator,
  CheckCircle2,
  Landmark,
  Percent,
  ReceiptText,
  Save,
  Settings2,
} from 'lucide-react';
import { formatDateID, formatRupiah } from '@/lib/utils/format';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { KpiCard } from '@/components/ui/KpiCard';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/ToastProvider';
import {
  backfillLegacyDealCommissionAction,
  recordDeveloperCommissionReceiptAction,
  updateFinanceSettingsAction,
  updateProjectCommissionRateAction,
} from '@/modules/finance/finance.actions';
import type { FinanceWorkspaceData } from '@/modules/finance/finance.service';
import type { CommissionStatus } from '@/modules/finance/finance.read-model';

export function FinanceManagementClient({ data }: { data: FinanceWorkspaceData }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [settings, setSettings] = useState({
    salesSplitRate: String(data.settings.salesSplitRate),
    supervisorSplitRate: String(data.settings.supervisorSplitRate),
    salesBaseSalary: String(data.settings.salesBaseSalary),
    supervisorBaseSalary: String(data.settings.supervisorBaseSalary),
  });
  const [projectRates, setProjectRates] = useState<Record<string, string>>(
    Object.fromEntries(
      data.projects.map((project) => [project.id, project.rate === null ? '' : String(project.rate)])
    )
  );
  const [activeDealId, setActiveDealId] = useState<string | null>(null);
  const [receiptAmount, setReceiptAmount] = useState('');
  const [receiptDate, setReceiptDate] = useState('');
  const [receiptNotes, setReceiptNotes] = useState('');
  const [receiptReference, setReceiptReference] = useState('');
  const [backfillDealId, setBackfillDealId] = useState<string | null>(null);
  const [backfillRate, setBackfillRate] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const splitTotal = Number(settings.salesSplitRate || 0) + Number(settings.supervisorSplitRate || 0);
  const splitInputInvalid =
    !Number.isFinite(Number(settings.salesSplitRate)) ||
    !Number.isFinite(Number(settings.supervisorSplitRate)) ||
    Number(settings.salesSplitRate) < 0 ||
    Number(settings.salesSplitRate) > 100 ||
    Number(settings.supervisorSplitRate) < 0 ||
    Number(settings.supervisorSplitRate) > 100 ||
    splitTotal > 100;

  const runAction = async (action: () => Promise<{ success: boolean; message: string }>) => {
    setIsSaving(true);
    try {
      const result = await action();
      showToast({
        title: result.success ? 'Perubahan Disimpan' : 'Perubahan Ditolak',
        description: result.message,
        tone: result.success ? 'success' : 'error',
      });
      if (result.success) router.refresh();
    } finally {
      setIsSaving(false);
    }
  };

  const saveSettings = (event: React.FormEvent) => {
    event.preventDefault();
    if (splitInputInvalid) {
      showToast({
        title: 'Pembagian Komisi Tidak Valid',
        description: 'Bagian Sales dan Supervisor harus berada pada rentang 0–100% dan totalnya tidak boleh melebihi 100%.',
        tone: 'error',
      });
      return;
    }
    return runAction(() =>
      updateFinanceSettingsAction({
        salesSplitRate: Number(settings.salesSplitRate),
        supervisorSplitRate: Number(settings.supervisorSplitRate),
        salesBaseSalary: Number(settings.salesBaseSalary),
        supervisorBaseSalary: Number(settings.supervisorBaseSalary),
      })
    );
  };

  const saveProjectRate = (projectId: string) =>
    runAction(() => {
      const rawRate = projectRates[projectId] ?? '';
      const rate = rawRate === '' ? null : Number(rawRate);
      if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) {
        return Promise.resolve({
          success: false,
          message: 'Rate komisi harus berada pada rentang 0–100%.',
        });
      }
      return updateProjectCommissionRateAction({ projectId, rate });
    });

  const saveReceipt = (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeDealId) return;
    if (!Number.isFinite(Number(receiptAmount)) || Number(receiptAmount) <= 0) {
      showToast({
        title: 'Jumlah Tidak Valid',
        description: 'Jumlah komisi diterima harus lebih besar dari nol.',
        tone: 'error',
      });
      return;
    }
    return runAction(async () => {
      const result = await recordDeveloperCommissionReceiptAction({
        dealId: activeDealId,
        amount: Number(receiptAmount),
        receivedOn: receiptDate || null,
        notes: receiptNotes || null,
        transferReference: receiptReference || null,
      });
      if (result.success) {
        setActiveDealId(null);
        setReceiptAmount('');
        setReceiptDate('');
        setReceiptNotes('');
        setReceiptReference('');
      }
      return result;
    });
  };

  const saveBackfill = (event: React.FormEvent) => {
    event.preventDefault();
    if (!backfillDealId) return;
    return runAction(async () => {
      const result = await backfillLegacyDealCommissionAction({
        dealId: backfillDealId,
        rate: Number(backfillRate),
      });
      if (result.success) {
        setBackfillDealId(null);
        setBackfillRate('');
      }
      return result;
    });
  };

  const configuredDeals = data.deals.filter((deal) => deal.commissionTotalSnapshot !== null);
  const estimatedCommission = configuredDeals.reduce(
    (sum, deal) => sum + (deal.commissionTotalSnapshot ?? 0),
    0
  );
  const receivedCommission = configuredDeals.reduce(
    (sum, deal) => sum + deal.commissionReceivedAmount,
    0
  );
  const pendingCommission = Math.max(estimatedCommission - receivedCommission, 0);

  const statusBadge = (status: CommissionStatus) => {
    const tone =
      status === 'SUDAH DITERIMA'
        ? 'emerald'
        : status === 'DITERIMA SEBAGIAN'
          ? 'amber'
          : status === 'BELUM DIKONFIGURASI'
            ? 'red'
            : 'slate';
    return <Badge tone={tone}>{status}</Badge>;
  };

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 shadow-2xs">
        <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">Keuangan & Komisi</h1>
        <p className="mt-1 text-xs text-[#64748B]">
          Pendapatan FIM-Property dicatat sebagai komisi yang menjadi hak dari developer.
          Pembayaran konsumen tetap berada pada monitoring transaksi.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Estimasi Komisi Developer"
          value={formatRupiah(estimatedCommission)}
          subtext={`${configuredDeals.length} Deal closing terkonfigurasi`}
          icon={<Calculator className="h-4 w-4" strokeWidth={1.75} />}
          tone="default"
        />
        <KpiCard
          label="Komisi Diterima"
          value={formatRupiah(receivedCommission)}
          subtext="Penerimaan aktual dari developer"
          icon={<Banknote className="h-4 w-4" strokeWidth={1.75} />}
          tone="success"
        />
        <KpiCard
          label="Komisi Belum Diterima"
          value={formatRupiah(pendingCommission)}
          subtext="Sisa hak komisi developer"
          icon={<ReceiptText className="h-4 w-4" strokeWidth={1.75} />}
          tone={pendingCommission > 0 ? 'warning' : 'success'}
        />
        <KpiCard
          label="Estimasi Beban Gaji Bulanan"
          value={formatRupiah(data.salaryEstimate.totalSalaryEstimate)}
          subtext={`${data.salaryEstimate.activeSalesCount} Sales • ${data.salaryEstimate.activeSupervisorCount} Supervisor aktif`}
          icon={<Landmark className="h-4 w-4" strokeWidth={1.75} />}
          tone="default"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(360px,0.75fr)]">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Pengaturan Pembagian Komisi</CardTitle>
              <p className="mt-1 text-xs text-[#64748B]">
                Snapshot pembagian disimpan saat Deal berubah menjadi CLOSED_WON.
              </p>
            </div>
            <Settings2 className="h-5 w-5 text-[#64748B]" strokeWidth={1.75} />
          </CardHeader>
          <CardContent>
            <form onSubmit={saveSettings} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Input
                  label="Bagian Sales (%)"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={settings.salesSplitRate}
                  onChange={(event) => setSettings((current) => ({ ...current, salesSplitRate: event.target.value }))}
                  disabled={isSaving}
                />
                <Input
                  label="Bagian Supervisor (%)"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={settings.supervisorSplitRate}
                  onChange={(event) => setSettings((current) => ({ ...current, supervisorSplitRate: event.target.value }))}
                  disabled={isSaving}
                />
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A]">Bagian Perusahaan (%)</label>
                  <div className="mt-1.5 flex h-9 items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm font-semibold text-[#14532D]">
                    {Math.max(100 - splitTotal, 0)}%
                  </div>
                  <p className={`mt-1 text-[11px] ${splitInputInvalid ? 'text-[#B91C1C]' : 'text-[#64748B]'}`}>
                    {splitInputInvalid ? 'Total pembagian tidak valid.' : 'Dihitung sebagai sisa.'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Gaji Pokok Sales / bulan"
                  type="number"
                  min="0"
                  step="1000"
                  value={settings.salesBaseSalary}
                  onChange={(event) => setSettings((current) => ({ ...current, salesBaseSalary: event.target.value }))}
                  disabled={isSaving}
                />
                <Input
                  label="Gaji Pokok Supervisor / bulan"
                  type="number"
                  min="0"
                  step="1000"
                  value={settings.supervisorBaseSalary}
                  onChange={(event) => setSettings((current) => ({ ...current, supervisorBaseSalary: event.target.value }))}
                  disabled={isSaving}
                />
              </div>
              <div className="flex justify-end border-t border-[#E2E8F0] pt-4">
                <Button type="submit" variant="primary" isLoading={isSaving} leftIcon={<Save className="h-3.5 w-3.5" />}>
                  Simpan Pengaturan
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Ringkasan Alokasi Komisi</CardTitle>
              <p className="mt-1 text-xs text-[#64748B]">Bukan bukti pembayaran ke penerima internal.</p>
            </div>
            <Percent className="h-5 w-5 text-[#64748B]" strokeWidth={1.75} />
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <AllocationRow label="Alokasi Sales" value={configuredDeals.reduce((sum, deal) => sum + (deal.salesCommissionSnapshot ?? 0), 0)} />
            <AllocationRow label="Alokasi Supervisor" value={configuredDeals.reduce((sum, deal) => sum + (deal.supervisorCommissionSnapshot ?? 0), 0)} />
            <AllocationRow label="Bagian Perusahaan" value={configuredDeals.reduce((sum, deal) => sum + (deal.companyCommissionSnapshot ?? 0), 0)} strong />
            <div className="rounded-md border border-[#DBEAFE] bg-[#EFF6FF] p-3 text-xs leading-relaxed text-[#1E40AF]">
              <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />
              Nilai di atas adalah alokasi berdasarkan kebijakan pada masing-masing Deal.
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Komisi Developer per Proyek</CardTitle>
            <p className="mt-1 text-xs text-[#64748B]">Rate berbeda dapat disimpan untuk setiap proyek. Kosong berarti belum dikonfigurasi.</p>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[11px] font-semibold tracking-wider text-[#64748B] uppercase">
                <tr className="border-b border-[#E2E8F0]"><th className="px-5 py-3">Developer / Proyek</th><th className="px-5 py-3">Rate Komisi</th><th className="px-5 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {data.projects.map((project) => (
                  <tr key={project.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-5 py-3"><p className="font-semibold text-[#0F172A]">{project.name}</p><p className="text-[11px] text-[#64748B]">{project.developerName} • {project.code}</p></td>
                    <td className="px-5 py-3"><div className="flex items-center gap-2"><input aria-label={`Rate komisi ${project.name}`} type="number" min="0" max="100" step="0.01" value={projectRates[project.id] ?? ''} onChange={(event) => setProjectRates((current) => ({ ...current, [project.id]: event.target.value }))} placeholder="Belum diatur" className="h-9 w-32 rounded-md border border-[#CBD5E1] px-3 text-sm text-[#0F172A] focus:border-[#059669] focus:ring-2 focus:ring-[#10B981]/20 focus:outline-none" /><span className="text-[#64748B]">%</span></div></td>
                    <td className="px-5 py-3 text-right"><Button type="button" variant="outline" size="sm" isLoading={isSaving} onClick={() => saveProjectRate(project.id)} leftIcon={<Save className="h-3.5 w-3.5" />}>Simpan</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div><CardTitle>Deal Closing & Penerimaan Komisi</CardTitle><p className="mt-1 text-xs text-[#64748B]">Rate dan alokasi pada Deal lama tidak berubah ketika pengaturan proyek diperbarui.</p></div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[11px] font-semibold tracking-wider text-[#64748B] uppercase"><tr className="border-b border-[#E2E8F0]"><th className="px-5 py-3">Deal / Proyek</th><th className="px-5 py-3">Nilai Transaksi</th><th className="px-5 py-3">Komisi Developer</th><th className="px-5 py-3">Diterima / Sisa</th><th className="px-5 py-3">Status</th><th className="px-5 py-3 text-right">Aksi</th></tr></thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {data.deals.map((deal) => (
                  <tr key={deal.deal_id} className="hover:bg-[#F8FAFC]">
                    <td className="px-5 py-3"><p className="font-semibold text-[#0F172A]">{deal.reference_number}</p><p className="text-[11px] text-[#64748B]">{deal.project_name} • {deal.sales_name ?? 'Sales belum tersedia'}</p></td>
                    <td className="px-5 py-3 font-medium tabular-nums text-[#0F172A]">{formatRupiah(deal.finalDealValue)}</td>
                    <td className="px-5 py-3 tabular-nums">{deal.commissionTotalSnapshot === null ? <span className="text-[#B91C1C]">Belum dikonfigurasi</span> : <><p className="font-semibold text-[#0F172A]">{formatRupiah(deal.commissionTotalSnapshot)}</p><p className="text-[11px] text-[#64748B]">{deal.commissionRateSnapshot}%</p></>}</td>
                    <td className="px-5 py-3 tabular-nums"><p>{formatRupiah(deal.commissionReceivedAmount)}</p>{deal.commissionPendingAmount === null ? <p className="text-[11px] text-[#B91C1C]">Sisa belum dihitung</p> : <p className="text-[11px] text-[#64748B]">Sisa {formatRupiah(deal.commissionPendingAmount)}</p>}</td>
                    <td className="px-5 py-3">{statusBadge(deal.commissionStatus)}</td>
                    <td className="px-5 py-3 text-right"><div className="flex justify-end gap-2">{deal.commissionTotalSnapshot === null ? <Button type="button" variant="outline" size="sm" onClick={() => { setBackfillDealId(deal.deal_id); setBackfillRate(''); }}>Isi snapshot</Button> : <Button type="button" variant="outline" size="sm" onClick={() => { setActiveDealId(deal.deal_id); setReceiptAmount(''); setReceiptDate(''); setReceiptNotes(''); setReceiptReference(''); }}>Catat diterima</Button>}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><div><CardTitle>Riwayat Komisi Diterima dari Developer</CardTitle><p className="mt-1 text-xs text-[#64748B]">Pencatatan bersifat akumulatif dan tidak mencatat transfer ke Sales atau Supervisor.</p></div></CardHeader>
        <CardContent className="p-0"><div className="overflow-x-auto"><table className="w-full border-collapse text-left text-xs"><thead className="bg-[#F8FAFC] text-[11px] font-semibold tracking-wider text-[#64748B] uppercase"><tr className="border-b border-[#E2E8F0]"><th className="px-5 py-3">Tanggal</th><th className="px-5 py-3">Deal</th><th className="px-5 py-3">Jumlah</th><th className="px-5 py-3">Referensi</th><th className="px-5 py-3">Catatan</th></tr></thead><tbody className="divide-y divide-[#E2E8F0]">{data.receipts.map((receipt) => <tr key={receipt.id}><td className="px-5 py-3 text-[#64748B]">{formatDateID(receipt.receivedOn ?? receipt.createdAt)}</td><td className="px-5 py-3 font-semibold text-[#0F172A]">{receipt.referenceNumber}</td><td className="px-5 py-3 font-semibold tabular-nums">{formatRupiah(receipt.amount)}</td><td className="px-5 py-3 text-[#64748B]">{receipt.transferReference ?? '-'}</td><td className="px-5 py-3 text-[#64748B]">{receipt.notes ?? '-'}</td></tr>)}</tbody></table></div></CardContent>
      </Card>

      <Modal isOpen={Boolean(activeDealId)} onClose={() => setActiveDealId(null)} title="Catat Komisi Diterima" description="Masukkan penerimaan aktual dari developer. Pencatatan dapat dilakukan bertahap.">
        <form onSubmit={saveReceipt} className="space-y-4"><Input label="Jumlah Komisi Diterima" type="number" min="1" step="1" required value={receiptAmount} onChange={(event) => setReceiptAmount(event.target.value)} /><Input label="Tanggal Diterima" type="date" value={receiptDate} onChange={(event) => setReceiptDate(event.target.value)} /><Input label="Referensi Transfer" value={receiptReference} onChange={(event) => setReceiptReference(event.target.value)} placeholder="Opsional" /><div><label className="block text-xs font-semibold text-[#0F172A]">Catatan</label><textarea rows={3} value={receiptNotes} onChange={(event) => setReceiptNotes(event.target.value)} className="mt-1.5 block w-full rounded-md border border-[#CBD5E1] p-2.5 text-xs focus:border-[#059669] focus:ring-2 focus:ring-[#10B981]/20 focus:outline-none" /></div><div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-4"><Button type="button" variant="outline" onClick={() => setActiveDealId(null)}>Batal</Button><Button type="submit" variant="primary" isLoading={isSaving}>Simpan Penerimaan</Button></div></form>
      </Modal>

      <Modal isOpen={Boolean(backfillDealId)} onClose={() => setBackfillDealId(null)} title="Isi Snapshot Komisi Deal Lama" description="Gunakan rate historis yang benar dari perjanjian developer. Sistem tidak mengisi rate secara otomatis.">
        <form onSubmit={saveBackfill} className="space-y-4"><Input label="Rate Komisi Historis (%)" type="number" min="0" max="100" step="0.01" required value={backfillRate} onChange={(event) => setBackfillRate(event.target.value)} /><div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-4"><Button type="button" variant="outline" onClick={() => setBackfillDealId(null)}>Batal</Button><Button type="submit" variant="primary" isLoading={isSaving}>Simpan Snapshot</Button></div></form>
      </Modal>
    </div>
  );
}

function AllocationRow({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return <div className={`flex items-center justify-between border-b border-[#F1F5F9] pb-3 ${strong ? 'font-semibold' : ''}`}><span className="text-[#475569]">{label}</span><span className="tabular-nums text-[#0F172A]">{formatRupiah(value)}</span></div>;
}
