# Kurasin Toren Indonesia — Aplikasi Order & Setoran

Web admin statis (GitHub Pages) dengan database Supabase.

## File yang diupload ke GitHub
`index.html`, `version.js`, semua file `kt-*.js`, dan `config.js` (berisi Project URL + **publishable key** Supabase, jangan pernah memakai secret key).

## Database (Supabase → SQL Editor)
- Pemasangan baru: jalankan seluruh `schema.sql` sekali.
- Pembaruan dari versi lama: jalankan `update-v7-sampai-v17.sql` (aman dijalankan berulang).

## Fitur
Orderan (Done, Reschedule, Cancel, Edit, Hapus, filter periode/pelaksana, tanda kwitansi terkirim), kwitansi (gambar, PDF, WA), Customer (repeat order, filter periode, salin ke spreadsheet), Rekap Setoran per teknisi/korlap, Laporan (laba rugi, grafik, top 5, perbandingan periode), Pemasaran Meta Ads, THR, Master & Pengaturan.

## Rumus pembagian
- Teknisi 45%, korlap 50% dari harga jasa (bisa diganti nominal per jasa lewat kolom "Bagian pelaksana").
- Komisi korlap 5% dari (harga − diskon), hanya bila teknisi bekerja bersama korlap. Tip 100% untuk pelaksana dan tidak kena komisi.
- Diskon dan pajak ditanggung Kurasin: keduanya mengurangi tagihan customer, bagian teknisi/korlap tetap dihitung dari harga jasa penuh.
- Diskon ditanggung Kurasin. Bagian Kurasin = total − bagian pelaksana − komisi.
- Cash diterima pelaksana (disetor ke Kurasin); transfer diterima Kurasin (Kurasin membayar bagian pelaksana).
- Orderan belum lunas tidak masuk Customer dan Rekap sampai lunas.

## Struktur & cara update
Aplikasi dipecah per tab supaya update cukup mengganti file yang berubah:

| File | Isi |
|---|---|
| `kt-core.js` | Helper, hitungan pembagian, login, daftar tab |
| `kt-wilayah.js` | Data kecamatan/kota/provinsi |
| `kt-orders.js` | Tab Orderan |
| `kt-invoice.js` | Kwitansi, WA, Invoice DP/Pelunasan, Bukti Pelunasan |
| `kt-customer.js` / `kt-rekap.js` / `kt-laporan.js` / `kt-pemasaran.js` / `kt-thr.js` / `kt-master.js` | Tab masing-masing |
| `kt-periode.js` | Filter periode & perbandingan |
| `kt-boot.js` | Menjalankan aplikasi (paling akhir) |
| `version.js` | Nomor versi + daftar file |

Update: ganti file `kt-*.js` yang berubah di GitHub **lalu naikkan angka `version` di `version.js`**. Versi tampil di footer, dan browser otomatis memakai file terbaru (tanpa perlu hapus cache). `index.html` hanya diupload kalau tampilan/CSS-nya berubah. File lama `app.js` boleh dihapus dari GitHub.

## Aplikasi HP (PWA)
File tambahan: `manifest.json`, `sw.js`, folder `icons/` (5 file PNG). Upload semuanya ke GitHub (folder `icons` ikut diupload).
Pasang di Android: buka situs di Chrome, ketuk menu ⋮ → **Pasang aplikasi** / **Tambahkan ke layar utama**.
`sw.js` sengaja tidak menyimpan cache, jadi update tetap lewat `version.js` seperti biasa. Aplikasi tetap butuh internet.
