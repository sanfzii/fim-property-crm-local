# Desain Migrasi Backend ke PostgreSQL Murni

## Intent

Memindahkan runtime backend FIM-Property CRM dari Supabase Cloud/client ke PostgreSQL lokal yang dikelola melalui pgAdmin4, tanpa menghilangkan domain bisnis CRM, aturan transaksi, role, dan alur kerja yang sudah ada.

## Kondisi Saat Ini

- Next.js App Router menggunakan `@supabase/ssr` dan `@supabase/supabase-js`.
- Aplikasi menggunakan sekitar 32 tabel, 34 enum, view, trigger, RLS, fungsi keamanan, dan 10 transactional RPC PostgreSQL.
- Supabase juga menyediakan Auth dan private Storage; keduanya bukan fitur PostgreSQL standar.
- `scripts/seed-master.ts` masih membuat akun melalui Supabase Auth Admin API.
- Ada perubahan pengguna yang belum terkait pekerjaan ini pada `src/app/(auth)/login/page.tsx`; perubahan tersebut harus dipertahankan.

## Tujuan

1. Runtime aplikasi hanya terhubung ke PostgreSQL lokal menggunakan driver `pg` dan query berparameter.
2. Login/logout dan session dikelola aplikasi melalui tabel `auth.users` dan `auth.sessions` lokal.
3. RLS dan fungsi bisnis PostgreSQL tetap menjadi lapisan pertahanan database; konteks user dikirim melalui transaction-local setting.
4. File privat disimpan di filesystem lokal di luar `public/`, dengan route download yang melakukan autentikasi dan otorisasi.
5. Seeder dapat mengisi akun, master data, dan data demo tanpa Supabase API.
6. Tidak ada import runtime dari `@supabase/ssr` atau `@supabase/supabase-js`.

## Bukan Tujuan

- pgAdmin4 tidak dipakai oleh aplikasi sebagai driver database; pgAdmin4 hanya dipakai untuk membuat database, menjalankan SQL, inspeksi, backup, dan restore.
- Tidak membuat API publik yang memungkinkan browser terhubung langsung ke PostgreSQL.
- Tidak mengubah aturan bisnis transaksi, role, ownership, atau kebijakan TC-01A.
- Tidak melakukan migrasi data cloud otomatis dalam fase awal. Migrasi data dari Supabase Cloud menjadi pekerjaan terpisah bila diperlukan.

## Anti-goals

- Jangan menyimpan password plaintext.
- Jangan memakai akun PostgreSQL superuser dari aplikasi.
- Jangan menaruh dokumen privat di `public/`.
- Jangan mengganti RPC multi-tabel menjadi rangkaian update terpisah yang kehilangan atomicity.
- Jangan membuat adapter palsu yang meniru seluruh PostgREST secara dinamis; akses data akan ditulis sebagai repository/query SQL yang eksplisit dan terukur.

## Pendekatan yang Dipertimbangkan

### A. Supabase lokal melalui Docker

Mempertahankan Supabase Auth, Storage, PostgREST, dan client Supabase, tetapi menjalankan semuanya lokal. Ini perubahan kode paling kecil, namun bukan PostgreSQL murni dan masih membutuhkan stack Supabase.

### B. PostgreSQL murni dengan repository SQL eksplisit — dipilih

Menggunakan `pg` di server Next.js, auth/session lokal, filesystem storage privat, dan repository SQL terparameterisasi. SQL domain, trigger, view, RLS, dan RPC dipertahankan dengan lapisan kompatibilitas auth minimal. Ini paling sesuai dengan permintaan PostgreSQL murni dan menjaga aturan bisnis yang sudah dibangun, dengan biaya rewrite besar pada data access.

### C. ORM penuh (Prisma/Drizzle)

Memindahkan seluruh query ke ORM. Ini dapat membantu type-safety jangka panjang, tetapi akan menambah translasi untuk 10 RPC, view, enum, RLS, serta query relasi yang ada. Tidak dipilih untuk migrasi pertama karena memperbesar perubahan tanpa mengurangi pekerjaan auth/storage.

## Desain yang Dipilih

### 1. Koneksi dan hak akses database

- Tambahkan `pg` dan `@types/pg`.
- Tambahkan `src/lib/db/pool.ts` untuk connection pool dan query terparameterisasi.
- Environment aplikasi menggunakan `DATABASE_URL` untuk role runtime terbatas, bukan superuser.
- Seeder/migrasi menggunakan `DATABASE_ADMIN_URL` atau koneksi pgAdmin dengan role pemilik database.
- Tambahkan helper `withDatabaseUser(userId, callback)` yang membuka transaksi, mengatur konteks user secara transaction-local, menjalankan callback, lalu commit/rollback.
- Fungsi SQL `auth.uid()` membaca setting konteks tersebut sehingga policy/RPC yang ada tetap dapat mengevaluasi user aktif.

### 2. Auth dan session lokal

- Tambahkan migrasi awal yang membuat schema `auth`, tabel `auth.users`, dan tabel `auth.sessions`.
- `auth.users` menyimpan email unik, hash password, status banned/nonaktif, serta timestamp.
- Password di-hash menggunakan Node `crypto.scrypt` dengan salt acak; password tidak pernah dikembalikan ke client.
- Session cookie berisi token acak opaque; hanya hash token yang disimpan di `auth.sessions`.
- `src/lib/auth/server.ts` menangani pembuatan, validasi, refresh timestamp, dan pencabutan session.
- `requireAuthContext()` memvalidasi session lokal lalu mengambil profile dan membership aktif.
- `src/proxy.ts` tidak lagi mengimpor Supabase. Proxy hanya melakukan pemeriksaan awal keberadaan cookie dan redirect; validasi session yang sebenarnya tetap fail-closed di server guard.
- Login demo dan `DEMO_*` tetap dipertahankan.

