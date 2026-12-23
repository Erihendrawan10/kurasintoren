# Kurasin Toren Indonesia — Aplikasi Order & Setoran

Web admin statis (GitHub Pages) dengan database Supabase.

## File yang diupload ke GitHub
`index.html`, `app.js`, `config.js` (berisi Project URL + **publishable key** Supabase, jangan pernah memakai secret key).

## Database (Supabase → SQL Editor)
- Pemasangan baru: jalankan seluruh `schema.sql` sekali.
- Pembaruan dari versi lama: jalankan `update-v7-sampai-v17.sql` (aman dijalankan berulang).

## Fitur
Orderan (Done, Reschedule, Cancel, Edit, Hapus, filter periode/pelaksana, tanda kwitansi terkirim), kwitansi (gambar, PDF, WA), Customer (repeat order, filter periode, salin ke spreadsheet), Rekap Setoran per teknisi/korlap, Laporan (laba rugi, grafik, top 5, perbandingan periode), Pemasaran Meta Ads, THR, Master & Pengaturan.

## Rumus pembagian
- Teknisi 45%, korlap 50% dari harga jasa (bisa diganti nominal per jasa lewat kolom "Bagian pelaksana").
- Komisi korlap 5% dari (harga − diskon), hanya bila teknisi bekerja bersama korlap. Tip 100% untuk pelaksana dan tidak kena komisi.
- Diskon dan pajak ditanggung Kurasin: keduanya mengurangi tagihan customer, bagian teknisi/korlap tetap dihitung dari harga jasa penuh.
- DP (down payment) diterima Kurasin. Pada order cash, setoran pelaksana = (total − DP) − bagiannya. Kwitansi menampilkan DP dan sisa/pelunasan.
- Diskon ditanggung Kurasin. Bagian Kurasin = total − bagian pelaksana − komisi.
- Cash diterima pelaksana (disetor ke Kurasin); transfer diterima Kurasin (Kurasin membayar bagian pelaksana).
- Orderan belum lunas tidak masuk Customer dan Rekap sampai lunas.
