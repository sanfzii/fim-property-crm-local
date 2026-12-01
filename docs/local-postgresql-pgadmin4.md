# Setup PostgreSQL lokal melalui pgAdmin4

Dokumen ini berlaku untuk backend native PostgreSQL pada repository ini.

## 1. Buat database

Di pgAdmin4:

1. Login ke server PostgreSQL sebagai `postgres`.
2. Buat database, misalnya `fim_property`.
3. Buka **Tools → Query Tool** pada database tersebut.
4. Buka dan jalankan seluruh isi [`database/bootstrap-local.sql`](../database/bootstrap-local.sql) sebagai `postgres`.

Script membuat role `fim_runtime` untuk aplikasi dan `fim_admin` untuk migrasi/seeder. Jika database sudah pernah dibuat dan bootstrap pernah dijalankan sebelum versi terbaru, jalankan ulang grant berikut sebagai `postgres`:

```sql
GRANT USAGE, CREATE ON SCHEMA public TO fim_admin;
GRANT USAGE ON SCHEMA public TO fim_runtime;
GRANT CREATE ON DATABASE fim_property TO fim_admin;
```

Ganti `fim_property` jika nama database Anda berbeda.

Saat setup pertama, buat password berbeda dan kuat untuk kedua role melalui Query Tool pgAdmin4:

```sql
ALTER ROLE fim_runtime WITH PASSWORD 'GANTI_DENGAN_PASSWORD_RUNTIME';
ALTER ROLE fim_admin WITH PASSWORD 'GANTI_DENGAN_PASSWORD_ADMIN';
```

Ganti kedua nilai contoh sebelum menjalankan query. Password asli tidak disimpan di repository.

## 2. Konfigurasi environment

Salin `.env.example` menjadi `.env.local`, kemudian isi minimal:

```env
DATABASE_URL=postgresql://fim_runtime:password_runtime@localhost:5432/fim_property
DATABASE_ADMIN_URL=postgresql://fim_admin:password_admin@localhost:5432/fim_property
CRON_SECRET=ganti-dengan-rahasia-minimal-32-karakter
STORAGE_ROOT=.data/private-documents
SEED_DEMO_PASSWORD=ganti-dengan-password-demo-minimal-8-karakter
```

Jangan mencetak atau meng-commit `.env.local`.

## 3. Migrasi dan seed

Dari root project:

```powershell
npm install
npm run db:migrate
npm run db:seed:local
```

`db:migrate` membaca file berurutan dari `database/migrations` dan mencatat checksum pada `public.local_migration_history`. Menjalankannya ulang aman. `db:seed:local` membuat akun demo, tim, master katalog minimum, dan unit demo secara idempoten.

Login demo mengikuti email di `.env.local`:

- Admin: `DEMO_ADMIN_EMAIL`
- Supervisor: `DEMO_SUPERVISOR_EMAIL`
- Sales: `DEMO_SALES_EMAIL`
- Password: nilai `SEED_DEMO_PASSWORD`

## 4. Storage dokumen lokal

Folder `STORAGE_ROOT` dibuat otomatis saat upload pertama. Dokumen tidak berada di `public/`; preview/download memakai route `/api/private-documents/...` dengan HMAC signed URL yang kedaluwarsa lima menit dan tetap memvalidasi session serta akses resource PostgreSQL.

Pastikan proses Node memiliki izin baca/tulis pada folder tersebut. Untuk membersihkan file yatim, gunakan backup/operasi filesystem terkontrol; jangan menghapus root storage secara sembarangan.

## 5. Menjalankan dan memverifikasi

```powershell
npm run dev
npm test
npm run typecheck
npm run lint
npm run build
```

Smoke test manual:

1. Login sebagai Admin, Supervisor, dan Sales.
2. Pastikan Sales tidak dapat membuka data tim Sales lain.
3. Buat Lead/Booking dan unggah bukti pembayaran.
4. Preview/download dokumen dari halaman transaksi.
5. Jalankan ulang `npm run db:migrate` dan `npm run db:seed:local`; jumlah akun/master tidak boleh bertambah.

## Troubleshooting

- `permission denied for schema public`: jalankan grant `USAGE, CREATE` di atas sebagai `postgres`.
- `permission denied to create schema app_security`: jalankan `GRANT CREATE ON DATABASE <nama_database> TO fim_admin` sebagai `postgres`.
- `DATABASE_ADMIN_URL wajib diisi`: migrasi dan seeder harus memakai koneksi role `fim_admin`.
- `DATABASE_URL` jangan memakai `postgres` untuk runtime; gunakan `fim_runtime`.
- Jika login gagal setelah perubahan schema auth, pastikan migration `20260301000000_local_auth.sql` tercatat di `public.local_migration_history` dan seed dijalankan ulang.
