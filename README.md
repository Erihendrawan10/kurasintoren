# Aplikasi Order & Setoran

Web statis (HTML + JS) untuk GitHub Pages, database **Supabase** (PostgreSQL gratis, login admin, data aman lewat RLS).

## Kenapa Supabase
- Gratis untuk skala usaha kecil, database SQL sungguhan (bukan Google Sheet yang lambat dan rawan bentrok).
- Ada login bawaan, jadi data hanya bisa dibuka admin walau kode di GitHub publik.
- Bisa dipanggil langsung dari GitHub Pages tanpa server sendiri.

## Langkah pasang

### 1. Buat database
1. Daftar di https://supabase.com, klik **New project**.
2. Buka **SQL Editor > New query**, tempel seluruh isi `schema.sql`, klik **Run**.
3. Buka **Authentication > Users > Add user**, isi email + password admin. Centang "Auto confirm user".
4. Buka **Authentication > Sign In / Providers**, matikan **Allow new users to sign up** supaya orang lain tidak bisa mendaftar.
5. Buka **Project Settings > API**, salin **Project URL** dan **anon public key**.

### 2. Isi konfigurasi
Edit `config.js`, ganti `ISI_URL_PROJECT_SUPABASE` dan `ISI_ANON_PUBLIC_KEY`.

### 3. Upload ke GitHub
1. Buat repository baru di GitHub.
2. Upload `index.html`, `app.js`, `config.js`, `schema.sql`, `README.md`.
3. **Settings > Pages > Source: Deploy from a branch > main / (root)** lalu Save.
4. Buka alamat `https://USERNAME.github.io/NAMA-REPO/` dan login.

### 4. Setup awal (menu Master & Pengaturan)
1. Isi nama usaha, alamat, WA (tampil di kwitansi). Persentase bawaan: teknisi 45%, korlap 50%, komisi korlap 5%, THR 2.000.
2. Tambah teknisi dan korlap.
3. Tambah master jasa: harga customer dan modal (bagian teknisi).
4. Menu **Customer > Upload data customer**: unggah CSV/Excel data lama (ada template).
5. Menu **THR**: isi "Terkumpul awal" tiap orang.

## Rumus pembagian
- Laba standar = harga standar - modal
- Bagian pelaksana = modal + (45% teknisi atau 50% korlap) x laba
- Komisi korlap = 5% x omset standar, hanya jika dikerjakan teknisi (korlap yang mengerjakan = tanpa komisi)
- Total tagihan = harga standar - diskon + kelebihan/kekurangan
- Bagian owner = total tagihan - bagian pelaksana - komisi
- Diskon, kelebihan dan kekurangan (mis. flushing pipa) otomatis ditanggung/dinikmati owner.

## Rekap setoran
- Filter tanggal berdasarkan tanggal selesai. Orderan **belum lunas** dari periode sebelumnya otomatis ikut (baris kuning).
- Tiap orang: yang harus disetor ke owner (uang diterima pelaksana) dikurangi yang harus dibayar owner (bagian + komisi). Hasilnya "Setor X" (piutang owner) atau "Owner bayar X" (hutang owner).
- Centang baris lalu **Tandai lunas**.

## Catatan
- Data kecamatan diambil dari API wilayah publik (emsifa), default Jakarta, Jawa Barat, Banten. Tambah provinsi di menu Master.
- Repeat order: WA sama = jumlah order bertambah, alamat/nama customer ditimpa data terbaru, total value dijumlah, value terakhir diperbarui.
- THR: satu tanggal kerja dihitung sekali per orang. Tombol **Bayar THR** mereset nominal awal dan semua hari kerja jadi 0, riwayat tersimpan.
