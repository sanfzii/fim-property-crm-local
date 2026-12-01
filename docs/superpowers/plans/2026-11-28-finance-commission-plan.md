# Revisi Keuangan dan Komisi FIM-Property Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mengubah pencatatan keuangan FIM-Property agar pendapatan berasal dari komisi developer, dengan snapshot Deal, penerimaan komisi, estimasi beban gaji, dan laporan/dashboard berbasis role.

**Architecture:** Pertahankan Next.js App Router, `pg`, service layer, server actions, PostgreSQL RLS/RPC, dan komponen Tailwind yang sudah ada. Tambahkan satu migration setelah `20260301001000`, gunakan service/query server-side untuk agregasi, dan gunakan komponen UI yang sudah ada tanpa library chart baru. Snapshot komisi dibuat saat Deal pertama kali menjadi `CLOSED_WON`; Deal lama tanpa konfigurasi tetap nullable sampai backfill Admin eksplisit.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, `pg`, PostgreSQL 15+, Zod, Tailwind CSS, Lucide React, Node test runner via `tsx`.

**Spec:** `docs/superpowers/specs/2026-11-28-finance-commission-design.md`

## Global Constraints

- Pendapatan FIM-Property hanya berasal dari komisi developer; pembayaran konsumen dan pencairan KPR tetap monitoring transaksi.
- Rate komisi dapat berbeda per proyek dan snapshot transaksi lama tidak berubah setelah closing.
- Default split adalah Sales 70%, Supervisor 15%, Perusahaan sebagai sisa; alternatif 70/10/20 harus valid.
- Supervisor komisi hanya Supervisor aktif dari tim Deal closing.
- Tidak membuat transfer komisi, transfer gaji, payroll, akuntansi lengkap, pajak, absensi, BPJS, atau budget iklan.
- Jangan mengubah modul Leads, Booking, Payment, atau KPR kecuali label/agregasi laporan yang diperlukan.
- Informasi gaji hanya boleh dikirim ke Admin.
- Jangan mengedit migration lama atau mengarang rate untuk Deal lama.
- Pertahankan warna, tipografi, komponen, spacing, navigasi, dan struktur halaman yang sudah ada.

## Review Focus

- Rate proyek null pada Deal yang menjadi `CLOSED_WON` harus menghasilkan status belum dikonfigurasi, bukan 5% default. Test di migration/RPC dan service.
- Perubahan settings setelah snapshot tidak mengubah amount atau split Deal lama. Test di calculator/RPC.
- Reassignment Sales/Supervisor setelah closing tidak mengubah penerima snapshot. Test di lifecycle query.
- Receipt kumulatif tidak boleh melebihi total komisi dan hanya Admin yang dapat mencatatnya. Test di RPC/action.
- Salary fields tidak boleh muncul pada Supervisor/Sales walaupun query dashboard dijalankan dengan user context valid. Test di service DTO/query.

### Task 1: Commission domain calculator and read models

**Files:**
- Create: `src/modules/finance/commission-calculator.ts`
- Create: `src/modules/finance/commission-calculator.test.ts`
- Create: `src/modules/finance/finance.types.ts`

**Interfaces:**
- Produces `CommissionSplitInput`, `CommissionSnapshot`, `calculateCommissionSnapshot()`, `getDeveloperCommissionStatus()`, and role-safe finance DTO types used by services and UI.

- [ ] **Step 1: Write failing tests** for 3%, 5%, and 10% developer rates; 70/15/15 and 70/10/20 splits; company remainder; two-decimal rounding; missing rate; invalid split totals.
- [ ] **Step 2: Run `npm.cmd test -- src/modules/finance/commission-calculator.test.ts` and verify expected failures because the module does not exist.
- [ ] **Step 3: Implement pure calculator and status helpers with Decimal-safe integer/currency rounding using numeric values and explicit `Math.round` at two decimal places.
- [ ] **Step 4: Run the focused test and verify all cases pass.
- [ ] **Step 5: Keep the DTO types role-safe: no salary properties on Supervisor/Sales dashboard payloads.

### Task 2: Database migration and commission lifecycle RPCs

