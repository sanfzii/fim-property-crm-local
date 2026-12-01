# Route Navigation Performance Design

## Intent

Mempercepat perpindahan antar halaman protected saat pengguna mulai mengarah ke atau menekan menu navigasi, terutama pada perangkat touch. Saat ini `AppSidebar` dan `AppTopbar` menonaktifkan prefetch bawaan Next dan hanya memanggil `router.prefetch()` dari `mouseenter`/`focus`, sehingga tap langsung tidak mendapat kesempatan prefetch.

## Goals

- Memulai prefetch route pada pointer intent paling awal yang tersedia: hover, focus, dan `pointerdown`.
- Menjaga prefetch selektif agar semua route protected tidak dimuat sekaligus.
- Mempertahankan perilaku navigasi, kontrol role, badge, dan mobile drawer.
- Memiliki unit test untuk memastikan route yang sama hanya diprefetch sekali.

## Non-goals

- Mengubah autentikasi, query Supabase, payload halaman, atau kebijakan cache server.
- Mengaktifkan prefetch otomatis untuk seluruh menu.
- Menghapus fitur atau menambahkan dependency baru.

## Constraints

- Mengikuti Next.js App Router yang sudah digunakan proyek.
- Route protected tetap `force-dynamic`; prefetch hanya mengurangi waktu tunggu yang dapat diantisipasi, bukan menghilangkan query server.
- Tidak melakukan perubahan infrastructure/CDN.

## Approaches

1. **Prefetch berbasis intent** — dipilih. Reuse perilaku prefetch yang sudah ada, tambahkan dukungan pointer/touch, dan sentralisasikan deduplikasi dalam helper kecil yang mudah diuji. Dampak perubahan dan risiko regresinya rendah.
2. **Prefetch otomatis semua menu** — tidak dipilih karena route protected dinamis dapat memicu banyak request dan query sebelum pengguna membuka halaman.
3. **Optimasi server route** — ditunda karena menyentuh auth, badge, dan query data bisnis; baru dilakukan jika pengukuran setelah perubahan ini masih menunjukkan bottleneck server.

## Design

Buat helper `createIntentPrefetcher` yang menerima fungsi prefetch dan mengembalikan callback deduplicated berdasarkan `href`. `AppSidebar` dan `AppTopbar` menggunakan helper tersebut, lalu memanggilnya dari `onPointerEnter`, `onFocus`, dan `onPointerDown` pada link navigasi yang saat ini sudah memiliki intent prefetch. `prefetch={false}` tetap dipertahankan agar tidak terjadi prefetch massal berbasis viewport.

Verifikasi mencakup unit test helper, typecheck, lint, test suite, production build, dan smoke check server lokal.
