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
