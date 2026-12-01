# Desain Optimasi Navigasi dan Pembersihan Kode

## Intent

Mempercepat perpindahan halaman pada FIM Property CRM, terutama setelah pengguna
memilih menu dari sidebar/topbar, sekaligus mengurangi kode atau dependency yang
benar-benar tidak dipakai. Perubahan harus menjaga akses berbasis role, query
server, dan fitur transaksi tetap utuh.

## Kondisi Saat Ini

- Aplikasi memakai Next.js App Router dengan protected layout yang selalu
  memvalidasi session dan memuat jumlah notifikasi/pembayaran tertunda.
- Sidebar dan topbar sudah mematikan prefetch otomatis pada `Link`, lalu memakai
  intent-prefetch manual saat pointer masuk, fokus, atau pointer-down.
- Banyak halaman CRM dan transaksi merupakan Server Components, tetapi shell
  interaktif (`AppShell`, sidebar, topbar) merupakan Client Component.
- Repository sedang memiliki perubahan lokal besar terkait migrasi backend;
  pekerjaan ini tidak boleh mengembalikan atau menimpa perubahan tersebut.

## Goals

1. Mengurangi waktu tunggu yang dirasakan saat berpindah antar-route internal.
2. Mengurangi JavaScript yang dikirim/hydrate pada route tanpa mengubah UI atau
   otorisasi.
3. Menghapus file, import, atau dependency hanya jika tidak memiliki referensi
   runtime/test/build yang valid.
4. Membuktikan perubahan dengan production build, test, typecheck, lint, dan
   Lighthouse lokal.

## Non-goals dan Anti-goals

- Tidak menghapus fitur CRM, transaksi, audit, notifikasi, atau kode yang hanya
  dipakai oleh role tertentu.
- Tidak melakukan prefetch semua route sejak initial load.
- Tidak mengubah kebijakan database, auth, RLS, atau kontrak Server Action.
- Tidak mengubah infrastruktur hosting/CDN atau menambahkan dependency besar.
- Tidak menghapus file berdasarkan nama atau hasil pencarian tunggal; setiap
  penghapusan harus dikonfirmasi melalui seluruh referensi dan verifikasi build.

## Approaches

### A. Intent-prefetch + pengurangan hydration — dipilih

Pertahankan intent-prefetch yang sudah ada, ukur route transition dan bundle,
lalu optimalkan titik yang terbukti mahal: Client Component terlalu besar,
prefetch yang duplikatif, render ulang navigation config, atau query/layout yang
menahan navigasi. Pembersihan kode dilakukan berdasarkan referensi statis dan
hasil build.

Trade-off: membutuhkan pengukuran dan iterasi, tetapi paling kecil risikonya
untuk CRM internal dan tidak membebani initial load.

### B. Prefetch semua route

Mengaktifkan prefetch Next.js untuk semua menu.

Trade-off: perpindahan dapat terasa cepat setelah payload tersedia, tetapi
initial load, bandwidth, dan beban server meningkat. Tidak dipilih karena menu
role-based memiliki banyak route dan sebagian jarang digunakan.

### C. Refactor besar ke client-side data cache

Memindahkan data halaman ke cache client dan melakukan navigasi tanpa render
server penuh.

Trade-off: berpotensi cepat setelah cache terisi, tetapi memperbesar JavaScript,
memerlukan invalidasi data kompleks, dan berisiko pada data transaksi serta
otorisasi. Tidak sesuai untuk iterasi ini.

## Design

1. Buat baseline production menggunakan `npm run build` dan jalankan server
   production lokal; ukur Lighthouse mobile dan desktop bila lingkungan
   memungkinkan.
2. Audit bundle dan route transition dengan fokus pada AppShell, sidebar,
   topbar, page-level Client Components, icon imports, serta `router.prefetch`.
3. Perbaiki satu kelompok masalah berisiko rendah per iterasi. Kandidatnya:
   - deduplikasi handler/prefetch dan pengurangan render ulang navigation config;
   - pemindahan logika non-interaktif dari Client Component ke Server Component;
   - lazy-load komponen interaktif berat yang tidak tampil pada first paint;
   - cache header/aset lokal bila aman;
   - penghapusan file/import/dependency yang terbukti tidak direferensikan.
4. Setelah setiap kelompok perubahan, jalankan typecheck, lint, test terkait,
   dan build. Jalankan ulang Lighthouse untuk membandingkan FCP, LCP, TBT, CLS,
   Speed Index, dan empat skor kategori.
5. Jika bottleneck tersisa berasal dari PostgreSQL/TTFB atau lingkungan lokal,
   dokumentasikan sebagai rekomendasi infrastruktur, bukan workaround di UI.

## Success Criteria

- Navigasi menu utama tidak lagi melakukan request/prefetch duplikat.
- Bundle/hydration yang tidak perlu berkurang atau tidak meningkat secara
  material.
- Tidak ada regresi role, route, auth, atau transaksi.
- `npm test`, `npm run typecheck`, `npm run lint`, dan `npm run build` berhasil.
- Lighthouse menunjukkan perbaikan terukur; target skill adalah skor kategori
  minimal 90 dan metrik Core Web Vitals pada zona hijau bila dapat dicapai pada
  lingkungan lokal.

## Open Builder Decisions

- Menentukan perubahan teknis berdasarkan baseline dan audit aktual.
- Menentukan file yang aman dihapus setelah seluruh referensi diverifikasi.
- Mempertahankan prefetch manual jika hasil pengukuran menunjukkan manfaatnya;
  jika tidak, mengubah strateginya dengan bukti Lighthouse.
