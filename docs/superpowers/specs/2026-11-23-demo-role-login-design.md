# Desain Login Cepat Berbasis Role Demo

## Intent

Memudahkan demo aplikasi dengan tiga pilihan role (`Admin`, `Supervisor`, dan `Sales`) serta satu password demo bersama, tanpa meminta pengguna mengetik email. Setiap pilihan tetap masuk sebagai akun Supabase yang berbeda agar dashboard dan hak akses role tetap benar-benar teruji.

## Goals

- Menampilkan tiga pilihan role yang jelas dan mudah diklik pada halaman login.
- Meminta satu password bersama untuk akun demo.
- Memetakan role ke email akun demo di server, bukan dari nilai email yang dipercaya dari browser.
- Tetap memeriksa profil, `system_role`, dan `is_active` melalui alur auth yang sudah ada.
- Mempertahankan login email/password biasa untuk akun non-demo atau penggunaan produksi.

## Non-goals dan anti-goals

- Tidak mengubah `profiles.system_role` saat login.
- Tidak membuat satu akun Supabase memiliki tiga role.
- Tidak menghapus dukungan login email/password biasa.
- Tidak mengaktifkan shared password secara diam-diam untuk deployment produksi.

## Pendekatan yang dipilih

Login form memiliki mode login demo dengan tiga tombol role dan satu input password. Server action menerima `demoRole`, memilih email demo yang dikonfigurasi server-side, lalu menggunakan `signInWithPassword` seperti alur saat ini. Setelah login, role yang terbaca dari `profiles` harus sama dengan role yang dipilih; jika tidak sama, sesi dihentikan dan login ditolak.

Email demo dipusatkan pada konfigurasi server dengan default yang sama seperti akun seed utama. Fitur dapat dikendalikan melalui flag environment demo sehingga dapat dimatikan pada produksi. Password tetap divalidasi di server, tidak disimpan di source code, dan mengikuti environment `SEED_DEMO_PASSWORD`/konfigurasi deployment.

## UX dan aksesibilitas

- Tiga pilihan role dirender sebagai radio-style buttons dengan label teks, bukan icon-only controls.
- Role terpilih memiliki focus ring dan status visual yang jelas.
- Password tetap memiliki label, `autocomplete="current-password"`, dan pesan error `role="alert"`.
- Tombol submit tidak aktif selama server action berjalan.

## Validasi

- Tambahkan test untuk pemetaan role ke email demo.
- Tambahkan test bahwa role kosong/tidak dikenal ditolak.
- Tambahkan test bahwa mismatch antara role pilihan dan `profiles.system_role` menutup sesi.
- Jalankan typecheck, lint, test yang relevan, dan production build.