### 3. Data access dan RPC

- Ganti seluruh `createSupabaseServerClient()`/admin client dengan repository SQL server-only.
- Query `select/insert/update/delete/upsert` ditulis eksplisit memakai placeholder `$1`, `$2`, dan seterusnya.
- Query relasi yang sebelumnya memakai nested select Supabase ditulis sebagai `JOIN`, subquery, atau agregasi `jsonb_agg` yang eksplisit.
- Panggilan `.rpc()` diganti dengan `SELECT public.rpc_name($1, ...)` di dalam konteks user. Sepuluh RPC transaksional tetap dipakai agar atomicity dan row locking tidak berubah.
- Audit sink, notification sink, analytics, catalog, CRM, transaksi, dan admin pages dimigrasikan bertahap berdasarkan domain.
- `src/types/database.types.ts` tetap menjadi kontrak domain; tipe hasil repository ditambahkan bila dibutuhkan.

### 4. RLS, authorization, dan keamanan

- Pertahankan policy dan fungsi `app_security` yang relevan.
- Tambahkan fungsi kompatibilitas `auth.uid()` dan helper context yang aman terhadap setting kosong/invalid.
- Pastikan role runtime bukan owner superuser dan tabel sensitif menggunakan RLS/`FORCE ROW LEVEL SECURITY` bila diperlukan oleh skema.
- Application guard (`requirePageAuth`, `requireActionAuth`, team scope, ownership) tetap dipakai sebagai lapisan pertama.
- Semua query yang menyentuh data domain dijalankan melalui konteks database user; job cron memakai konteks system khusus yang dibatasi dan tetap memvalidasi `CRON_SECRET`.

### 5. Private storage lokal

- Tambahkan `STORAGE_ROOT`, default ke `.data/private-documents` dan pastikan folder tidak berada di `public/`.
- Pertahankan validasi path, ukuran, MIME, dan magic bytes yang sudah ada.
- Ganti upload Supabase dengan `fs/promises` menggunakan nama/path yang tervalidasi dan mode file privat.
- Tambahkan route server untuk download/preview yang memvalidasi session, path, dan hak akses resource sebelum melakukan streaming.
- `createAuthorizedSignedUrl()` mengembalikan URL route lokal dengan token HMAC berumur pendek; route tetap melakukan verifikasi user/resource.
- Rollback upload menghapus file lokal jika penyimpanan metadata gagal.

### 6. Seeder dan migrasi SQL

- Pertahankan urutan domain SQL yang ada, tetapi tambah migrasi `auth` lokal sebelum `profiles` dibuat.
- Revisi `scripts/seed-master.ts` agar menggunakan `pg`, transaksi, dan hash password lokal.
- Tambahkan script `db:migrate` yang membaca file SQL berurutan, atau dokumentasikan eksekusi manual melalui pgAdmin4 jika script belum aman untuk database produksi.
- Tambahkan `db:seed:local` yang mengisi akun demo dan 32 tabel secara idempotent.
- Hapus kebutuhan `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, dan `SUPABASE_SERVICE_ROLE_KEY` dari runtime setelah seluruh import selesai dimigrasikan.

## Urutan Pengerjaan

1. Tambahkan test dan fondasi database/auth/session.
2. Tambahkan schema auth lokal dan kompatibilitas `auth.uid()`.
3. Migrasikan login, logout, proxy, dan auth guards.
4. Migrasikan repository baca dan dashboard/catalog/CRM.
5. Migrasikan transactional RPC callers dan transaksi/KPR/deal.
6. Migrasikan admin, audit, notification, cron, dan seeder.
7. Migrasikan private storage dan route file.
8. Hapus dependency/import Supabase, perbarui environment/docs, lalu jalankan typecheck, lint, test, build, dan smoke test terhadap PostgreSQL lokal.

## Verifikasi Penerimaan

- `rg` tidak menemukan import `@supabase/*` atau pemakaian `NEXT_PUBLIC_SUPABASE_*`/`SUPABASE_SERVICE_ROLE_KEY` pada runtime.
- Login password lokal, login demo, logout, session invalid, akun nonaktif, dan role restriction teruji.
- Query Sales/Supervisor/Admin mematuhi team scope dan ownership.
- Setiap RPC transaksional masih berjalan atomic dan error bisnis tetap diterjemahkan ke `AppError`.
- Upload, preview/download, dan rollback file privat teruji.
- Seeder dapat dijalankan ulang tanpa duplikasi.
- `npm run test`, `npm run typecheck`, `npm run lint`, dan `npm run build` berhasil; smoke test berjalan dengan PostgreSQL lokal.

## Langkah pgAdmin4 yang Akan Didokumentasikan Setelah Implementasi

1. Buat database `fim_property` dan role runtime terbatas.
2. Buat koneksi server PostgreSQL lokal di pgAdmin4.
3. Jalankan migrasi SQL berurutan pada database tersebut.
4. Verifikasi schema, tabel, function, view, trigger, dan policy.
5. Isi `.env.local` dengan `DATABASE_URL`, `DATABASE_ADMIN_URL`, `AUTH_COOKIE_NAME`, `AUTH_SESSION_TTL_SECONDS`, `STORAGE_ROOT`, dan secret aplikasi.
6. Jalankan seeder lokal, `npm run dev`, lalu uji login dan modul utama.

## Status Persetujuan

Desain ini menunggu persetujuan sebelum kode aplikasi, dependency, atau migrasi runtime diubah.
