-- ============================================================
-- Skema database Supabase (PostgreSQL) - Aplikasi Order & Setoran
-- Jalankan seluruh isi file ini di Supabase > SQL Editor > New query > Run
-- ============================================================
create extension if not exists pgcrypto;

-- Pengaturan (satu baris saja)
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  nama_usaha text default 'Nama Usaha',
  alamat_usaha text default '',
  no_wa_usaha text default '',
  pct_teknisi numeric default 45,   -- bagian teknisi dari laba (%)
  pct_korlap numeric default 50,    -- bagian korlap dari laba jika korlap yang mengerjakan (%)
  komisi_korlap numeric default 5,  -- komisi korlap dari omset jika dikerjakan teknisi (%)
  thr_per_hari numeric default 2000 -- nominal THR per tanggal kerja
);
insert into settings (id) values (1) on conflict do nothing;

-- Teknisi & korlap
create table if not exists workers (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  role text not null check (role in ('teknisi','korlap')),
  aktif boolean default true,
  thr_awal numeric default 0,       -- THR terkumpul sebelum pakai aplikasi
  created_at timestamptz default now()
);

-- Master jasa: harga ke customer & modal (bagian untuk teknisi)
create table if not exists services (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  harga numeric not null default 0,
  modal numeric not null default 0,
  aktif boolean default true
);

-- Data customer (key = nomor WA, format 62xxxx)
create table if not exists customers (
  wa text primary key,
  nama text,
  alamat text,
  kecamatan text,
  kota text,
  provinsi text,
  jumlah_order int default 0,
  total_value numeric default 0,
  last_value numeric default 0,
  first_order_date date,
  last_order_date date,
  updated_at timestamptz default now()
);

-- Orderan
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  no_urut bigint generated always as identity,
  tgl_order date not null,
  nama text not null,
  wa text not null,
  alamat text,
  kecamatan text,
  kota text,
  provinsi text,
  note text,
  status text not null default 'baru' check (status in ('baru','selesai')),
  tgl_selesai date,
  worker_id uuid references workers(id),
  korlap_id uuid references workers(id),
  items jsonb not null default '[]',
  diskon numeric default 0,
  penyesuaian numeric default 0,       -- kelebihan (+) / kekurangan (-), ditanggung owner
  penyesuaian_ket text,
  diterima_oleh text default 'pelaksana' check (diterima_oleh in ('pelaksana','owner')),
  omset_standar numeric default 0,
  total numeric default 0,
  modal_total numeric default 0,
  bagian_pelaksana numeric default 0,
  komisi_korlap numeric default 0,
  bagian_owner numeric default 0,
  setoran_lunas boolean default false,
  tgl_lunas date,
  counted_value numeric,               -- nilai yang sudah dihitung ke data customer
  created_at timestamptz default now()
);
create index if not exists orders_tgl_idx on orders (tgl_order);
create index if not exists orders_selesai_idx on orders (status, tgl_selesai);
create index if not exists orders_wa_idx on orders (wa);

-- Tanggal kerja untuk THR (satu tanggal dihitung sekali per orang)
create table if not exists thr_days (
  worker_id uuid references workers(id) on delete cascade,
  tanggal date not null,
  primary key (worker_id, tanggal)
);

-- Riwayat pembayaran THR
create table if not exists thr_payments (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid references workers(id) on delete set null,
  nama text,
  jumlah numeric,
  hari int,
  tgl_bayar date,
  created_at timestamptz default now()
);

-- Keamanan: hanya user yang sudah login (admin) yang boleh akses
do $$
declare t text;
begin
  foreach t in array array['settings','workers','services','customers','orders','thr_days','thr_payments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "admin_all" on %I', t);
    execute format('create policy "admin_all" on %I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- ===== Tambahan v2 (aman dijalankan ulang): pengaturan kwitansi =====
alter table settings add column if not exists logo_url text default '';
alter table settings add column if not exists footer_text text default 'Terima kasih sudah order';
-- Opsional: lanjutkan nomor INV dari nomor terakhir sebelumnya (mis. terakhir INV-01365 -> mulai 1366)
-- alter table orders alter column no_urut restart with 1366;

-- ===== Tambahan v3 (aman dijalankan ulang): rekap setoran per pekerja =====
alter table workers add column if not exists saldo_awal numeric default 0;
alter table settings add column if not exists info_bank text default '';
create table if not exists setoran_payments (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid references workers(id) on delete cascade,
  tanggal date not null,
  jumlah numeric not null,
  arah text not null check (arah in ('setor','bayar')),
  created_at timestamptz default now()
);
alter table setoran_payments enable row level security;
drop policy if exists "admin_all" on setoran_payments;
create policy "admin_all" on setoran_payments for all to authenticated using (true) with check (true);

-- ===== Tambahan v4 (aman dijalankan ulang): status orderan 'cancel' =====
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'orders'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%status%'
  loop
    execute format('alter table orders drop constraint %I', c);
  end loop;
  alter table orders add constraint orders_status_check check (status in ('baru','selesai','cancel'));
end $$;

-- ===== Tambahan v5 (aman dijalankan ulang): reset setoran & urutan kartu =====
alter table setoran_payments add column if not exists order_ids uuid[] default '{}';
alter table workers add column if not exists urutan int default 0;

-- ===== Tambahan v6 (aman dijalankan ulang): tip & status lunas pembayaran customer =====
alter table orders add column if not exists tip numeric default 0;
alter table orders add column if not exists cust_lunas boolean default true;
alter table orders add column if not exists cust_tgl_lunas date;

-- ===== Tambahan v7 (aman dijalankan ulang): note customer & biaya/pembelian untuk laporan =====
alter table customers add column if not exists note text;
create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  tanggal date not null,
  kategori text not null check (kategori in ('biaya','pembelian')),
  keterangan text,
  nominal numeric not null default 0,
  created_at timestamptz default now()
);
alter table expenses enable row level security;
drop policy if exists "admin_all" on expenses;
create policy "admin_all" on expenses for all to authenticated using (true) with check (true);

-- ===== Tambahan v8 (aman dijalankan ulang): pemasaran Meta Ads & sumber order =====
alter table orders add column if not exists sumber text;
create table if not exists ad_daily (
  id uuid primary key default gen_random_uuid(),
  tanggal date not null,
  platform text not null default 'meta',
  biaya numeric not null default 0,
  kontak integer not null default 0,
  note text,
  created_at timestamptz default now(),
  unique (tanggal, platform)
);
alter table ad_daily enable row level security;
drop policy if exists "admin_all" on ad_daily;
create policy "admin_all" on ad_daily for all to authenticated using (true) with check (true);

-- ===== Tambahan v12 (aman dijalankan ulang): catatan data customer sebelum order, untuk dikembalikan saat order dihapus =====
alter table orders add column if not exists cust_prev jsonb;

-- ===== Tambahan v15 (aman dijalankan ulang): tanda kwitansi sudah dikirim =====
alter table orders add column if not exists kw_sent_at timestamptz;

-- ===== Tambahan v16 (aman dijalankan ulang): pajak ditanggung Kurasin =====
alter table orders add column if not exists pajak numeric default 0;

-- ===== Tambahan v17 (aman dijalankan ulang): Invoice DP & pelunasan =====
alter table orders add column if not exists dp numeric default 0;
alter table orders add column if not exists dp_nilai numeric default 0;
alter table orders add column if not exists dp_ket text;
alter table orders add column if not exists dp_paid_at timestamptz;
alter table orders add column if not exists dp_metode text default 'transfer';
