# FIM Property CRM

CRM internal untuk pengelolaan prospek properti, katalog proyek dan unit, survei lokasi, booking, pembayaran, KPR, deal, serta komisi. Aplikasi dibangun dengan Next.js dan PostgreSQL lokal. Dokumen transaksi disimpan di filesystem privat, bukan di folder publik.

## Fitur utama

- Panel berbasis role **Admin**, **Supervisor**, dan **Sales**.
- Pengelolaan leads, pipeline, aktivitas, follow-up, dan survei lokasi.
- Katalog developer, proyek, tipe properti, unit, dan promosi.
- Booking unit, verifikasi pembayaran, pemrosesan KPR, deal, dan pelaporan.
- Hak akses berbasis role dan cakupan tim.
- Penyimpanan dokumen privat dengan pemeriksaan akses.

## Persyaratan

- Windows 10/11 atau sistem operasi yang dapat menjalankan Node.js dan PostgreSQL.
- Node.js 20.9 atau lebih baru dan npm.
- PostgreSQL 15 atau lebih baru.
- Git untuk mengambil source code.

## Instalasi lokal di Windows

### 1. Ambil source code

```powershell
git clone https://github.com/sanfzii/fim-property-crm-local.git
cd fim-property-crm-local
```

### 2. Buat database dan role PostgreSQL

1. Buka pgAdmin4 dan hubungkan ke server PostgreSQL sebagai administrator database.
2. Buat database, misalnya `fim_property`.
3. Pilih database tersebut, buka **Tools → Query Tool**, lalu jalankan seluruh isi `database/bootstrap-local.sql`.
4. Buat password kuat yang berbeda untuk role aplikasi dan migrasi. Ganti nilai contoh berikut sebelum menjalankannya:

```sql
ALTER ROLE fim_runtime WITH PASSWORD 'GANTI_PASSWORD_RUNTIME';
ALTER ROLE fim_admin WITH PASSWORD 'GANTI_PASSWORD_ADMIN';
```

`fim_runtime` dipakai aplikasi. `fim_admin` dipakai untuk migrasi dan seed data.

### 3. Buat konfigurasi lokal

Salin template environment:

```powershell
Copy-Item .env.example .env.local
```

Buka `.env.local` dan isi password PostgreSQL yang dibuat pada langkah sebelumnya. Ganti juga `CRON_SECRET` dengan nilai acak minimal 32 karakter dan isi `SEED_DEMO_PASSWORD` dengan password demo yang kuat (minimal 8 karakter).

```env
DATABASE_URL=postgresql://fim_runtime:PASSWORD_RUNTIME@localhost:5432/fim_property
DATABASE_ADMIN_URL=postgresql://fim_admin:PASSWORD_ADMIN@localhost:5432/fim_property
CRON_SECRET=ISI_SECRET_ACAK_MINIMAL_32_KARAKTER
SEED_DEMO_PASSWORD=ISI_PASSWORD_DEMO
```

Jika password mengandung karakter khusus URL seperti `@`, `:`, `/`, `#`, atau `%`, lakukan URL encoding pada password di connection string.

### 4. Install dependency, migrasi, dan data demo

```powershell
npm install
npm run db:migrate
npm run db:seed:local
```

Migrasi dijalankan berurutan dari `database/migrations`. Seeder membuat akun demo, tim, master katalog minimum, dan unit demo. Seeder aman dijalankan ulang. Password semua akun demo berasal dari `SEED_DEMO_PASSWORD` di `.env.local`.

Email demo dapat diatur melalui environment berikut (nilai default juga tersedia di halaman login):

- `DEMO_ADMIN_EMAIL`
- `DEMO_SUPERVISOR_EMAIL`
- `DEMO_SALES_EMAIL`

### 5. Jalankan aplikasi

```powershell
npm run dev
```

Buka [http://localhost:3000](http://localhost:3000) dan masuk menggunakan email demo sesuai role serta password dari `SEED_DEMO_PASSWORD`.

## Perintah umum

```powershell
npm run dev          # server development
npm run build        # build produksi
npm run start        # jalankan build produksi
npm test             # test otomatis
npm run typecheck    # pemeriksaan TypeScript
npm run lint         # pemeriksaan ESLint
npm run check:all    # typecheck dan lint
npm run db:migrate   # jalankan migrasi PostgreSQL lokal
npm run db:seed:local # buat/perbarui data demo lokal
```

## Role aplikasi

| Role | Cakupan umum |
| --- | --- |
| Admin | Seluruh tim, pengguna, katalog, transaksi, laporan, dan pengaturan operasional. |
| Supervisor | Pemantauan dan pengelolaan data dalam tim aktif, termasuk laporan. |
| Sales | Leads dan transaksi yang menjadi tanggung jawabnya, serta aktivitas operasional terkait. |

Hak akses tetap diperiksa di server. Menyembunyikan tombol pada UI bukan satu-satunya kontrol keamanan.

## Dokumen privat dan data lokal

Dokumen yang diunggah disimpan di `STORAGE_ROOT` (default: `.data/private-documents`). Folder tersebut berisi data privat dan tidak boleh di-commit atau dipublikasikan. Pastikan proses Node.js mempunyai izin baca/tulis ke folder itu dan siapkan backup sesuai kebutuhan.

File `.env.local`, direktori `.data/`, `node_modules/`, dan output build diabaikan oleh Git. Jangan pernah memasukkan password, secret, connection string pribadi, atau dokumen pengguna ke repository.

## Panduan lanjutan dan troubleshooting

Panduan PostgreSQL melalui pgAdmin4, storage dokumen, dan troubleshooting tersedia di [`docs/local-postgresql-pgadmin4.md`](docs/local-postgresql-pgadmin4.md).

Masalah yang umum:

- `DATABASE_ADMIN_URL wajib diisi`: isi koneksi role `fim_admin` di `.env.local`.
- `permission denied for schema public`: ulangi grant pada `database/bootstrap-local.sql` sebagai administrator PostgreSQL.
- Login demo gagal: pastikan `npm run db:seed:local` sukses, email demo sesuai konfigurasi, dan password yang digunakan sama dengan `SEED_DEMO_PASSWORD` saat seeding.
- Dokumen gagal diunggah: cek nilai `STORAGE_ROOT` dan izin filesystem.

## Kontribusi dan perubahan database

- Tambahkan perubahan skema sebagai file migrasi baru di `database/migrations`.
- Sinkronkan migrasi untuk Supabase di `supabase/migrations` bila perubahan tersebut juga berlaku untuk deployment Supabase.
- Jangan mengubah migrasi yang sudah diterapkan; tambahkan migrasi baru.
- Jalankan `npm test`, `npm run check:all`, dan `npm run build` sebelum mengirim perubahan.