**Files:**
- Create: `database/migrations/20260301001100_finance_commissions_and_salary.sql`
- Modify: `scripts/migrate-local.ts` only if migration compatibility requires it; preserve checksum behavior.
- Test: `scripts/finance-smoke.ts` or an equivalent focused PostgreSQL smoke test created in this task.

**Interfaces:**
- Consumes existing `property_projects`, `units`, `deals`, `team_memberships`, `profiles`, `audit_logs`, and `finance_settings`-compatible objects.
- Produces idempotent schema constraints, `snapshot_deal_commission()`, `record_developer_commission_receipt()`, and `backfill_legacy_deal_commission()` with Admin checks, RLS/grants, and audit entries.

- [ ] **Step 1: Write the migration smoke assertions** for nullable project rate, rate range, singleton settings, split sum <= 100, receipt total <= commission, `CLOSED_WON` snapshot, missing-rate status, and role restrictions.
- [ ] **Step 2: Run the smoke assertions against a migration-applied database and verify they fail before the migration is applied.
- [ ] **Step 3: Add the ordered migration after `20260301001000`: project rate/history, settings constraints/defaults, Deal snapshot/receipt/status constraints, receipt audit linkage, lifecycle functions/triggers, explicit Admin backfill, grants, and RLS policies. Use `IF NOT EXISTS`/catalog guards for objects already present in the duplicated local database.
- [ ] **Step 4: Ensure the closing snapshot captures `current_sales_id` and the active `TEAM_SUPERVISOR` for the Deal team; do not overwrite a non-null snapshot.
- [ ] **Step 5: Ensure receipt RPC locks the Deal, rejects non-`CLOSED_WON` or unconfigured Deal, rejects cumulative over-receipt, inserts an append-only receipt, updates status/amount, and writes an audit record.
- [ ] **Step 6: Run `npm.cmd run db:migrate` and the focused PostgreSQL smoke test; verify all constraints and RPC assertions pass.

### Task 3: Finance settings, project rate, receipt, and backfill services/actions

**Files:**
- Create: `src/modules/finance/finance.service.ts`
- Create: `src/modules/finance/finance.schemas.ts`
- Create: `src/modules/finance/finance.actions.ts`
- Create: `src/modules/finance/finance.service.test.ts`
- Modify: `src/modules/catalog/catalog.service.ts` only where project DTOs need the rate.
- Modify: `src/modules/transactions/transactions.service.ts` only where Deal commission DTOs are exposed.

**Interfaces:**
- Produces `FinanceService.getSettings(actor)`, `updateSettings(actor,input)`, `listProjectCommissionRates(actor)`, `updateProjectCommissionRate(actor,input)`, `listCommissionReceipts(actor,filters)`, `recordCommissionReceipt(actor,input)`, and `backfillDealCommission(actor,input)`.
- All mutations require Admin; read methods enforce Admin/team/Sales scope in SQL.

- [ ] **Step 1: Write failing service/action tests** for settings validation, split totals, salary minimums, project rate range, receipt overage, non-Admin denial, and backfill requiring `CLOSED_WON` plus explicit rate.
- [ ] **Step 2: Run the focused tests and verify failures are caused by missing finance service/action behavior.
- [ ] **Step 3: Implement Zod schemas and service methods using existing `requireActionAuth`, `withDatabaseUser`, `AuditSink`, and safe error translation.
- [ ] **Step 4: Implement Admin server actions with revalidation for `/admin/finance`, `/dashboard`, and `/reports`.
- [ ] **Step 5: Run focused tests and the full `npm.cmd test` suite.

### Task 4: Admin finance/commission UI

**Files:**
- Create: `src/app/(protected)/admin/finance/page.tsx`
- Create: `src/components/admin/FinanceManagementClient.tsx`
- Modify: `src/components/layout/AppSidebar.tsx`
- Modify: `src/components/layout/AppTopbar.tsx`
- Test: `src/components/admin/FinanceManagementClient.test.tsx` if the existing test setup supports component-level behavior; otherwise cover form schemas/actions in Task 3.

