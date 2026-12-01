# Revisi Keuangan dan Komisi FIM-Property

## Intent

FIM-Property adalah agen pemasaran properti. Pendapatan perusahaan berasal dari komisi developer; harga rumah, pembayaran konsumen, plafon KPR, dan pencairan bank adalah metrik transaksi/monitoring, bukan pendapatan FIM-Property secara otomatis.

## Goals

- Menyimpan rate komisi per proyek dan snapshot komisi pada Deal.
- Mengalokasikan komisi secara historis ke Sales, Supervisor tim closing, dan perusahaan.
- Mencatat penerimaan komisi developer secara bertahap dengan audit.
- Menghitung estimasi beban gaji bulanan berdasarkan staf aktif tanpa membuat payroll.
- Menyesuaikan dashboard/laporan dengan batas akses role.
- Menjaga Booking, Payment, KPR, Leads, dan aturan Deal yang sudah berjalan.

## Non-goals

- Sistem akuntansi, buku kas, pajak, payroll, slip gaji, absensi, BPJS, transfer otomatis, atau budget iklan.
- Mengubah kategori/penilaian Leads.
- Menganggap pembayaran konsumen atau pencairan KPR sebagai pendapatan perusahaan.
- Redesign visual keseluruhan.

## Current State and Constraints

Runtime memakai Next.js App Router, server actions, `pg`, service layer, PostgreSQL RLS/RPC, dan komponen Tailwind yang sudah ada. Metrik saat ini masih menganggap pembayaran konsumen terverifikasi sebagai finance inflow. Database hasil duplikasi sudah memiliki sebagian objek komisi (`property_projects.developer_commission_rate`, snapshot Deal, `finance_settings`, receipts, dan history), tetapi source code serta migration repository belum mendefinisikannya secara resmi; migration baru harus membuat kontrak tersebut idempoten tanpa mengedit migration lama.

## Approaches Considered

### A. Incremental relational model + existing service/UI layers — chosen

Tambahkan migration berurutan, gunakan snapshot numeric pada `deals`, receipts append-only, singleton `finance_settings`, service/query baru, lalu ganti agregasi dashboard/laporan. Ini mempertahankan arsitektur dan RLS yang ada serta cocok dengan instruksi minimal change.

### B. Finance read-model terpisah penuh

Buat tabel fact/summary baru untuk semua transaksi lalu sinkronkan melalui job. Ini menambah sinkronisasi, stale data, dan permukaan audit yang tidak diperlukan.

### C. Hitung seluruh komisi di frontend

Ini mudah terlihat, tetapi tidak aman untuk otorisasi, tidak menjamin snapshot historis, dan berisiko menghasilkan angka berbeda antar halaman.

## Chosen Design

### Database

1. `property_projects.developer_commission_rate NUMERIC(5,2) NULL` menyimpan rate aktif proyek. Null berarti belum dikonfigurasi; valid range 0–100.
2. `project_commission_rate_histories` menyimpan old/new rate, actor, dan waktu perubahan.
3. `finance_settings` adalah singleton `id = true` dengan `sales_split_rate`, `supervisor_split_rate`, `sales_base_salary`, dan `supervisor_base_salary`. Company split selalu `100 - sales - supervisor`; constraint memastikan split non-negatif dan total tidak lebih dari 100.
4. `deals` menyimpan nullable snapshot: rate developer, total komisi, rate/amount Sales, Supervisor, Company, Sales closing, Supervisor closing, amount komisi diterima, dan status penerimaan. Snapshot dibuat saat Deal pertama kali menjadi `CLOSED_WON` dan tidak berubah setelah itu.
5. `developer_commission_receipts` menyimpan setiap penerimaan developer sebagai baris append-only. RPC mengunci Deal, memastikan total akumulasi tidak melebihi total komisi, memperbarui amount/status Deal, dan mencatat audit.
6. Deal lama tanpa snapshot tetap berstatus `BELUM DIKONFIGURASI`; tidak ada default 5% dan tidak ada backfill otomatis.

### Commission lifecycle

- Saat Deal pertama kali menjadi `CLOSED_WON`, sistem mengambil rate proyek dan policy split aktif. Jika rate belum ada, snapshot komisi tetap null dan Deal berstatus belum dikonfigurasi.
- Jika rate tersedia, total komisi = `final_deal_value * rate / 100` dan pembagian disimpan saat itu juga. Perubahan setting setelah closing tidak mengubah snapshot.
- Sales snapshot adalah `current_sales_id` saat closing; Supervisor snapshot adalah Supervisor aktif pada team Deal saat closing.
- Komisi hanya dihitung sebagai pendapatan ketika Deal berstatus `CLOSED_WON`; Deal gagal/batal tidak masuk pendapatan komisi.
- Receipt hanya dicatat Admin setelah Deal `CLOSED_WON` dan terkonfigurasi. Status diturunkan dari total diterima dibanding total komisi: belum diterima, sebagian, atau sudah diterima.
- Deal lama yang sudah `CLOSED_WON` dapat diisi satu kali oleh Admin melalui tindakan backfill dengan rate historis yang dimasukkan manual dan audit; tidak ada rate default atau backfill otomatis.

### Backend and authorization

- Tambahkan finance/commission service dan server actions dengan `requireActionAuth(['ADMIN'])` untuk settings, rate proyek, dan receipt.
- Dashboard/query memakai `withDatabaseUser` agar RLS tetap menjadi batas kedua.
- Admin membaca seluruh data dan estimasi gaji; Supervisor hanya team aktif; Sales hanya Deal miliknya.
- Salary fields tidak pernah dikirim ke Supervisor/Sales.

### UI

- Tambahkan halaman Admin Finance/Komisi dengan Card, table, form, Badge, Toast, dan modal yang sudah ada: settings split/gaji, rate komisi per proyek, ringkasan penerimaan, dan form receipt.
- Dashboard Admin menampilkan nilai transaksi, estimasi komisi, komisi diterima/belum diterima, alokasi, dan estimasi beban gaji; payment/KPR tetap diberi label monitoring konsumen.
- Dashboard Supervisor menampilkan metrik tim dan alokasi team closing tanpa salary.
- Dashboard Sales menampilkan hanya Deal dan estimasi komisi miliknya.
- Laporan Eksekutif dibagi menjadi Performa Penjualan, Pendapatan Komisi, dan Biaya Operasional; tidak ada laba bersih.
- Tabel tetap menjadi fallback utama untuk data chart/summary, dengan label, fokus keyboard, error dekat field, dan state kosong yang jelas.

### Terminology

Gunakan istilah `Total Nilai Transaksi Properti`, `Total Pembayaran Konsumen Terverifikasi`, `Sisa Tagihan Pembayaran Konsumen`, `Komisi Diterima dari Developer`, `Pendapatan Komisi FIM-Property`, `Plafon KPR Konsumen`, dan `Monitoring Pencairan KPR Konsumen`. Hindari `Kas Masuk Perusahaan`, `Pendapatan Penjualan`, `Piutang` tanpa konteks konsumen, dan `Gaji Sudah Dibayarkan`.

## Open Calls Settled by Implementation

- Gunakan satu migration baru setelah `20260301001000); migration dibuat idempoten terhadap database lokal yang sudah memiliki sebagian objek.
- Gunakan receipt append-only positif untuk penerimaan sebagian; koreksi receipt tidak dibuat dalam scope ini dan tidak boleh dilakukan melalui transfer internal.
- Gunakan server-side aggregation agar role scope dan angka dashboard/laporan berasal dari aturan yang sama.
- Tidak menambahkan library chart baru; gunakan tabel, KPI Card, dan pola UI yang sudah ada.