**Interfaces:**
- Consumes Task 3 finance DTOs/actions.
- Provides Admin-only settings forms for split/gaji, project rate table, unconfigured Deal/backfill action, and commission receipt entry/history.

- [ ] **Step 1: Write failing UI/form tests** for visible labels, 70/15/15 default, split validation, project rate status `Belum dikonfigurasi`, receipt amount validation, and non-Admin route guard.
- [ ] **Step 2: Run the focused tests and verify the expected failures.
- [ ] **Step 3: Implement the existing Card/Table/Modal/Badge/Toast patterns with visible labels, inline errors, loading state, keyboard focus, and responsive table overflow.
- [ ] **Step 4: Add the Admin-only sidebar item `Keuangan & Komisi` and contextual topbar title without changing navigation hierarchy.
- [ ] **Step 5: Run focused tests and manually inspect the page at desktop/mobile widths if a browser preview is available.

### Task 5: Executive metrics and role-scoped dashboards

**Files:**
- Modify: `src/modules/analytics/metrics.read-model.ts`
- Modify: `src/modules/analytics/metrics.service.ts`
- Modify: `src/modules/analytics/dashboard.service.ts`
- Modify: `src/components/dashboard/AdminDashboardView.tsx`
- Modify: `src/components/dashboard/SupervisorDashboardView.tsx`
- Modify: `src/components/dashboard/SalesDashboardView.tsx`
- Modify: `src/app/(protected)/dashboard/page.tsx`
- Test: `src/modules/analytics/metrics.service.test.ts` and new finance dashboard tests as needed.

**Interfaces:**
- Extends standardized metrics with sales transaction value, developer commission estimated/received/outstanding, team/sales allocations, and Admin-only salary burden.
- Keeps consumer payment and KPR monitoring fields, renamed in labels and separated from commission revenue.

- [ ] **Step 1: Write failing metric tests** for Admin global totals, Supervisor active-team scope, Sales own-Deal scope, salary visibility, and terminology mapping.
- [ ] **Step 2: Run focused metric tests and verify failures.
- [ ] **Step 3: Implement server-side aggregates over snapshots/receipts, preserving RLS and current role context.
- [ ] **Step 4: Replace misleading KPI labels and add commission/salary cards without removing payment/KPR monitoring.
- [ ] **Step 5: Run full tests and typecheck.

### Task 6: Executive/team reports

**Files:**
- Modify: `src/modules/analytics/reports.service.ts`
- Modify: `src/app/(protected)/reports/page.tsx`
- Modify: `src/components/reports/ReportsWorkspaceClient.tsx`
- Test: existing report/service tests or new `src/modules/analytics/reports.service.test.ts`.

**Interfaces:**
- Produces three explicit report sections: Performa Penjualan, Pendapatan Komisi, and Biaya Operasional.
- Admin sees salary and company totals; Supervisor sees team commission only; Sales is not granted executive report access.

- [ ] **Step 1: Write failing report tests** for section totals, role scope, no net-profit metric, and consumer payment terminology.
- [ ] **Step 2: Run focused tests and verify failures.
- [ ] **Step 3: Implement report queries/DTOs and render the three sections using existing table/card patterns.
- [ ] **Step 4: Add empty/unconfigured states explaining that no commission rate was supplied rather than assuming a percentage.
- [ ] **Step 5: Run full tests, typecheck, and lint.

### Task 7: Final verification and handoff

**Files:**
- Modify: documentation only if implementation changes setup/acceptance notes.

- [ ] **Step 1: Run `npm.cmd test`.
- [ ] **Step 2: Run `npm.cmd run typecheck`, `npm.cmd run lint`, and `npm.cmd run build`.
- [ ] **Step 3: Run `npm.cmd run db:migrate` against local PostgreSQL and execute the finance smoke test with 3%, 5%, 10%, both split policies, partial receipt, over-receipt rejection, and role-scope checks.
- [ ] **Step 4: Review `git diff --check` and `git status --short`; preserve unrelated existing user changes.
- [ ] **Step 5: Report files, migration, behavior, test evidence, and explicitly list excluded payroll/accounting/budget features.
