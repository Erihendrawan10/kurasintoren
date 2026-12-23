'use strict';
/* ===== Helpers ===== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => Number(v) || 0;
const rp = n => (n < 0 ? '-' : '') + 'Rp ' + Math.round(Math.abs(num(n))).toLocaleString('id-ID');
const pad = n => String(n).padStart(2, '0');
const isoLocal = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoLocal(new Date());
const monthStart = () => { const d = new Date(); return isoLocal(new Date(d.getFullYear(), d.getMonth(), 1)); };
const fmtD = s => (s ? s.split('-').reverse().join('/') : '');
const longD = s => new Date(s + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
const normWA = v => {
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('620')) d = '62' + d.slice(3);      // +62 0812...
  else if (d.startsWith('62')) { /* sudah format 62 */ }
  else if (d.startsWith('0')) d = '62' + d.slice(1);   // 0812...
  else if (d.startsWith('8')) d = '62' + d;            // 812... (tanpa 0)
  return d;
};
const dispWA = w => (w && w.startsWith('62') ? '0' + w.slice(2) : (w || ''));
const tc = s => String(s || '').toLowerCase().replace(/(^|[\s.\-\/(])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bDki\b/, 'DKI').replace(/\bDi\b/, 'DI');
const noKw = o => 'KW-' + String(o.no_urut || 0).padStart(4, '0');
const toNum = v => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d-]/g, '')) || 0);

let tt;
function toast(m, err) {
  const t = $('#toast'); t.textContent = m; t.className = err ? 'err show' : 'show';
  clearTimeout(tt); tt = setTimeout(() => (t.className = ''), err ? 5000 : 2500);
}
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(e.message || String(e), true); } };
function openModal(html) { $('#modalBox').innerHTML = html; $('#modal').hidden = false; document.body.classList.add('noscroll'); $('#modal').scrollTop = 0; fitReceipt(); }
/* Kwitansi/invoice dirancang berlebar tetap; di layar sempit (HP) diperkecil agar tampilannya sama dengan di laptop */
const rcWidth = el => (el.classList.contains('inv') ? 620 : 440);
function fitReceipt() {
  const el = document.getElementById('receipt'); if (!el) return;
  const W = rcWidth(el), pe = el.parentElement, cs = getComputedStyle(pe), avail = pe.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  el.style.width = W + 'px'; el.style.maxWidth = 'none'; el.style.zoom = '';
  if (avail && avail < W) { el.style.zoom = (avail / W).toFixed(4); }
  else el.style.margin = '0 auto 12px';
}
function closeModal() { $('#modal').hidden = true; $('#modalBox').innerHTML = ''; document.body.classList.remove('noscroll'); }

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); }
  catch { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); }
}
async function fetchAll(q) {
  let all = [], from = 0; const step = 1000;
  for (;;) {
    const { data, error } = await q().range(from, from + step - 1);
    if (error) throw error;
    all = all.concat(data);
    if (data.length < step) break;
    from += step;
  }
  return all;
}

/* ===== State ===== */
const cfg = window.APP_CONFIG || {};
let sb;
const S = { settings: {}, workers: [], services: [], orders: [], customers: [], wilayah: [], payments: [], expenses: [], ads: [] };
const F = {
  orders: { preset: 'max', from: '', to: '', status: '', q: '', worker: '' },
  rekap: { preset: 'month', from: monthStart(), to: today(), lunas: false, worker: '' },
  cust: { preset: 'max', q: '', from: '', to: '' },
  lap: { preset: 'month', from: monthStart(), to: today() },
  mkt: { preset: 'month', from: monthStart(), to: today() }
};
let TAB = 'orders';
const SEL = new Set();
const REK = new Set();
const wname = id => (S.workers.find(w => w.id === id) || {}).nama || '';

/* ===== Hitung pembagian =====
   dasar tagihan    = harga standar - diskon
   total tagihan    = dasar tagihan + tip
   bagian pelaksana = nominal "bagian pelaksana" jasa; jika kosong: 45% (teknisi) / 50% (korlap) x harga standar
                      + tip (100% untuk pelaksana)
   komisi korlap    = 5% x dasar tagihan (tip TIDAK dihitung), hanya jika dikerjakan teknisi
   bagian Kurasin   = total tagihan - bagian pelaksana - komisi   (diskon ditanggung Kurasin) */
function hitung(items, diskon, tip, role, adaKorlap, pajak = 0) {
  const s = S.settings; let std = 0, share = 0;
  const pct = (role === 'korlap' ? num(s.pct_korlap) : num(s.pct_teknisi)) / 100;
  items.forEach(i => {
    std += i.harga * i.qty;
    share += (i.modal > 0 ? i.modal : i.harga * pct) * i.qty;
  });
  share = Math.round(share);
  const base = std - diskon, total = base - pajak + tip, bagian = share + tip;
  const komisi = role !== 'korlap' && adaKorlap ? Math.round(base * num(s.komisi_korlap) / 100) : 0;
  return { std, mod: share, base, total, tip, bagian, komisi, pajak, owner: total - bagian - komisi };
}

/* ===== Init & auth ===== */
async function init() {
  if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.startsWith('ISI_')) {
    $('#auth').hidden = false; $('#login').hidden = true;
    $('#cfgmsg').textContent = 'Isi dulu SUPABASE_URL dan SUPABASE_ANON_KEY di config.js.';
    return;
  }
  sb = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  $('#login').onsubmit = run(async e => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: $('#em').value, password: $('#pw').value });
    if (error) throw error;
    await start();
  });
  $('#logout').onclick = run(async () => { await sb.auth.signOut(); location.reload(); });
  $('#tabs').innerHTML = TABS.map(([k, n]) => `<button data-t="${k}">${n}</button>`).join('');
  $('#tabs').onclick = run(async e => { const b = e.target.closest('button'); if (b) await go(b.dataset.t); });
  const { data: { session } } = await sb.auth.getSession();
  if (session) await start(); else $('#auth').hidden = false;
}
async function start() {
  $('#auth').hidden = true; $('#app').hidden = false;
  await loadMaster();
  S.orders = await fetchAll(() => sb.from('orders').select('*').order('tgl_order', { ascending: false }).order('created_at', { ascending: false }).order('id'));
  S.customers = await fetchAll(() => sb.from('customers').select('*').order('wa'));
  await loadPayments();
  await go(TAB);
  ensureWilayah().catch(e => { console.error(e); toast('Data kecamatan gagal dimuat — isi kab/kota & provinsi manual', true); });
}
async function loadMaster() {
  const [st, w, sv] = await Promise.all([
    sb.from('settings').select('*').eq('id', 1).single(),
    sb.from('workers').select('*').order('urutan').order('nama'),
    sb.from('services').select('*').order('nama')
  ]);
  for (const r of [st, w, sv]) if (r.error) throw r.error;
  S.settings = st.data; S.workers = w.data; S.services = sv.data;
  $('#brand').textContent = 'Kurasin Toren Indonesia';
}
async function reloadOrders() {
  S.orders = await fetchAll(() => sb.from('orders').select('*').order('tgl_order', { ascending: false }).order('created_at', { ascending: false }).order('id'));
  SEL.clear();
  if (TAB === 'orders') renderOrderList(); else if (TAB === 'rekap') renderRekap();
}

const TABS = [['orders', '📋 Orderan'], ['customers', '👥 Customer'], ['rekap', '💰 Rekap Setoran'], ['laporan', '📊 Laporan'], ['pemasaran', '📣 Pemasaran'], ['thr', '🎁 THR'], ['master', '⚙️ Master & Pengaturan']];
async function go(t) {
  TAB = t;
  $$('#tabs button').forEach(b => { const on = b.dataset.t === t; b.classList.toggle('on', on); if (on && b.scrollIntoView) b.scrollIntoView({ inline: 'center', block: 'nearest' }); });
  await ({ orders: viewOrders, customers: viewCustomers, rekap: viewRekap, laporan: viewLaporan, pemasaran: viewPemasaran, thr: viewThr, master: viewMaster }[t])();
}

/* ===== Wilayah (kecamatan -> kab/kota -> provinsi) ===== */
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); })); }
const WIL_BASES = ['https://emsifa.github.io/api-wilayah-indonesia/api/', 'https://www.emsifa.com/api-wilayah-indonesia/api/'];
async function wj(u) {
  let err;
  for (const b of WIL_BASES) {
    try { const r = await fetch(b + u); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } catch (e) { err = e; }
  }
  throw new Error('Gagal memuat data wilayah (' + u + '): ' + (err && err.message));
}
let wilP = null;
function ensureWilayah(force) {
  if (!force && S.wilayah.length) return Promise.resolve();
  if (!wilP || force) wilP = loadWilayah(force).catch(e => { wilP = null; throw e; });
  return wilP;
}
const wnorm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function wilSearch(q) {
  const n = wnorm(q), toks = n.split(' ').filter(Boolean); if (n.length < 2) return [];
  const first = [], rest = [];
  for (const w of S.wilayah) {
    w._h = w._h || wnorm(w.kec + ' ' + w.kota + ' ' + w.prov); w._k = w._k || wnorm(w.kec);
    if (!toks.every(t => w._h.includes(t))) continue;
    (w._k.startsWith(toks[0]) ? first : rest).push(w);
  }
  return first.concat(rest).slice(0, 8);
}
async function loadWilayah(force) {
  const ids = JSON.parse(localStorage.getItem('wil_prov') || '["31","32","36"]');
  if (!force) {
    try { const o = JSON.parse(localStorage.getItem('wil_cache') || 'null'); if (o && o.ids.join() === ids.join()) { S.wilayah = o.data; return; } } catch { /* abaikan */ }
  }
  toast('Memuat data kecamatan…');
  const provs = await wj('provinces.json'); const pmap = {}; provs.forEach(p => (pmap[p.id] = tc(p.name)));
  const regs = [];
  for (const id of ids) (await wj(`regencies/${id}.json`)).forEach(r => regs.push({ id: r.id, name: tc(r.name), prov: pmap[id] || '' }));
  const out = [];
  await pool(regs, 8, async r => {
    const ds = await wj(`districts/${r.id}.json`);
    ds.forEach(d => out.push({ kec: tc(d.name), kota: r.name, prov: r.prov, label: `${tc(d.name)}, ${r.name}, ${r.prov}` }));
  });
  out.sort((a, b) => a.label.localeCompare(b.label));
  S.wilayah = out;
  try { localStorage.setItem('wil_cache', JSON.stringify({ ids, data: out })); } catch { /* kuota penuh */ }
  toast('Data kecamatan siap (' + out.length + ')');
}

/* ===== ORDERAN ===== */
const ST = { baru: 'Menunggu', selesai: 'Selesai', cancel: 'Cancel' };
function filteredOrders(skipStatus) {
  const f = F.orders, q = f.q.toLowerCase();
  return S.orders.filter(o => (!f.from || o.tgl_order >= f.from) && (!f.to || o.tgl_order <= f.to) && (!f.worker || o.worker_id === f.worker || o.korlap_id === f.worker) && (skipStatus || !f.status || (f.status === 'kwbelum' ? o.status === 'selesai' && !o.kw_sent_at : f.status === 'belumlunas' ? o.status === 'selesai' && o.cust_lunas === false : o.status === f.status)) &&
    (!q || [o.nama, o.wa, dispWA(o.wa), o.alamat, o.kecamatan, o.kota].join(' ').toLowerCase().includes(q)));
}
async function viewOrders() {
  const f = F.orders; f.open = true; syncPreset(f);
  $('#view').innerHTML = `
  <div class="pagehead"><div class="pbtn"><button class="pri" id="o-new">＋ Orderan Baru</button></div></div>
  <div class="panel">
    <div class="fgrid">
      <div class="fld grow"><span>Cari</span><input type="search" id="o-q" placeholder="Nama / WA / alamat" value="${esc(f.q)}"></div>
      ${periodBar(f, 'o')}
      <div class="fld"><span>Pelaksana</span><select id="o-w"><option value="">Semua</option>${S.workers.map(w => `<option value="${w.id}">${esc(w.nama)} (${w.role === 'korlap' ? 'korlap' : 'teknisi'})</option>`).join('')}</select></div>
    </div>
    <div class="chips" id="o-chips"></div>
  </div>
  <div class="listbar">
    <button id="o-copy">📋 Salin untuk spreadsheet</button>
    <label class="chk"><input type="checkbox" id="o-hdr"> dengan header</label>
    <span id="o-info" class="muted"></span>
    <span class="muted kwleg">Tombol 🧾 Kwitansi: <b class="lg-o">oranye</b> = belum dikirim · <b class="lg-g">hijau</b> = sudah dikirim</span>
  </div>
  <div class="tw"><table class="otbl"><thead><tr><th><input type="checkbox" id="o-all" title="Pilih semua"></th><th>Tgl</th><th>Customer</th><th>Lokasi</th><th>Status</th><th>Pelaksana</th><th class="r">Total</th><th>Aksi</th></tr></thead><tbody id="o-list"></tbody></table></div>`;
  $('#o-new').onclick = () => orderForm();
  $('#o-w').value = f.worker;
  $('#o-w').onchange = e => { f.worker = e.target.value; renderOrderList(); };
  bindPeriod(f, 'o', renderOrderList);
  $('#o-q').oninput = e => { f.q = e.target.value; renderOrderList(); };
  $('#o-chips').onclick = e => { const b = e.target.closest('[data-st]'); if (b) { f.status = b.dataset.st; renderOrderList(); } };
  $('#o-all').onchange = e => { filteredOrders().filter(o => o.status !== 'cancel').slice(0, 300).forEach(o => (e.target.checked ? SEL.add(o.id) : SEL.delete(o.id))); renderOrderList(); };
  $('#o-copy').onclick = run(async () => {
    let l = filteredOrders().filter(o => o.status !== 'cancel'); const picked = l.filter(o => SEL.has(o.id)); if (picked.length) l = picked;
    if (!l.length) throw new Error('Tidak ada orderan untuk disalin');
    l = [...l].sort((a, b) => a.tgl_order.localeCompare(b.tgl_order) || String(a.created_at).localeCompare(String(b.created_at)));
    const c = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
    const rows = l.map(o => [fmtD(o.tgl_order), o.nama, o.wa, o.alamat, o.kecamatan, o.kota, o.provinsi, o.note].map(c).join('\t'));
    if ($('#o-hdr').checked) rows.unshift(['Tanggal', 'Nama', 'No WA', 'Alamat / Maps', 'Kecamatan', 'Kab/Kota', 'Provinsi', 'Note'].join('\t'));
    await copyText(rows.join('\n'));
    toast(`${l.length} orderan disalin (yang cancel tidak ikut) — tinggal paste di spreadsheet`);
  });
  $('#o-list').onchange = e => { const id = e.target.dataset.sel; if (id) { e.target.checked ? SEL.add(id) : SEL.delete(id); updOInfo(); } };
  $('#o-list').onclick = run(async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const o = S.orders.find(x => x.id === b.dataset.id); if (!o) return;
    switch (b.dataset.act) {
      case 'wa': openWa(o.wa); break;
      case 'edit': orderForm(o); break;
      case 'done': case 'finish': finishForm(o); break;
      case 'kw': showReceipt(o.id); break;
      case 'dpinv': num(o.dp) > 0 ? dpInvoice(o.id) : dpForm(o); break;
      case 'kwsent': await setKwSent(o, !o.kw_sent_at); break;
      case 'resched': reschedForm(o); break;
      case 'lunas': lunasForm(o); break;
      case 'cancel': await setOrderStatus(o, 'cancel', `Cancel orderan ${o.nama}?\nOrderan tidak akan masuk rekap setoran dan data customer.`); break;
      case 'reopen': await setOrderStatus(o, 'baru'); break;
      case 'del': await deleteOrder(o); break;
    }
  });
  renderOrderList();
}
function updOInfo() { const l = filteredOrders(); $('#o-info').textContent = `${l.length} orderan${l.length > 300 ? ' (tampil 300 teratas)' : ''} · ${[...SEL].filter(id => l.some(o => o.id === id)).length} dipilih`; }
const menu = items => `<div class="mn"><button class="ib" data-menu title="Aksi lainnya" aria-label="Aksi lainnya">⋯</button><div class="ml" hidden>${items}</div></div>`;
function orderActions(o) {
  const b = (act, label, cls = '') => `<button class="${cls}" data-act="${act}" data-id="${o.id}">${label}</button>`;
  if (o.status === 'baru') return b('done', '✔ Done', 'pri') + menu(b('dpinv', '🧾 Invoice DP') + b('resched', '📅 Reschedule') + b('edit', '✎ Edit') + b('cancel', '✖ Cancel', 'warn') + b('del', '🗑 Hapus', 'x'));
  if (o.status === 'selesai') {
    const belum = o.cust_lunas === false;
    return (belum ? b('lunas', '💰 Lunas', 'pri') : `<button class="${o.kw_sent_at ? 'green' : 'amber'}" data-act="kw" data-id="${o.id}" title="${o.kw_sent_at ? 'Kwitansi sudah dikirim' : 'Kwitansi belum dikirim'}">🧾 Kwitansi</button>`) + menu((belum ? b('kw', '🧾 Kwitansi') : '') + (num(o.dp) > 0 ? b('dpinv', '🧾 Invoice DP') : '') + b('kwsent', o.kw_sent_at ? '↩ Tandai kwitansi belum dikirim' : '✅ Tandai kwitansi terkirim') + b('finish', '✎ Ubah pengerjaan') + b('edit', '✎ Edit') + b('del', '🗑 Hapus', 'x'));
  }
  return b('reopen', '↺ Aktifkan lagi', 'pri') + menu(b('edit', '✎ Edit') + b('del', '🗑 Hapus', 'x'));
}
/* menu aksi (⋯): posisi fixed supaya tidak terpotong tabel */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-menu]');
  $$('.ml').forEach(m => { if (!t || m.previousElementSibling !== t) m.hidden = true; });
  if (!t) return;
  const m = t.nextElementSibling; m.hidden = !m.hidden;
  if (!m.hidden) { const r = t.getBoundingClientRect(); m.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8)) + 'px'; m.style.left = Math.max(8, r.right - m.offsetWidth) + 'px'; }
});
window.addEventListener('scroll', () => $$('.ml').forEach(m => (m.hidden = true)), true);
function renderOrderList() {
  const base = filteredOrders(true), l = filteredOrders(), cnt = k => base.filter(o => o.status === k).length;
  $('#o-chips').innerHTML = [['', 'Semua', base.length], ['baru', 'Menunggu', cnt('baru')], ['belumlunas', '💰 Belum Lunas', base.filter(o => o.status === 'selesai' && o.cust_lunas === false).length], ['selesai', 'Selesai', cnt('selesai')], ['cancel', 'Cancel', cnt('cancel')], ['kwbelum', '📨 Kwitansi belum dikirim', base.filter(o => o.status === 'selesai' && !o.kw_sent_at).length]]
    .map(([k, n, c]) => `<button class="chip ${F.orders.status === k ? 'on' : ''}" data-st="${k}">${n} <span>${c}</span></button>`).join('');
  $('#o-list').innerHTML = l.slice(0, 300).map(o => {
    const late = o.status === 'baru' && o.tgl_order < today() ? '<br><span class="late">lewat jadwal</span>' : '';
    const addr = /^https?:\/\//i.test((o.alamat || '').trim()) ? `<a href="${esc(o.alamat.trim())}" target="_blank" rel="noopener">📍 Buka Maps</a>` : esc(o.alamat);
    const wil = [o.kecamatan, shortKota(o.kota)].filter(Boolean).join(', ');
    const belum = o.status === 'selesai' && o.cust_lunas === false ? ' <span class="badge cancel">Belum lunas</span>' : '';
    return `<tr class="${o.status}">
      <td>${o.status === 'cancel' ? '' : `<input type="checkbox" data-sel="${o.id}" ${SEL.has(o.id) ? 'checked' : ''}>`}</td>
      <td class="nw">${fmtD(o.tgl_order)}${late}</td>
      <td><b>${esc(o.nama)}</b><br><span class="muted">${esc(dispWA(o.wa))}</span> <button type="button" class="wab" data-act="wa" data-id="${o.id}" title="Chat WhatsApp ke ${esc(dispWA(o.wa))}" aria-label="Chat WhatsApp"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="#fff" d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.3-1.1A8.5 8.5 0 1 0 12 3.5zm4.6 11.9c-.2.6-1.2 1.1-1.7 1.2-.4.1-1 .1-1.6-.1-.4-.1-.9-.3-1.5-.6-2.6-1.1-4.2-3.7-4.4-3.9-.1-.2-1-1.3-1-2.5s.6-1.8.9-2.1c.2-.2.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 1.9c.1.1.1.3 0 .4l-.3.5-.4.4c-.1.1-.2.3-.1.5.5.8 1.1 1.5 1.9 2 .6.4 1.1.6 1.4.7.2.1.4.1.5-.1l.7-.9c.2-.2.3-.2.5-.1l1.8.9c.2.1.3.2.4.3.1.2.1.8-.1 1.4z"/></svg></button></td>
      <td>${esc(wil)}${addr ? `<div class="muted oaddr">${addr}</div>` : ''}${o.note ? `<div class="muted">📝 ${esc(o.note)}</div>` : ''}</td>
      <td><span class="badge ${o.status}">${ST[o.status] || o.status}</span>${belum}${num(o.dp) > 0 ? `<div class="muted">DP ${rp(o.dp)} · ${o.dp_paid_at ? '✅ dibayar' : 'belum dibayar'}</div>` : ''}</td>
      <td>${esc(wname(o.worker_id))}</td>
      <td class="r nw">${o.status === 'selesai' ? rp(o.total) : ''}</td>
      <td class="tact">${orderActions(o)}</td></tr>`;
  }).join('') || '<tr><td colspan="8" class="muted" style="text-align:center;padding:28px">Belum ada orderan di filter ini</td></tr>';
  updOInfo();
}
async function setOrderStatus(o, status, ask) {
  if (ask && !confirm(ask)) return;
  if (status === 'cancel' && o.counted_value != null) { await uncountCustomer(o); const u = await sb.from('orders').update({ counted_value: null }).eq('id', o.id); if (u.error) throw u.error; }
  const { error } = await sb.from('orders').update({ status }).eq('id', o.id); if (error) throw error;
  await reloadOrders(); toast(status === 'cancel' ? 'Orderan dicancel' : 'Orderan diaktifkan lagi');
}
function lunasForm(o) {
  openModal(`<h3>Tandai Lunas — ${esc(o.nama)}</h3><div class="form">
    <div class="calc"><div><span>Total tagihan</span><b>${rp(o.total)}</b></div></div>
    <div class="two"><label>Pembayaran<select id="ln-m"><option value="pelaksana">Cash</option><option value="owner">Transfer</option></select></label>
    <label>Tanggal bayar<input type="date" id="ln-d" value="${today()}"></label></div>
    <div class="acts"><button class="pri" id="ln-ok">✔ Lunas & buka kwitansi</button><button id="ln-no">Batal</button></div></div>`);
  $('#ln-m').value = 'owner';   // default Transfer ke Kurasin
  $('#ln-no').onclick = closeModal;
  $('#ln-ok').onclick = run(async () => {
    const { error } = await sb.from('orders').update({ cust_lunas: true, cust_tgl_lunas: $('#ln-d').value || today(), diterima_oleh: $('#ln-m').value }).eq('id', o.id);
    if (error) throw error;
    await syncCustomer({ ...o, cust_lunas: true }, num(o.total) - num(o.tip));
    if (o.worker_id && o.tgl_selesai) { const t = await sb.from('thr_days').upsert({ worker_id: o.worker_id, tanggal: o.tgl_selesai }, { onConflict: 'worker_id,tanggal', ignoreDuplicates: true }); if (t.error) throw t.error; }
    closeModal(); await reloadOrders(); toast('Ditandai lunas'); showReceipt(o.id);
  });
}
function reschedForm(o) {
  openModal(`<h3>Reschedule — ${esc(o.nama)}</h3>
  <p class="muted">Hanya mengubah tanggal pengerjaan. Tanggal sekarang: <b>${fmtD(o.tgl_order)}</b></p>
  <div class="form"><label>Tanggal pengerjaan baru<input type="date" id="rs-date" value="${o.tgl_order < today() ? today() : o.tgl_order}" required></label>
  <div class="acts"><button class="pri" id="rs-ok">Simpan tanggal</button><button id="rs-no">Batal</button></div></div>`);
  $('#rs-no').onclick = closeModal;
  $('#rs-ok').onclick = run(async () => {
    const d = $('#rs-date').value; if (!d) throw new Error('Pilih tanggal baru');
    const { error } = await sb.from('orders').update({ tgl_order: d }).eq('id', o.id); if (error) throw error;
    closeModal(); await reloadOrders(); toast('Dijadwalkan ulang ke ' + fmtD(d));
  });
}

const extraSumber = new Set();
const sumberLabel = k => (k === 'meta' ? 'Meta Ads' : k === 'lainnya' ? 'Lainnya' : k || '');
/* Meta Ads & Lainnya selalu ada; platform baru otomatis muncul dari data order + yang baru ditambah */
function sumberList() {
  const ks = new Set([...S.orders.map(x => x.sumber), ...extraSumber].filter(k => k && k !== 'meta' && k !== 'lainnya'));
  return [['meta', 'Meta Ads'], ['lainnya', 'Lainnya'], ...[...ks].sort().map(k => [k, k])];
}
function orderForm(o) {
  const isNew = !o; o = o || { tgl_order: today() };
  openModal(`<h3 style="margin-top:0">${isNew ? 'Orderan Baru' : 'Edit Orderan'}</h3>
  <form id="of" class="form">
    <div class="two">
      <label>Tanggal order<input type="date" name="tgl_order" required value="${o.tgl_order}"></label>
      <label>No WA<input name="wa" required inputmode="tel" value="${esc(dispWA(o.wa))}" placeholder="08xx / +62xx / 62xx / 8xx"></label>
    </div>
    <div id="dup-hint" class="hint amber"></div>
    <div id="cust-hint" class="hint"></div>
    <div id="cancel-hint" class="hint amber"></div>
    <label>Nama<input name="nama" required value="${esc(o.nama)}"></label>
    <label>Alamat lengkap / link Maps<textarea name="alamat" rows="3">${esc(o.alamat)}</textarea></label>
    <div class="field"><span class="flabel">Kecamatan — ketik nama lalu pilih dari daftar (kab/kota & provinsi terisi otomatis)</span>
      <div class="ac"><input name="kecamatan" autocomplete="off" value="${esc(o.kecamatan)}"><div class="ac-list" id="ac-list" hidden></div></div>
      <div id="wil-st" class="muted"></div></div>
    <div class="two">
      <label>Kab/Kota<input name="kota" value="${esc(o.kota)}"></label>
      <label>Provinsi<input name="provinsi" value="${esc(o.provinsi)}"></label>
    </div>
    <label>Note<textarea name="note" rows="2">${esc(o.note)}</textarea></label>
    <label>Sumber order<select name="sumber"></select></label>
    <div class="acts"><button type="button" class="pri" id="of-save">Simpan</button><button type="button" id="of-cancel">Batal</button></div>
  </form>`);
  const f = $('#of').elements;
  const fillSumber = val => {
    f.sumber.innerHTML = '<option value="">— pilih —</option>' + sumberList().map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('') + '<option value="__new">＋ Tambah sumber baru…</option>';
    f.sumber.value = val || '';
  };
  fillSumber(o.sumber);
  f.sumber.onchange = () => {
    if (f.sumber.value !== '__new') return;
    const nm = (prompt('Nama sumber / platform baru (mis. TikTok Ads, Google Ads):') || '').trim();
    if (!nm) { f.sumber.value = ''; return; }
    const ex = sumberList().find(([k, l]) => k.toLowerCase() === nm.toLowerCase() || l.toLowerCase() === nm.toLowerCase());
    if (ex) { f.sumber.value = ex[0]; return; }
    extraSumber.add(nm); fillSumber(nm);
  };
  const dupOf = () => {
    const w = normWA(f.wa.value);
    if (w.length < 9 || !f.tgl_order.value) return [];
    return S.orders.filter(x => x.status !== 'cancel' && x.wa === w && x.tgl_order === f.tgl_order.value && x.id !== o.id);
  };
  const hint = () => {
    const w = normWA(f.wa.value), ok = w.length >= 9;
    const dp = dupOf();
    $('#dup-hint').innerHTML = dp.length ? `⚠ <b>Order dengan nomor & tanggal ini sudah ada</b> (cegah dobel):<br>${dp.map(x => `<div class="dupi"><b>${esc(x.nama)}</b> · ${fmtD(x.tgl_order)} · ${x.status === 'selesai' ? 'Selesai' : 'Baru'}${x.kecamatan ? ' · ' + esc(x.kecamatan) : ''}<br><span class="muted">${esc(x.alamat)}${x.note ? ' — ' + esc(x.note) : ''}</span> <button type="button" data-open="${x.id}">Buka order ini</button></div>`).join('')}` : '';
    const c = ok && S.customers.find(x => x.wa === w);
    $('#cust-hint').innerHTML = c ? `Customer lama: <b>${esc(c.nama)}</b> · ${c.jumlah_order}× order · total ${rp(c.total_value)} · terakhir ${rp(c.last_value)}. Orderan ini dihitung sebagai <b>repeat order</b>.` : '';
    const cx = isNew && ok ? S.orders.filter(x => x.status === 'cancel' && x.wa === w).slice(0, 3) : [];
    $('#cancel-hint').innerHTML = cx.length ? `Ada orderan <b>cancel</b> dari nomor ini. Aktifkan kembali dengan tanggal di atas: ${cx.map(x => `<button type="button" data-react="${x.id}">${fmtD(x.tgl_order)}${x.kecamatan ? ' · ' + esc(x.kecamatan) : ''}</button>`).join(' ')}` : '';
    if (c && isNew) for (const k of ['nama', 'alamat', 'kecamatan', 'kota', 'provinsi', 'note']) if (!f[k].value && c[k]) f[k].value = c[k];
  };
  f.wa.addEventListener('input', hint); f.wa.addEventListener('blur', hint); f.tgl_order.addEventListener('change', hint);
  $('#dup-hint').onclick = e => { const b = e.target.closest('[data-open]'); const x = b && S.orders.find(y => y.id === b.dataset.open); if (x) orderForm(x); };
  hint();
  $('#cancel-hint').onclick = run(async e => {
    const b = e.target.closest('[data-react]'); if (!b) return;
    const x = S.orders.find(y => y.id === b.dataset.react); if (!x) return;
    if (!$('#of').reportValidity()) return;
    const v = Object.fromEntries(new FormData($('#of')));
    if (!confirm(`Aktifkan kembali orderan cancel ${fmtD(x.tgl_order)} (${x.nama}) dengan tanggal ${fmtD(v.tgl_order)}?`)) return;
    const pick = k => String(v[k] || '').trim() || x[k] || '';
    const row = { status: 'baru', tgl_order: v.tgl_order, nama: pick('nama'), alamat: pick('alamat'), kecamatan: pick('kecamatan'), kota: pick('kota'), provinsi: pick('provinsi'), note: pick('note') };
    const { error } = await sb.from('orders').update(row).eq('id', x.id); if (error) throw error;
    closeModal(); await reloadOrders(); toast('Orderan diaktifkan kembali');
  });
  /* kecamatan: autocomplete -> kab/kota & provinsi */
  const acl = $('#ac-list');
  const pickW = w => { f.kecamatan.value = w.kec; f.kota.value = w.kota; f.provinsi.value = w.prov; acl.hidden = true; };
  const showAc = () => {
    const m = wilSearch(f.kecamatan.value);
    if (!m.length) { acl.hidden = true; return; }
    acl._m = m;
    acl.innerHTML = m.map((w, i) => `<div class="ac-item" data-i="${i}"><b>${esc(w.kec)}</b><span class="muted">${esc(w.kota)}, ${esc(w.prov)}</span></div>`).join('');
    acl.hidden = false;
  };
  f.kecamatan.addEventListener('input', showAc);
  f.kecamatan.addEventListener('focus', showAc);
  acl.addEventListener('mousedown', e => { e.preventDefault(); const it = e.target.closest('.ac-item'); if (it && acl._m) pickW(acl._m[+it.dataset.i]); });
  f.kecamatan.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (!acl.hidden && acl._m && acl._m[0]) pickW(acl._m[0]); } });
  f.kecamatan.addEventListener('blur', () => {
    acl.hidden = true;
    const v = wnorm(f.kecamatan.value); if (!v) return;
    const c = S.wilayah.filter(w => wnorm(w.kec) === v);
    if (c.length === 1) pickW(c[0]);
    else if (c.length > 1 && !c.some(w => w.kota === f.kota.value)) toast(`Ada ${c.length} kecamatan bernama itu — pilih dari daftar (lengkap dengan kota)`);
  });
  const wilInit = () => {
    const st = $('#wil-st'); if (!st) return;
    if (S.wilayah.length) { st.textContent = ''; return; }
    st.textContent = 'Memuat data kecamatan…';
    ensureWilayah().then(() => { const e = $('#wil-st'); if (e) e.textContent = ''; })
      .catch(() => { const e = $('#wil-st'); if (!e) return; e.innerHTML = 'Data kecamatan gagal dimuat. <button type="button" id="wil-retry">Coba lagi</button> Kab/kota & provinsi bisa diisi manual.'; $('#wil-retry').onclick = () => { wilP = null; wilInit(); }; });
  };
  wilInit();
  $('#of-cancel').onclick = closeModal;
  $('#of-save').onclick = run(async () => {
    if (!$('#of').reportValidity()) return;
    const v = Object.fromEntries(new FormData($('#of')));
    const row = { tgl_order: v.tgl_order, nama: v.nama.trim(), wa: normWA(v.wa), alamat: v.alamat.trim(), kecamatan: v.kecamatan.trim(), kota: v.kota.trim(), provinsi: v.provinsi.trim(), note: v.note.trim(), sumber: v.sumber || null };
    const dp = dupOf();
    if (dp.length && !confirm(`Sudah ada order ${dp[0].nama} dengan nomor & tanggal yang sama.\nTetap simpan sebagai order baru (dobel)?`)) return;
    if (o.id && o.counted_value != null && row.wa !== o.wa) throw new Error('No WA orderan yang sudah selesai tidak bisa diubah. Hapus orderan ini lalu input ulang.');
    const { error } = o.id ? await sb.from('orders').update(row).eq('id', o.id) : await sb.from('orders').insert(row);
    if (error) throw error;
    closeModal(); await reloadOrders(); toast('Tersimpan');
  });
}

async function cleanThrDay(workerId, tanggal, exceptId) {
  if (!workerId || !tanggal) return;
  const still = S.orders.some(x => x.id !== exceptId && x.status === 'selesai' && x.cust_lunas !== false && x.worker_id === workerId && x.tgl_selesai === tanggal);
  if (!still) await sb.from('thr_days').delete().eq('worker_id', workerId).eq('tanggal', tanggal);
}
/* Keluarkan order dari data customer (dipakai saat hapus, cancel, atau berubah jadi belum lunas) */
async function uncountCustomer(o) {
  if (o.counted_value == null) return;
  const c = S.customers.find(x => x.wa === o.wa);
  if (!c) return;
  const n = Math.max(0, num(c.jumlah_order) - 1);
  if (n === 0) {
    const r = await sb.from('customers').delete().eq('wa', c.wa); if (r.error) throw r.error;
    S.customers = S.customers.filter(x => x.wa !== c.wa);
    return;
  }
  const total = Math.max(0, num(c.total_value) - num(o.counted_value));
  const row = { ...c, jumlah_order: n, total_value: total, updated_at: new Date().toISOString() };
  const wasLatest = !c.last_order_date || o.tgl_order >= c.last_order_date;
  const rest = S.orders.filter(x => x.id !== o.id && x.wa === o.wa && x.counted_value != null)
    .sort((p, q) => q.tgl_order.localeCompare(p.tgl_order) || String(q.created_at).localeCompare(String(p.created_at)));
  if (rest.length) {
    /* ada orderan sebelumnya: customer kembali ke data orderan terakhir yang tersisa */
    const l = rest[0];
    Object.assign(row, { nama: l.nama, alamat: l.alamat, kecamatan: l.kecamatan, kota: l.kota, provinsi: l.provinsi, note: l.note, last_value: num(l.counted_value), last_order_date: l.tgl_order });
  } else if (wasLatest) {
    if (o.cust_prev) Object.assign(row, o.cust_prev);   // data customer sebelum orderan ini (mis. hasil upload data lama)
    else Object.assign(row, { last_value: Math.round(total / n) });   // tanpa catatan lama: pakai rata-rata value
  }
  const r = await sb.from('customers').upsert(row, { onConflict: 'wa' }); if (r.error) throw r.error;
  Object.assign(c, row);
}
async function deleteOrder(o) {
  if (!confirm(`Hapus orderan ${o.nama} (${fmtD(o.tgl_order)})?\nSemua data terkait ikut dihapus/disesuaikan: customer, rekap setoran, komisi korlap, dan THR.`)) return;
  if (isSettled(o) && !confirm('Orderan ini sudah termasuk setoran yang dibayar. Menghapusnya akan mengubah saldo. Tetap hapus?')) return;
  const { error } = await sb.from('orders').delete().eq('id', o.id); if (error) throw error;
  await uncountCustomer(o);
  if (o.status === 'selesai') await cleanThrDay(o.worker_id, o.tgl_selesai, o.id);
  const hit = S.payments.filter(p => (p.order_ids || []).includes(o.id));
  for (const p of hit) { const r = await sb.from('setoran_payments').update({ order_ids: p.order_ids.filter(x => x !== o.id) }).eq('id', p.id); if (r.error) throw r.error; }
  if (hit.length) await loadPayments();
  await reloadOrders(); toast('Orderan dan data terkait dihapus');
}

/* -- Selesaikan / input jasa & teknisi -- */
function itemRow(it = {}) {
  return `<div class="irow"><input class="i-nama" list="dl-svc" placeholder="Nama jasa" value="${esc(it.nama)}"><input class="i-qty" type="number" min="1" value="${it.qty || 1}"><input class="i-harga" type="number" min="0" placeholder="Harga" aria-label="Harga" value="${it.harga ?? ''}"><input class="i-modal" type="number" min="0" placeholder="Bag. pelaksana" title="Nominal bagian pelaksana per unit. Kosongkan = otomatis 45% (teknisi) / 50% (korlap) dari harga" value="${it.modal > 0 ? it.modal : ''}"><button type="button" class="x i-del">✕</button></div>`;
}
function finishForm(o) {
  const actW = S.workers.filter(w => w.aktif || w.id === o.worker_id);
  const korlaps = S.workers.filter(w => w.role === 'korlap' && (w.aktif || w.id === o.korlap_id));
  const defKorlap = o.status === 'selesai' ? o.korlap_id : (korlaps.find(k => k.aktif) || {}).id;
  const items = o.items && o.items.length ? o.items : [{}];
  openModal(`<h3 style="margin-top:0">${o.status === 'selesai' ? 'Ubah Pengerjaan' : 'Done — Input Pengerjaan'}: ${esc(o.nama)}</h3>
  <form id="ff" class="form">
    ${num(o.penyesuaian) ? `<div class="hint amber">Orderan ini punya penyesuaian lama ${rp(o.penyesuaian)} yang tidak dipakai lagi. Jika perlu, isi sebagai tip.</div>` : ''}
    <div class="two">
      <label>Tanggal selesai<input type="date" name="tgl_selesai" required value="${o.tgl_selesai || today()}"></label>
      <label>Dikerjakan oleh<select name="worker_id" required><option value="">— pilih —</option>${actW.map(w => `<option value="${w.id}" ${w.id === o.worker_id ? 'selected' : ''}>${esc(w.nama)} (${w.role})</option>`).join('')}</select></label>
    </div>
    <label id="korlap-wrap">Korlap penerima komisi<select name="korlap_id"><option value="">— tanpa korlap —</option>${korlaps.map(k => `<option value="${k.id}" ${k.id === defKorlap ? 'selected' : ''}>${esc(k.nama)}</option>`).join('')}</select></label>
    <div class="muted">Jasa yang dipesan. Kolom bagian pelaksana boleh dikosongkan (otomatis 45% teknisi / 50% korlap), atau isi nominal sendiri.</div>
    <div class="ih"><span>Jasa</span><span>Qty</span><span>Harga</span><span>Bag. pelaksana</span><span></span></div>
    <div id="items">${items.map(itemRow).join('')}</div>
    <div><button type="button" id="add-item">+ Tambah jasa</button></div>
    <datalist id="dl-svc">${S.services.filter(s => s.aktif).map(s => `<option value="${esc(s.nama)}">`).join('')}</datalist>
    <div class="two">
      <label>Diskon (Rp)<input type="number" name="diskon" min="0" value="${num(o.diskon)}"></label>
      <label>Tip (Rp) — 100% untuk pelaksana<input type="number" name="tip" min="0" value="${num(o.tip)}"></label>
    </div>
    <label>Pajak (Rp) — mengurangi tagihan customer, ditanggung Kurasin<input type="number" name="pajak" min="0" value="${num(o.pajak)}"></label>
    <div class="two">
      <label>Pembayaran<select name="diterima_oleh"><option value="pelaksana">Cash</option><option value="owner">Transfer</option></select></label>
      <label>Status pembayaran<select name="lunas"><option value="1">Lunas</option><option value="0">Belum lunas</option></select></label>
    </div>
    <div id="calc" class="calc"></div>
    <div class="acts"><button type="button" class="pri" id="ff-wa">✔ Done & buka kwitansi</button><button type="button" id="ff-save">Simpan saja</button><button type="button" id="ff-cancel">Batal</button></div>
  </form>`);
  $('#ff').elements.diterima_oleh.value = o.status === 'baru' ? 'owner' : (o.diterima_oleh || 'owner');   // default Transfer ke Kurasin
  $('#ff').elements.lunas.value = o.cust_lunas === false ? '0' : '1';
  const recalc = () => {
    const r = readFinish();
    $('#korlap-wrap').style.display = r.role === 'korlap' ? 'none' : '';
    const c = r.c;
    $('#calc').innerHTML = `<div><span>Total tagihan customer</span><b>${rp(c.total)}</b></div><div><span>Bagian pelaksana${c.tip ? ' (termasuk tip)' : ''}</span><b>${rp(c.bagian)}</b></div><div><span>Komisi korlap</span><b>${rp(c.komisi)}</b></div>${c.pajak ? `<div><span>Pajak (ditanggung Kurasin)</span><b>${rp(c.pajak)}</b></div>` : ''}<div><span>Bagian Kurasin</span><b>${rp(c.owner)}</b></div>`;
  };
  $('#ff').addEventListener('input', e => {
    if (e.target.classList.contains('i-nama')) {
      const s = S.services.find(x => x.nama.toLowerCase() === e.target.value.trim().toLowerCase());
      if (s) { const r = e.target.closest('.irow'); $('.i-harga', r).value = s.harga; $('.i-modal', r).value = num(s.modal) > 0 ? s.modal : ''; }
    }
    recalc();
  });
  $('#ff').addEventListener('change', recalc);
  $('#add-item').onclick = () => { $('#items').insertAdjacentHTML('beforeend', itemRow()); };
  $('#items').onclick = e => { if (e.target.classList.contains('i-del')) { if ($$('#items .irow').length > 1) e.target.closest('.irow').remove(); recalc(); } };
  $('#ff-cancel').onclick = closeModal;
  $('#ff-save').onclick = run(() => saveFinish(o, false));
  $('#ff-wa').onclick = run(() => saveFinish(o, true));
  recalc();
}
function readFinish() {
  const f = $('#ff').elements;
  const items = $$('#items .irow').map(r => ({ nama: $('.i-nama', r).value.trim(), qty: num($('.i-qty', r).value) || 1, harga: num($('.i-harga', r).value), modal: num($('.i-modal', r).value) })).filter(i => i.nama || i.harga);
  const w = S.workers.find(x => x.id === f.worker_id.value);
  const role = w ? w.role : 'teknisi';
  const korlap_id = role === 'korlap' ? null : (f.korlap_id.value || null);
  const c = hitung(items, num(f.diskon.value), num(f.tip.value), role, !!korlap_id, num(f.pajak.value));
  return { f, items, w, role, korlap_id, c };
}
async function saveFinish(o, thenReceipt) {
  const r = readFinish(), f = r.f, c = r.c;
  if (!r.w) throw new Error('Pilih teknisi/korlap yang mengerjakan');
  if (!r.items.length) throw new Error('Isi minimal satu jasa');
  if (r.items.some(i => !i.nama)) throw new Error('Nama jasa belum diisi');
  if (isSettled(o) && !confirm('Orderan ini sudah termasuk setoran yang dibayar. Mengubahnya akan mengubah saldo. Tetap ubah?')) return;
  const lunas = f.lunas.value === '1';
  const row = {
    status: 'selesai', tgl_selesai: f.tgl_selesai.value, worker_id: r.w.id, korlap_id: r.korlap_id, items: r.items,
    diskon: num(f.diskon.value), tip: c.tip, pajak: c.pajak, penyesuaian: 0, penyesuaian_ket: null,
    diterima_oleh: f.diterima_oleh.value, cust_lunas: lunas, cust_tgl_lunas: lunas ? (o.cust_tgl_lunas || f.tgl_selesai.value) : null,
    omset_standar: c.std, total: c.total, modal_total: c.mod,
    bagian_pelaksana: c.bagian, komisi_korlap: c.komisi, bagian_owner: c.owner
  };
  const { data, error } = await sb.from('orders').update(row).eq('id', o.id).select().single();
  if (error) throw error;
  if (lunas) {   // THR dihitung hanya dari orderan yang sudah lunas
    const t = await sb.from('thr_days').upsert({ worker_id: r.w.id, tanggal: row.tgl_selesai }, { onConflict: 'worker_id,tanggal', ignoreDuplicates: true });
    if (t.error) throw t.error;
  }
  if (o.status === 'selesai' && o.worker_id && (o.worker_id !== row.worker_id || o.tgl_selesai !== row.tgl_selesai)) await cleanThrDay(o.worker_id, o.tgl_selesai, o.id);
  if (!lunas) await cleanThrDay(r.w.id, row.tgl_selesai, o.id);   // belum lunas: tanggal ini tidak dihitung THR (kecuali ada orderan lunas lain)
  if (lunas) await syncCustomer(data, c.total - num(c.tip));
  else if (data.counted_value != null) { await uncountCustomer(data); const u = await sb.from('orders').update({ counted_value: null }).eq('id', data.id); if (u.error) throw u.error; }
  closeModal(); await reloadOrders(); toast(lunas ? 'Tersimpan' : 'Tersimpan — belum lunas, belum masuk customer & rekap');
  if (thenReceipt) showReceipt(data.id);
}
async function syncCustomer(o, total) {
  const od = o.tgl_order; const c = S.customers.find(x => x.wa === o.wa);
  const info = { nama: o.nama, alamat: o.alamat, kecamatan: o.kecamatan, kota: o.kota, provinsi: o.provinsi, note: o.note };
  let row, prev = null;
  if (c && o.counted_value == null) prev = { nama: c.nama, alamat: c.alamat, kecamatan: c.kecamatan, kota: c.kota, provinsi: c.provinsi, note: c.note, last_value: c.last_value, last_order_date: c.last_order_date, first_order_date: c.first_order_date };
  if (!c) {
    row = { wa: o.wa, ...info, jumlah_order: 1, total_value: total, last_value: total, first_order_date: od, last_order_date: od };
  } else {
    row = { ...c };
    const newer = !c.last_order_date || od >= c.last_order_date;
    if (newer) Object.assign(row, info);   // nama, alamat, wilayah, note = data order terbaru
    if (o.counted_value == null) {
      row.jumlah_order = num(c.jumlah_order) + 1; row.total_value = num(c.total_value) + total;
      if (!c.first_order_date || od < c.first_order_date) row.first_order_date = od;
    } else {
      row.total_value = num(c.total_value) - num(o.counted_value) + total;
    }
    if (newer) { row.last_value = total; row.last_order_date = od; }
  }
  row.updated_at = new Date().toISOString();
  let r = await sb.from('customers').upsert(row, { onConflict: 'wa' }); if (r.error) throw r.error;
  const upd = { counted_value: total }; if (o.counted_value == null) upd.cust_prev = prev;
  r = await sb.from('orders').update(upd).eq('id', o.id);
  if (r.error && 'cust_prev' in upd) { delete upd.cust_prev; r = await sb.from('orders').update(upd).eq('id', o.id); }   // kolom cust_prev belum ada (SQL v12 belum dijalankan)
  if (r.error) throw r.error;
  if (c) Object.assign(c, row); else S.customers.push(row);
}

/* -- Kwitansi (format struk) -- */
const invNo = o => 'INV-' + String(o.no_urut || 0).padStart(5, '0');
const shortKota = k => String(k || '').replace(/^Kabupaten\s+/i, 'Kab ').replace(/^Kota Administrasi\s+/i, 'Kota ');
const wilayahLine = o => [o.kecamatan, shortKota(o.kota)].filter(Boolean).join(' - ');
const isLunas = o => o.cust_lunas !== false;
const payLabel = o => (!isLunas(o) ? '' : o.diterima_oleh === 'owner' ? 'TRANSFER' : 'CASH');
const catatanKw = o => [wname(o.worker_id), payLabel(o)].filter(Boolean).join(' - ').toUpperCase();
const totalQty = o => (o.items || []).reduce((s, i) => s + num(i.qty), 0);
const kwName = o => `kwitansi-${invNo(o)}-${String(o.nama || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
async function receiptCanvas() {
  if (typeof html2canvas === 'undefined') throw new Error('Library gambar belum termuat, cek koneksi internet lalu muat ulang halaman');
  /* gambar/PDF dibuat dari salinan berlebar tetap, jadi hasilnya sama di HP maupun laptop */
  const el = $('#receipt'), W = rcWidth(el);
  const wrap = document.createElement('div'); wrap.style.cssText = `position:fixed;left:-10000px;top:0;width:${W}px;background:#fff`;
  const c = el.cloneNode(true); c.style.cssText = `width:${W}px;max-width:none;margin:0;zoom:1;border:0;border-radius:0`;
  wrap.appendChild(c); document.body.appendChild(wrap);
  try { return await html2canvas(c, { backgroundColor: '#ffffff', scale: 2, useCORS: true, width: W, windowWidth: W + 40 }); }
  finally { wrap.remove(); }
}
/* Android: langsung buka WhatsApp Business ke chat customer. HP/komputer lain: wa.me (mengikuti WhatsApp terpasang) */
/* Android: paksa ke aplikasi tertentu lewat package (WA biasa = com.whatsapp, WA Business = com.whatsapp.w4b); lainnya: wa.me */
function waLink(n, biz) {
  if (/android/i.test(navigator.userAgent)) return `intent://send?phone=${n}#Intent;scheme=whatsapp;${biz === undefined ? '' : `package=${biz ? 'com.whatsapp.w4b' : 'com.whatsapp'};`}S.browser_fallback_url=${encodeURIComponent('https://wa.me/' + n)};end`;
  return `https://wa.me/${n}`;
}
/* biz tidak diisi = Android menampilkan pilihan "Buka dengan" (WhatsApp / WhatsApp Business) */
function openWa(n, biz) { const l = waLink(n, biz); if (l.startsWith('intent:')) location.href = l; else window.open(l, '_blank', 'noopener'); }
/* tanda kwitansi sudah/belum dikirim ke customer */
async function setKwSent(o, sent) {
  const val = sent ? new Date().toISOString() : null;
  const { error } = await sb.from('orders').update({ kw_sent_at: val }).eq('id', o.id);
  if (error) throw new Error(/kw_sent_at/.test(error.message || '') ? 'Kolom belum ada: jalankan SQL "Tambahan v15" di Supabase dulu' : error.message);
  o.kw_sent_at = val;
  if (TAB === 'orders') renderOrderList();
  toast(sent ? '📨 Kwitansi ditandai terkirim' : 'Kwitansi ditandai belum dikirim');
}
function showReceipt(id) {
  const o = S.orders.find(x => x.id === id); if (!o) return;
  return showInvoice(id, isLunas(o) && (!num(o.dp) || o.dp_paid_at) ? 'bk' : 'pl');   // semua kwitansi memakai format invoice: Invoice Pelunasan, atau Bukti Pelunasan jika sudah lunas   // order ber-DP memakai invoice pelunasan formal
  const s = S.settings, lunas = isLunas(o), dpv = o.dp_paid_at ? num(o.dp) : 0;
  const items = (o.items || []).map(i => `<div class="st-item"><b>${esc(i.nama)}</b><div class="st-r"><span>${i.qty} Unit &nbsp;&nbsp; @ ${rp(i.harga)}</span><span>${rp(i.harga * i.qty)}</span></div></div>`).join('');
  const adj = (num(o.diskon) > 0 ? `<div class="st-r"><span>Diskon</span><span>-${rp(o.diskon)}</span></div>` : '') +
    (num(o.tip) > 0 ? `<div class="st-r"><span>Tip</span><span>+${rp(o.tip)}</span></div>` : '') +
    (num(o.pajak) > 0 ? `<div class="st-r"><span>Pajak</span><span>-${rp(o.pajak)}</span></div>` : '') +
    (num(o.penyesuaian) ? `<div class="st-r"><span>${esc(o.penyesuaian_ket || 'Penyesuaian')}</span><span>${o.penyesuaian > 0 ? '+' : '-'}${rp(Math.abs(o.penyesuaian))}</span></div>` : '');
  openModal(`<div id="receipt" class="struk">
    <div class="st-head">${s.logo_url ? `<img src="${esc(s.logo_url)}" alt="">` : ''}<div><div class="st-name">${esc(s.nama_usaha)}</div><div>${esc(s.alamat_usaha || '')}</div><div>${esc(s.no_wa_usaha || '')}</div></div></div>
    <div class="st-r st-line"><span><small>TANGGAL</small> ${fmtD(o.tgl_selesai || o.tgl_order)}</span><span>${invNo(o)}</span></div>
    <div class="st-line"><div>${esc(o.nama)}</div><div>${esc(wilayahLine(o))}</div></div>
    <div class="st-line">${items}</div>
    <div class="st-line">${adj}
      <div class="st-r"><span>Total Qty: ${totalQty(o)}</span><span></span></div>
      <div class="st-r st-big"><span>TOTAL</span><span>${rp(o.total)}</span></div>
      ${dpv > 0 ? `<div class="st-r"><span>DP (sudah dibayar)</span><span>${rp(dpv)}</span></div><div class="st-r"><span>${lunas ? 'PELUNASAN' : 'SISA PELUNASAN'}</span><span>${rp(num(o.total) - dpv)}</span></div>` : ''}
      ${dpv > 0 ? '' : lunas ? `<div class="st-r"><span>BAYAR</span><span>${rp(o.total)}</span></div><div class="st-r"><span>KEMBALI</span><span>Rp0</span></div>`
        : `<div class="st-r"><span>BAYAR</span><span>Rp0</span></div><div class="st-r"><span>KURANG</span><span>${rp(o.total)}</span></div>`}</div>
    ${catatanKw(o) ? `<div class="st-note"><small>CATATAN</small> ${esc(catatanKw(o))}</div>` : ''}
    <div class="st-foot">${esc(s.footer_text || 'Terima kasih sudah order').replace(/\n/g, '<br>')}</div>
    ${lunas ? '<div class="st-stamp">LUNAS</div>' : ''}</div>
    <div class="acts noprint"><button class="pri" id="kw-img">🖼 Simpan Gambar</button><button id="kw-pdf">📄 Simpan PDF</button><button id="kw-wa">💬 WA</button><button id="kw-sent"></button><button id="kw-close">Tutup</button></div>
    <div class="muted noprint" style="margin-top:8px">Langkah: simpan gambar → buka WA customer → lampirkan gambar → kirim. Tombol WA membuka chat ke customer (di Android muncul pilihan WhatsApp atau WhatsApp Business). Setelah kwitansi terkirim, klik “Tandai sudah dikirim”.</div>`);
  $('#kw-img').onclick = run(async () => {
    const cv = await receiptCanvas();
    cv.toBlob(bl => { const a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = kwName(o) + '.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
    toast('Gambar kwitansi disimpan');
  });
  $('#kw-pdf').onclick = run(async () => {
    const cv = await receiptCanvas();
    if (!window.jspdf) throw new Error('Library PDF belum termuat, cek koneksi internet lalu muat ulang halaman');
    const wmm = 80, hmm = wmm * cv.height / cv.width;
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: [wmm, hmm] });
    pdf.addImage(cv.toDataURL('image/png'), 'PNG', 0, 0, wmm, hmm);
    pdf.save(kwName(o) + '.pdf');
    toast('PDF kwitansi disimpan');
  });
  /* tombol WA hanya membuka chat; penanda terkirim diatur manual lewat tombol di bawah */
  $('#kw-wa').onclick = () => openWa(o.wa);
  const paintSent = () => { const b = $('#kw-sent'); b.textContent = o.kw_sent_at ? '✅ Sudah dikirim (klik untuk batalkan)' : '📨 Tandai sudah dikirim'; b.className = o.kw_sent_at ? 'green' : 'amber'; };
  paintSent();
  $('#kw-sent').onclick = run(async () => { await setKwSent(o, !o.kw_sent_at); paintSent(); });
  $('#kw-close').onclick = closeModal;
}

/* -- Invoice DP (sebelum pekerjaan) -- */
function dpForm(o) {
  openModal(`<h3 style="margin-top:0">Invoice DP — ${esc(o.nama)}</h3>
  <form id="dpf" class="form">
    <label>Nama pekerjaan<input name="ket" required value="${esc(o.dp_ket || '')}" placeholder="mis. Ganti Media Filter"></label>
    <label>Nilai pekerjaan (Rp)<input type="number" name="nilai" min="0" required value="${num(o.dp_nilai) || ''}"></label>
    <label>Pajak (Rp) — dipotong dari tagihan, ditanggung Kurasin<input type="number" name="pajak" min="0" value="${num(o.pajak) || ''}"></label>
    <div class="two"><label>DP (Rp)<input type="number" name="dp" min="0" required value="${num(o.dp) || ''}"></label>
    <label>Pembayaran DP<select name="dpm"><option value="transfer"${o.dp_metode === 'cash' ? '' : ' selected'}>Transfer</option><option value="cash"${o.dp_metode === 'cash' ? ' selected' : ''}>Cash</option></select></label></div>
    <div class="acts" style="margin-top:0"><button type="button" id="dpf-50">DP 50% dari tagihan</button></div>
    <div class="calc" id="dpf-calc"></div>
    <div class="acts"><button type="button" class="pri" id="dpf-ok">Simpan & buka invoice DP</button><button type="button" id="dpf-no">Batal</button></div>
  </form>`);
  const f = $('#dpf').elements;
  const tagih = () => Math.max(0, num(f.nilai.value) - num(f.pajak.value));
  const calc = () => { $('#dpf-calc').innerHTML = `<div><span>Tagihan setelah pajak</span><b>${rp(tagih())}</b></div><div><span>DP</span><b>${rp(num(f.dp.value))}</b></div><div><span>Sisa pelunasan</span><b>${rp(tagih() - num(f.dp.value))}</b></div>`; };
  ['nilai', 'pajak', 'dp'].forEach(k => f[k].addEventListener('input', calc)); calc();
  $('#dpf-50').onclick = () => { f.dp.value = Math.round(tagih() / 2); calc(); };
  $('#dpf-no').onclick = closeModal;
  $('#dpf-ok').onclick = run(async () => {
    if (!$('#dpf').reportValidity()) return;
    const dp = num(f.dp.value);
    if (dp <= 0) throw new Error('Isi nominal DP');
    if (dp > tagih()) throw new Error('DP tidak boleh melebihi tagihan');
    const row = { dp_ket: f.ket.value.trim(), dp_nilai: num(f.nilai.value), pajak: num(f.pajak.value), dp, dp_metode: f.dpm.value };
    const { error } = await sb.from('orders').update(row).eq('id', o.id);
    if (error) throw new Error(/dp_|dp\b/.test(error.message || '')  ? 'Kolom DP belum ada: jalankan SQL "Tambahan v17" di Supabase dulu' : error.message);
    Object.assign(o, row); await reloadOrders(); dpInvoice(o.id);
  });
}
/* -- Invoice formal: DP dan Pelunasan (dipisah). Kalau sudah dibayar: stempel LUNAS = bukti untuk dikirim -- */
const TTD_OWNER = 'data:image/png;base64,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';
let TTD_ON = false;   // tanda tangan Owner di Bukti Pelunasan: opsional, dipilih per dokumen
const dpInvoice = id => showInvoice(id, 'dp');
const BLN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const fmtLong = d => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${+m[3]} ${BLN_PANJANG[+m[2] - 1]} ${m[1]}` : ''; };
function invoiceHTML(o, kind) {
  const s = S.settings, dp = kind === 'dp', bk = kind === 'bk';
  const tglBayar = dp ? (o.dp_paid_at ? String(o.dp_paid_at).slice(0, 10) : '') : (isLunas(o) ? (o.cust_tgl_lunas || o.tgl_selesai || '') : '');
  const paid = !!tglBayar;
  const dpPaid = o.dp_paid_at ? num(o.dp) : 0;
  const mDp = o.dp_metode === 'cash' ? 'Cash' : 'Transfer', mPl = o.diterima_oleh === 'owner' ? 'Transfer' : 'Cash';
  let rows, tot, grand, qty;
  if (bk) {
    const sub = (o.items || []).reduce((a, i) => a + num(i.harga) * num(i.qty), 0), sisaBayar = num(o.total) - dpPaid;
    rows = (o.items || []).map(i => `<tr><td>${esc(i.nama)}</td><td class="c">${num(i.qty)} Unit</td><td class="r">${rp(i.harga)}</td><td class="r">${rp(num(i.harga) * num(i.qty))}</td></tr>`).join('');
    tot = [['s', `Subtotal (Total Qty: ${totalQty(o)})`, rp(sub)], num(o.diskon) > 0 ? ['s', 'Diskon', '-' + rp(o.diskon)] : null, num(o.pajak) > 0 ? ['s', 'Pajak', '-' + rp(o.pajak)] : null, num(o.tip) > 0 ? ['s', 'Tip', '+' + rp(o.tip)] : null,
      num(o.penyesuaian) ? ['s', o.penyesuaian_ket || 'Penyesuaian', (o.penyesuaian > 0 ? '+' : '-') + rp(Math.abs(o.penyesuaian))] : null, ['t', 'TOTAL TAGIHAN', rp(o.total)],
      dpPaid > 0 ? ['s', `DP (${fmtD(String(o.dp_paid_at).slice(0, 10))}) - ${mDp}`, rp(dpPaid)] : null, ['s', `Pelunasan (${fmtD(tglBayar)}) - ${mPl}`, rp(sisaBayar)]].filter(Boolean);
    grand = ['Total Dibayar', rp(o.total)];
  } else if (dp) {
    const tagih = num(o.dp_nilai) - num(o.pajak); qty = 1;
    rows = `<tr><td>${esc(o.dp_ket || 'Pekerjaan')}</td><td class="c">1 Unit</td><td class="r">${rp(o.dp_nilai)}</td><td class="r">${rp(o.dp_nilai)}</td></tr>`;
    tot = [['s', `Subtotal (Total Qty: 1)`, rp(o.dp_nilai)], num(o.pajak) > 0 ? ['s', 'Pajak', '-' + rp(o.pajak)] : null, ['t', 'TOTAL', rp(tagih)], ['s', 'Sisa Pelunasan', rp(tagih - num(o.dp))]].filter(Boolean);
    grand = ['Total Tagihan DP', rp(o.dp)];
  } else {
    const sub = (o.items || []).reduce((a, i) => a + num(i.harga) * num(i.qty), 0);
    rows = (o.items || []).map(i => `<tr><td>${esc(i.nama)}</td><td class="c">${num(i.qty)} Unit</td><td class="r">${rp(i.harga)}</td><td class="r">${rp(num(i.harga) * num(i.qty))}</td></tr>`).join('');
    tot = [['s', `Subtotal (Total Qty: ${totalQty(o)})`, rp(sub)], num(o.diskon) > 0 ? ['s', 'Diskon', '-' + rp(o.diskon)] : null, num(o.pajak) > 0 ? ['s', 'Pajak', '-' + rp(o.pajak)] : null, num(o.tip) > 0 ? ['s', 'Tip', '+' + rp(o.tip)] : null,
      num(o.penyesuaian) ? ['s', o.penyesuaian_ket || 'Penyesuaian', (o.penyesuaian > 0 ? '+' : '-') + rp(Math.abs(o.penyesuaian))] : null, ['t', 'TOTAL', rp(o.total)], dpPaid > 0 ? ['s', `DP yang sudah dibayar (${mDp})`, '-' + rp(dpPaid)] : null].filter(Boolean);
    grand = ['Total Tagihan Pelunasan', rp(num(o.total) - dpPaid)];
  }
  const alamatTxt = /^https?:\/\//i.test(String(o.alamat || '').trim()) ? '' : String(o.alamat || '').trim();   // link maps tidak ditampilkan
  const bank = String(s.info_bank || '').split('\n').map(x => x.trim()).filter(Boolean);
  const kontak = [s.no_wa_usaha ? `Telp/WA: ${esc(s.no_wa_usaha)}` : ''].filter(Boolean).join(' | ');
  return `<div id="receipt" class="inv">
    <h2>${dp ? 'INVOICE DOWN PAYMENT' : bk ? 'BUKTI PELUNASAN' : 'INVOICE PELUNASAN'}</h2>
    <div class="iv-c iv-head">${s.logo_url ? `<img src="${esc(s.logo_url)}" alt="" style="height:44px;display:block;margin:0 auto 4px">` : ''}<div class="iv-name">${esc(s.nama_usaha)}</div><div>${esc(s.alamat_usaha || '')}</div>${kontak ? `<div>${kontak}</div>` : ''}</div>
    <div class="iv-c iv-meta"><span class="iv-no">Invoice No: ${invNo(o)}</span><div>Tanggal ${bk ? 'Pelunasan' : 'Invoice'}: ${fmtLong(bk ? tglBayar : dp ? o.tgl_order : (o.tgl_selesai || o.tgl_order))}</div>${paid && !bk ? `<div>Tanggal Pembayaran: ${fmtLong(tglBayar)}</div>` : ''}${bk && !dpPaid ? `<div>Metode Pembayaran: ${mPl}</div>` : ''}${dp ? `<div>Metode Pembayaran DP: ${mDp}</div>` : ''}</div>
    <div class="iv-to"><b>Ditagihkan kepada:</b><br>${esc(o.nama)}${alamatTxt ? `<br>${esc(alamatTxt)}` : ''}<br>${esc(wilayahLine(o))}</div>
    <div class="iv-sec"><b>Rincian Pekerjaan</b></div>
    <table><thead><tr><th class="l">Deskripsi Pekerjaan</th><th>Qty</th><th class="rr">Harga Satuan</th><th class="rr">Total</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="iv-tot">${tot.map(([k, a, b]) => `<div class="r2 ${k === 't' ? 'tt' : ''}"><span>${esc(a)}</span><span>${b}</span></div>`).join('')}<div class="r2 big"><span>${grand[0]}</span><span>${grand[1]}</span></div>${bk ? '<div class="r2 tt"><span>Sisa Tagihan</span><span>Rp0</span></div>' : ''}</div>
    ${bk ? '<div class="iv-lunas">STATUS: LUNAS — seluruh tagihan sudah dibayar</div>' : ''}
    ${bk && TTD_ON ? `<div class="iv-ttd"><div>Hormat kami,</div><img src="${TTD_OWNER}" alt=""><div><b>Eri Hendrawan</b><br>(Owner)</div></div>` : ''}
    ${bank.length && !bk ? `<div class="iv-pay">Pembayaran dapat dilakukan ke:<br><b>${esc(bank[0])}</b>${bank.slice(1).map(x => `<br>${esc(x)}`).join('')}</div>` : ''}
    </div>`;
}
function showInvoice(id, kind) {
  const o = S.orders.find(x => x.id === id); if (!o) return;
  const dp = kind === 'dp', bk = kind === 'bk';
  const full = isLunas(o) && (!num(o.dp) || !!o.dp_paid_at);
  const sw = [['dp', '🧾 Invoice DP'], ['pl', '🧾 Invoice Pelunasan'], ['bk', '✅ Bukti Pelunasan']].filter(([k]) => k !== kind && o.status === 'selesai' && (k !== 'dp' || num(o.dp) > 0) && (k !== 'bk' || full));
  openModal(`${invoiceHTML(o, kind)}
    <div class="acts noprint"><button class="pri" id="iv-img">🖼 Simpan Gambar</button><button id="iv-pdf">📄 Simpan PDF</button><button id="iv-wa">💬 WA</button><button id="iv-st"></button>${dp ? '<button id="iv-edit">✎ Ubah</button>' : ''}${sw.map(([k, l]) => `<button data-sw="${k}">${l}</button>`).join('')}<button id="iv-close">Tutup</button></div>
    ${bk ? `<label class="chk noprint" style="margin-top:10px"><input type="checkbox" id="iv-ttd" ${TTD_ON ? 'checked' : ''}> Tambahkan tanda tangan Eri Hendrawan (Owner)</label>` : ''}
    <div class="muted noprint" style="margin-top:8px">${dp ? 'Alur: kirim invoice DP → customer transfer → klik “DP sudah dibayar” → kerjakan → Done → kirim invoice pelunasan → setelah lunas, kirim Bukti Pelunasan.' : bk ? 'Bukti pelunasan: simpan gambar/PDF lalu kirim ke customer. Klik “Tandai sudah dikirim” setelah terkirim.' : 'Kirim invoice ini ke customer. Setelah lunas (dan DP dibayar, jika ada), tombol “Bukti Pelunasan” muncul.'}</div>`);
  const nm = (dp ? 'invoice-dp-' : bk ? 'bukti-pelunasan-' : 'invoice-pelunasan-') + invNo(o) + '-' + String(o.nama || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  $('#iv-img').onclick = run(async () => {
    const cv = await receiptCanvas();
    cv.toBlob(bl => { const a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = nm + '.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
    toast('Gambar invoice disimpan');
  });
  $('#iv-pdf').onclick = run(async () => {
    const cv = await receiptCanvas();
    if (!window.jspdf) throw new Error('Library PDF belum termuat, cek koneksi internet lalu muat ulang halaman');
    const wmm = 190, hmm = wmm * cv.height / cv.width;
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: [210, Math.max(297, hmm + 20)] });
    pdf.addImage(cv.toDataURL('image/png'), 'PNG', 10, 10, wmm, hmm);
    pdf.save(nm + '.pdf'); toast('PDF invoice disimpan');
  });
  $('#iv-wa').onclick = () => openWa(o.wa);
  const b = $('#iv-st');
  if (dp) {
    const paid = !!o.dp_paid_at;
    b.textContent = paid ? '✅ DP sudah dibayar (klik untuk batalkan)' : '💰 DP sudah dibayar'; b.className = paid ? 'green' : 'amber';
    b.onclick = run(async () => {
      const val = paid ? null : new Date().toISOString();
      const { error } = await sb.from('orders').update({ dp_paid_at: val }).eq('id', o.id);
      if (error) throw new Error(/dp_paid_at/.test(error.message || '') ? 'Kolom DP belum ada: jalankan SQL "Tambahan v17" di Supabase dulu' : error.message);
      o.dp_paid_at = val; await reloadOrders(); showInvoice(o.id, 'dp'); toast(val ? 'DP ditandai sudah dibayar' : 'Penanda DP dibatalkan');
    });
    $('#iv-edit').onclick = () => dpForm(o);
  } else {
    const paint = () => { b.textContent = o.kw_sent_at ? '✅ Sudah dikirim (klik untuk batalkan)' : '📨 Tandai sudah dikirim'; b.className = o.kw_sent_at ? 'green' : 'amber'; };
    paint(); b.onclick = run(async () => { await setKwSent(o, !o.kw_sent_at); paint(); });
  }
  $$('[data-sw]').forEach(x => (x.onclick = () => showInvoice(o.id, x.dataset.sw)));
  if (bk) $('#iv-ttd').onchange = e => { TTD_ON = e.target.checked; showInvoice(o.id, 'bk'); };
  $('#iv-close').onclick = closeModal;
}

/* ===== CUSTOMER ===== */
async function viewCustomers() {
  const f = F.cust; f.open = true; syncPreset(f);
  $('#view').innerHTML = `
  <div class="pagehead"><div class="pbtn"><button class="pri" id="c-up">⬆ Upload data</button><button id="c-exp">⬇ Unduh CSV</button></div></div>
  <div class="panel"><div class="fgrid">
    <div class="fld grow"><span>Cari</span><input type="search" id="c-q" placeholder="Nama / WA / kecamatan" value="${esc(f.q)}"></div>
    ${periodBar(f, 'c')}
  </div><div class="muted" style="margin-top:8px">Periode mengikuti tanggal order terakhir customer.</div></div>
  <div class="listbar">
    <button id="c-copy">📋 Salin untuk spreadsheet</button>
    <label class="chk"><input type="checkbox" id="c-hdr" checked> dengan header</label>
    <span id="c-info" class="muted"></span>
  </div>
  <div class="tw"><table><thead><tr><th>Nama</th><th>WA</th><th>Alamat</th><th>Kecamatan / Kota</th><th class="r">Order</th><th class="r">Repeat</th><th class="r">Total value</th><th class="r">Value terakhir</th><th>Order terakhir</th><th>Note</th></tr></thead><tbody id="c-body"></tbody></table></div>`;
  $('#c-q').oninput = e => { f.q = e.target.value; renderCust(); };
  bindPeriod(f, 'c', renderCust);
  $('#c-up').onclick = uploadCust;
  $('#c-copy').onclick = run(async () => {
    const l = filteredCust(); if (!l.length) throw new Error('Tidak ada customer untuk disalin');
    const cl = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
    const rows = l.map(c => [c.nama, c.wa, c.alamat, c.kecamatan, c.kota, c.provinsi, c.note, num(c.jumlah_order), Math.max(0, num(c.jumlah_order) - 1), num(c.total_value), num(c.last_value), fmtD(c.last_order_date)].map(cl).join('\t'));
    if ($('#c-hdr').checked) rows.unshift(['Nama', 'No WA', 'Alamat', 'Kecamatan', 'Kab/Kota', 'Provinsi', 'Note', 'Order', 'Repeat', 'Total Value', 'Value Terakhir', 'Order Terakhir'].join('\t'));
    await copyText(rows.join('\n'));
    toast(`${l.length} customer disalin — tinggal paste di spreadsheet`);
  });
  $('#c-exp').onclick = () => {
    const h = ['wa', 'nama', 'alamat', 'kecamatan', 'kota', 'provinsi', 'note', 'jumlah_order', 'total_value', 'last_value', 'last_order_date'];
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [h.join(','), ...filteredCust().map(c => h.map(k => q(c[k])).join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = 'customer.csv'; a.click();
  };
  renderCust();
}
function filteredCust() {
  const f = F.cust, q = f.q.toLowerCase();
  return S.customers.filter(c => (!q || [c.nama, c.wa, dispWA(c.wa), c.kecamatan, c.kota].join(' ').toLowerCase().includes(q)) &&
    (!f.from || (c.last_order_date && c.last_order_date >= f.from)) && (!f.to || (c.last_order_date && c.last_order_date <= f.to)))
    .sort((a, b) => String(b.last_order_date || '').localeCompare(String(a.last_order_date || '')));
}
function renderCust() {
  const l = filteredCust();
  $('#c-info').textContent = `${l.length} customer · total value ${rp(l.reduce((s, c) => s + num(c.total_value), 0))}`;
  $('#c-body').innerHTML = l.slice(0, 500).map(c => {
    const addr = /^https?:\/\//i.test((c.alamat || '').trim()) ? `<a href="${esc(c.alamat.trim())}" target="_blank" rel="noopener">📍 Maps</a>` : esc(c.alamat);
    return `<tr><td><b>${esc(c.nama)}</b></td><td>${esc(dispWA(c.wa))}</td><td class="oaddr">${addr}</td><td>${esc(c.kecamatan)}${c.kota ? '<br><span class="muted">' + esc(c.kota) + '</span>' : ''}</td><td class="r">${num(c.jumlah_order)}</td><td class="r">${Math.max(0, num(c.jumlah_order) - 1)}</td><td class="r">${rp(c.total_value)}</td><td class="r">${rp(c.last_value)}</td><td class="nw">${fmtD(c.last_order_date)}</td><td class="muted">${esc(c.note)}</td></tr>`;
  }).join('') || '<tr><td colspan="10" class="muted">Belum ada data customer</td></tr>';
}
const COLS = {
  wa: ['wa', 'nowa', 'nohp', 'hp', 'whatsapp', 'telepon', 'phone'], nama: ['nama', 'name', 'customer'], alamat: ['alamat', 'address'],
  kecamatan: ['kecamatan'], note: ['note', 'catatan', 'keterangan'], kota: ['kota', 'kabkota', 'kabupaten', 'kotakabupaten', 'kabupatenkota'], provinsi: ['provinsi', 'province'],
  jumlah_order: ['jumlahorder', 'order', 'totalorder', 'jumlah'], total_value: ['totalvalue', 'total', 'value', 'omset', 'totalomset'],
  last_value: ['lastvalue', 'valueterakhir', 'terakhir', 'nilaiterakhir'], last_order_date: ['lastorderdate', 'tanggalterakhir', 'tglterakhir', 'orderterakhir', 'terakhirorder']
};
function pDate(v) {
  if (v === '' || v == null) return null;
  if (v instanceof Date) return isoLocal(v);
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  const s = String(v).trim(); let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (m) { let y = m[3]; if (y.length === 2) y = '20' + y; return `${y}-${pad(m[2])}-${pad(m[1])}`; }
  return null;
}
function uploadCust() {
  openModal(`<h3 style="margin-top:0">Upload data customer</h3>
  <p class="muted">File CSV atau Excel (.xlsx). Kolom yang dikenali: <b>wa, nama, alamat, kecamatan, kota, provinsi, note, jumlah_order, total_value, last_value, last_order_date</b>. Baris dengan WA yang sama dengan data yang sudah ada akan <b>menimpa</b> data lama.</p>
  <div class="bar"><button id="u-tpl">Unduh template CSV</button></div>
  <input type="file" id="u-file" accept=".csv,.xlsx,.xls"><div id="u-info" class="hint" style="margin:10px 0"></div>
  <div class="acts"><button class="pri" id="u-go" disabled>Import</button><button id="u-cancel">Tutup</button></div>`);
  let rows = [];
  $('#u-cancel').onclick = closeModal;
  $('#u-tpl').onclick = () => {
    const csv = 'wa,nama,alamat,kecamatan,kota,provinsi,note,jumlah_order,total_value,last_value,last_order_date\n081234567890,Budi,Jl. Contoh No 1,Bojongsari,Kota Depok,Jawa Barat,Toren di atap,3,750000,250000,2026-11-20\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'template-customer.csv'; a.click();
  };
  $('#u-file').onchange = run(async e => {
    const file = e.target.files[0]; if (!file) return;
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const data = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
    const map = {};
    if (data.length) for (const h of Object.keys(data[0])) { const k = h.toLowerCase().replace(/[^a-z0-9]/g, ''); for (const f in COLS) if (COLS[f].includes(k) && !(f in map)) map[f] = h; }
    if (!map.wa) throw new Error('Kolom WA tidak ditemukan di baris header');
    const byWa = new Map(); let skip = 0;
    for (const r of data) {
      const wa = normWA(r[map.wa]); if (wa.length < 9) { skip++; continue; }
      const g = k => (map[k] ? r[map[k]] : '');
      const total = toNum(g('total_value')); let jml = toNum(g('jumlah_order')); if (!jml && total) jml = 1;
      byWa.set(wa, {
        wa, nama: String(g('nama')).trim(), alamat: String(g('alamat')).trim(), kecamatan: String(g('kecamatan')).trim(), kota: String(g('kota')).trim(), provinsi: String(g('provinsi')).trim(), note: String(g('note')).trim(),
        jumlah_order: jml, total_value: total, last_value: toNum(g('last_value')), last_order_date: pDate(g('last_order_date')), updated_at: new Date().toISOString()
      });
    }
    rows = [...byWa.values()];
    $('#u-info').textContent = `${rows.length} customer siap diimport${skip ? `, ${skip} baris dilewati (WA kosong/tidak valid)` : ''}.`;
    $('#u-go').disabled = !rows.length;
  });
  $('#u-go').onclick = run(async () => {
    $('#u-go').disabled = true;
    for (let i = 0; i < rows.length; i += 500) { const { error } = await sb.from('customers').upsert(rows.slice(i, i + 500), { onConflict: 'wa' }); if (error) throw error; }
    S.customers = await fetchAll(() => sb.from('customers').select('*').order('wa'));
    closeModal(); renderCust(); toast(`${rows.length} customer diimport`);
  });
}

/* ===== REKAP SETORAN (kartu per korlap / teknisi) =====
   Saldo > 0 : pekerja harus setor ke owner (piutang owner)   Saldo < 0 : owner harus bayar ke pekerja (hutang owner)
   Klik "Simpan" pada kartu = pembayaran + menutup semua orderan yang belum disetor (sampai tanggal "Sampai").
   Orderan yang ditutup hilang dari omset kartu; sisa hutang/piutang pindah ke "Setoran Sebelumnya".
   "Batal pembayaran terakhir" menghapus pembayaran itu sehingga orderannya muncul kembali. */
/* Uang yang dipegang pelaksana (cash): DP bila dibayar cash + pelunasan bila cash. Sisanya transfer (diterima Kurasin). */
const cashHeld = o => {
  const dpPaid = o.dp_paid_at ? Math.min(num(o.dp), num(o.total)) : 0;
  return (o.dp_metode === 'cash' ? dpPaid : 0) + (o.diterima_oleh === 'owner' ? 0 : num(o.total) - dpPaid);
};
const setorOwner = o => (cashHeld(o) > 0 ? cashHeld(o) - num(o.bagian_pelaksana) : 0);
const ownerBayar = o => (cashHeld(o) > 0 ? 0 : num(o.bagian_pelaksana));
const orderNet = (o, id) => (o.worker_id === id ? setorOwner(o) - ownerBayar(o) : 0) - (o.korlap_id === id ? num(o.komisi_korlap) : 0);
const effP = p => (p.arah === 'setor' ? -num(p.jumlah) : num(p.jumlah));
const sumBy = (a, fn) => a.reduce((t, x) => t + fn(x), 0);
async function loadPayments() { S.payments = await fetchAll(() => sb.from('setoran_payments').select('*').order('created_at').order('id')); }
const isSettled = o => S.payments.some(p => (p.order_ids || []).includes(o.id));

let SETTLED = null, SETTLED_SRC = null;
function settledOf(id) {
  if (SETTLED_SRC !== S.payments) {
    SETTLED = {};
    S.payments.forEach(p => { const st = SETTLED[p.worker_id] || (SETTLED[p.worker_id] = new Set()); (p.order_ids || []).forEach(x => st.add(x)); });
    SETTLED_SRC = S.payments;
  }
  return SETTLED[id] || new Set();
}
function personStats(w) {
  const f = F.rekap, id = w.id;
  const pays = S.payments.filter(p => p.worker_id === id);
  const mineSet = settledOf(id);
  /* hanya orderan yang sudah lunas dibayar customer yang masuk setoran */
  const mine = S.orders.filter(o => o.status === 'selesai' && o.cust_lunas !== false && o.tgl_selesai && (o.worker_id === id || o.korlap_id === id));
  /* tertutup = sudah disetor oleh dirinya; atau (sebagai korlap) sudah disetor oleh teknisinya -> komisi pindah ke Setoran Sebelumnya */
  const closed = o => mineSet.has(o.id) || (o.korlap_id === id && o.worker_id !== id && settledOf(o.worker_id).has(o.id));
  const open = mine.filter(o => !closed(o) && o.tgl_selesai <= f.to);
  const per = open.filter(o => o.tgl_selesai >= f.from);
  const old = open.filter(o => o.tgl_selesai < f.from);
  const sebelum = num(w.saldo_awal) + sumBy(pays, effP) + sumBy(mine.filter(closed), o => orderNet(o, id)) + sumBy(old, o => orderNet(o, id));
  const periode = sumBy(per, o => orderNet(o, id));
  const own = per.filter(o => o.worker_id === id);
  return {
    w, per, own, open, pays, last: pays[pays.length - 1], sebelum, periode, akhir: sebelum + periode,
    omset: sumBy(own, o => num(o.total) - num(o.tip)), tip: sumBy(own, o => num(o.tip)), bagian: sumBy(own, o => num(o.bagian_pelaksana) - num(o.tip)),
    diskon: sumBy(own, o => num(o.diskon)), owner: sumBy(own, o => num(o.bagian_owner)),
    cash: sumBy(own, cashHeld), pajak: sumBy(own, o => num(o.pajak)), transfer: sumBy(own, o => num(o.total) - cashHeld(o)),
    komisi: sumBy(per.filter(o => o.korlap_id === id), o => num(o.komisi_korlap))
  };
}
function rekapCard(st, idx, len) {
  const w = st.w, s = S.settings, pct = w.role === 'korlap' ? num(s.pct_korlap) : num(s.pct_teknisi);
  const cls = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const lbl = st.akhir > 0 ? 'harus disetor ke Kurasin' : st.akhir < 0 ? 'Kurasin harus bayar ke ' + w.nama : 'lunas';
  const detail = st.per.map(o => {
    const peran = o.worker_id === w.id ? 'Pelaksana' : 'Korlap (komisi)';
    return `<tr><td>${fmtD(o.tgl_selesai)}</td><td>${esc(o.nama)}</td><td>${peran}</td><td class="r">${rp(o.total)}</td><td class="r">${rp(orderNet(o, w.id))}</td></tr>`;
  }).join('') || '<tr><td colspan="5" class="muted">Tidak ada orderan di periode ini</td></tr>';
  return `<div class="pcard" data-id="${w.id}">
    <div class="pc-head"><div><div class="pc-name">${esc(w.nama)}</div><div class="muted">${w.role === 'korlap' ? 'Korlap' : 'Teknisi'}</div></div>
      <div class="mv noimg"><button data-act="up" title="Geser ke depan" ${idx > 0 ? '' : 'disabled'}>↑</button><button data-act="down" title="Geser ke belakang" ${idx < len - 1 ? '' : 'disabled'}>↓</button></div></div>
    <div class="pc-row"><span>Omset dikerjakan (${st.own.length} order)</span><b>${rp(st.omset)}</b></div>
    <div class="pc-row"><span>Bagian ${w.role === 'korlap' ? 'korlap' : 'teknisi'} (${pct}%)</span><b>${rp(st.bagian)}</b></div>
    <div class="pc-row"><span>Cash</span><b>${rp(st.cash)}</b></div>
    <div class="pc-row"><span>Transfer</span><b style="color:var(--pri)">${rp(st.transfer)}</b></div>
    <div class="pc-row"><span>Diskon</span><b style="color:#c77700">${rp(st.diskon)}</b></div>
    ${st.pajak > 0 ? `<div class="pc-row"><span>Pajak (ditanggung Kurasin)</span><b style="color:#c77700">${rp(st.pajak)}</b></div>` : ''}
    <div class="pc-row"><span>Tip</span><b>${rp(st.tip)}</b></div>
    ${w.role === 'korlap' || st.komisi ? `<div class="pc-kom pc-row"><span>Komisi Korlap (${num(s.komisi_korlap)}% omset teknisi):</span><b>${rp(st.komisi)}</b></div>` : ''}
    <div class="pc-row" style="border-top:1px solid var(--line);margin-top:6px"><span>Setoran Periode Ini</span><b class="${cls(st.periode)}">${rp(st.periode)}</b></div>
    <div class="pc-row"><span class="muted">Setoran Sebelumnya</span><span class="${cls(st.sebelum)}">${rp(st.sebelum)}</span></div>
    <div class="pc-row pc-tot"><span style="white-space:nowrap">Total Setoran Akhir<br><small class="muted" style="background:none;padding:0">${lbl}</small></span><span><b class="${cls(st.akhir)}">${rp(st.akhir)}</b> <button class="noimg" data-act="edit" title="Atur saldo awal" style="padding:2px 8px;font-size:12px;background:#fff6d6">✏ Edit</button></span></div>
    <div class="noimg"><div class="muted" style="margin:10px 0 4px">Setoran sudah dibayar (${st.akhir >= 0 ? 'pekerja → Kurasin' : 'Kurasin → pekerja'}):</div>
    <div class="pc-pay"><input type="number" min="0" placeholder="0" data-k="amt"><button class="pri" data-act="pay">Simpan</button></div>
    <div class="muted" style="margin-top:4px">Simpan = omset${w.role === 'korlap' ? ' dan komisi 5%' : ''} periode ini di-reset, sisa hutang/piutang pindah ke "Setoran Sebelumnya".</div>
    <button class="x" data-act="undo" style="width:100%;margin-top:8px" ${st.last ? '' : 'disabled'}>↩ Batal pembayaran terakhir</button>
    </div>
    ${s.info_bank ? `<div class="muted" style="text-align:center;margin:10px 0 0;border-top:1px solid var(--line);padding-top:8px">${esc(s.info_bank)}</div>` : ''}
    <button class="noimg" data-act="img" style="width:100%;margin-top:10px">🖼 Print / Export Gambar</button>
    <details class="noimg" style="margin-top:8px"><summary class="muted" style="cursor:pointer">Rincian orderan (${st.per.length})</summary><div class="tw" style="margin-top:6px"><table><thead><tr><th>Tgl</th><th>Customer</th><th>Peran</th><th class="r">Total</th><th class="r">Setoran</th></tr></thead><tbody>${detail}</tbody></table></div></details>
  </div>`;
}
async function moveWorker(id, dir) {
  const me = S.workers.find(x => x.id === id); if (!me) return;
  const list = S.workers.filter(x => x.role === me.role);
  const i = list.findIndex(x => x.id === id), j = i + dir; if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  const rs = await Promise.all(list.map((x, k) => (num(x.urutan) === k ? null : sb.from('workers').update({ urutan: k }).eq('id', x.id))).filter(Boolean));
  const bad = rs.find(r => r.error); if (bad) throw bad.error;
  await loadMaster(); renderRekap();
}
async function viewRekap() {
  const f = F.rekap; syncPreset(f);
  $('#view').innerHTML = '<p class="muted">Memuat…</p>';
  await loadPayments();
  $('#view').innerHTML = `
    <div class="panel"><div class="fgrid">
    ${periodBar(f, 'r')}
    <div class="fld"><span>Teknisi / korlap</span><select id="r-w"><option value="">Semua</option>${S.workers.map(w => `<option value="${w.id}">${esc(w.nama)}</option>`).join('')}</select></div>
  </div></div>
  <details class="info"><summary>ℹ Cara kerja rekap setoran</summary><p>Kartu hanya menampilkan orderan yang sudah lunas dan belum disetor. Setelah klik Simpan di kartu teknisi, omset kartu itu kembali 0 dan komisi 5% di kartu korlap dari orderan tersebut juga di-reset (nilainya pindah ke "Setoran Sebelumnya" korlap sampai dibayar). Positif = pekerja harus setor ke Kurasin, negatif = Kurasin harus bayar. Urutan kartu bisa digeser dengan tombol ↑ ↓.</p></details>
  <div class="cards c3" id="r-cards"></div><div id="r-people"></div>`;
  $('#r-w').value = f.worker;
  bindPeriod(f, 'r', renderRekap);
  $('#r-w').onchange = e => { f.worker = e.target.value; renderRekap(); };
  $('#r-people').onclick = run(async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const card = b.closest('.pcard'), w = S.workers.find(x => x.id === card.dataset.id); if (!w) return;
    const act = b.dataset.act;
    if (act === 'up' || act === 'down') await moveWorker(w.id, act === 'up' ? -1 : 1);
    else if (act === 'pay') {
      const st = personStats(w), amt = num($('[data-k=amt]', card).value);
      if (!st.open.length && amt <= 0) throw new Error('Tidak ada data untuk disimpan');
      if (amt <= 0 && st.akhir !== 0) throw new Error('Isi nominal pembayaran');
      if (amt > Math.abs(st.akhir) && !confirm(`Nominal ${rp(amt)} lebih besar dari total setoran ${rp(Math.abs(st.akhir))}. Tetap lanjut?`)) return;
      const sisa = st.akhir >= 0 ? st.akhir - amt : st.akhir + amt;
      if (!confirm(`Simpan pembayaran ${rp(amt)} untuk ${w.nama}?\nOmset periode ini (${st.open.length} orderan) di-reset.\nSisa yang terbawa ke Setoran Sebelumnya: ${rp(sisa)}`)) return;
      const { error } = await sb.from('setoran_payments').insert({ worker_id: w.id, tanggal: today(), jumlah: amt, arah: st.akhir >= 0 ? 'setor' : 'bayar', order_ids: st.open.map(o => o.id) });
      if (error) throw error;
      await loadPayments(); renderRekap(); toast('Tersimpan — omset kartu di-reset');
    } else if (act === 'undo') {
      const last = S.payments.filter(p => p.worker_id === w.id).pop(); if (!last) return;
      const n = (last.order_ids || []).length;
      if (!confirm(`Batalkan pembayaran terakhir ${rp(last.jumlah)} (${fmtD(last.tanggal)})?\n${n} orderan akan muncul kembali di kartu dan saldo kembali seperti sebelum pembayaran itu.`)) return;
      const { error } = await sb.from('setoran_payments').delete().eq('id', last.id); if (error) throw error;
      await loadPayments(); renderRekap(); toast('Pembayaran dibatalkan — data omset dikembalikan');
    } else if (act === 'edit') {
      const v = prompt(`Saldo awal ${w.nama} sebelum pakai aplikasi.\nPositif = harus setor ke Kurasin, negatif = Kurasin harus bayar.`, num(w.saldo_awal));
      if (v === null) return;
      const { error } = await sb.from('workers').update({ saldo_awal: toNum(v) }).eq('id', w.id); if (error) throw error;
      await loadMaster(); renderRekap(); toast('Saldo awal tersimpan');
    } else if (act === 'img') {
      if (typeof html2canvas === 'undefined') throw new Error('Library gambar belum termuat, cek koneksi internet');
      const cv = await html2canvas(card, { backgroundColor: '#ffffff', scale: 2, onclone: d => d.querySelectorAll('.noimg').forEach(x => x.remove()) });
      const a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = `setoran-${w.nama}-${F.rekap.from}_${F.rekap.to}.png`; a.click();
    }
  });
  renderRekap();
}
function renderRekap() {
  const f = F.rekap;
  const stats = S.workers.filter(w => !f.worker || w.id === f.worker).map(personStats)
    .filter(st => st.w.aktif || st.open.length || st.sebelum || st.akhir || st.pays.length);
  const piutang = sumBy(stats.filter(x => x.akhir > 0), x => x.akhir), hutang = -sumBy(stats.filter(x => x.akhir < 0), x => x.akhir);
  const sel = piutang - hutang;
  $('#r-cards').innerHTML = [
    ['📦 Orderan belum disetor', sumBy(stats, x => x.own.length), ''], ['💵 Omset', rp(sumBy(stats, x => x.omset)), ''], ['💳 Total transfer', rp(sumBy(stats, x => x.transfer)), ''], ['🏢 Bagian Kurasin', rp(sumBy(stats, x => x.owner)), ''],
    ['⬇️ Piutang', rp(piutang), ''], ['⬆️ Hutang', rp(hutang), ''], ['⚖️ Selisih', rp(sel), sel < 0 ? 'neg' : sel > 0 ? 'pos' : '']
  ].map(([a, b, c]) => `<div class="card"><small>${a}</small><b class="${c}">${b}</b></div>`).join('');
  const sec = (title, role) => { const l = stats.filter(x => x.w.role === role); return l.length ? `<h3>${title}</h3><div class="pgrid">${l.map((x, i) => rekapCard(x, f.worker ? 0 : i, f.worker ? 1 : l.length)).join('')}</div>` : ''; };
  $('#r-people').innerHTML = (sec('Rekap Korlap', 'korlap') + sec('Rekap Teknisi', 'teknisi')) || '<p class="muted">Belum ada teknisi/korlap. Tambahkan di menu Master & Pengaturan.</p>';
}

/* ===== FILTER PERIODE & PERBANDINGAN (dipakai Laporan & Pemasaran) ===== */
const PRESETS = [['max', 'Maksimal'], ['today', 'Hari ini'], ['yesterday', 'Kemarin'], ['7d', '7 Hari Terakhir'], ['30d', '30 Hari Terakhir'], ['month', 'Bulan Ini'], ['date', 'Tanggal Tertentu'], ['range', 'Rentang Tanggal']];
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return isoLocal(d); };
const isoYMD = (y, m, d) => isoLocal(new Date(y, m, d));
/* Maksimal = dari tanggal data paling awal sampai hari ini */
function earliestDate() {
  let m = '';
  S.orders.forEach(o => { for (const d of [o.tgl_order, o.tgl_selesai]) if (d && (!m || d < m)) m = d; });
  return m || monthStart();
}
function presetRange(p) {
  const t = today(), d = new Date(t + 'T00:00:00'), y = d.getFullYear(), m = d.getMonth();
  switch (p) {
    case 'max': return [earliestDate(), t];
    case 'today': return [t, t];
    case 'yesterday': { const k = addDays(t, -1); return [k, k]; }
    case '7d': return [addDays(t, -6), t];
    case '30d': return [addDays(t, -29), t];
    case 'month': return [isoYMD(y, m, 1), t];
  }
}
/* periode pembanding: hari vs hari, 7 hari vs 7 hari, bulan vs bulan (tanggal yang sama) */
function prevRange(p, from, to) {
  const t = today(), d = new Date(t + 'T00:00:00'), y = d.getFullYear(), m = d.getMonth(), dd = d.getDate();
  if (p === 'max') return { from: '1900-01-01', to: '1900-01-01', label: '', none: true };
  if (p === 'today') { const k = addDays(t, -1); return { from: k, to: k, label: 'kemarin' }; }
  if (p === 'date') { const k = addDays(from, -1); return { from: k, to: k, label: 'hari sebelumnya' }; }
  if (p === 'yesterday') { const k = addDays(from, -1); return { from: k, to: k, label: 'hari sebelumnya' }; }
  if (p === 'month') { const e = Math.min(dd, new Date(y, m, 0).getDate()); return { from: isoYMD(y, m - 1, 1), to: isoYMD(y, m - 1, e), label: `bulan lalu, tanggal 1–${e}` }; }
  const len = Math.round((new Date(to + 'T00:00:00') - new Date(from + 'T00:00:00')) / 864e5) + 1, e = addDays(from, -1);
  return { from: addDays(e, -(len - 1)), to: e, label: p === '7d' ? '7 hari sebelumnya' : p === '30d' ? '30 hari sebelumnya' : `periode sebelumnya (${len} hari)` };
}
/* open=true: "Maksimal" berarti tanpa batas tanggal (orderan & customer, termasuk jadwal ke depan) */
const rangeOf = (f, p) => (f.open && p === 'max' ? ['', ''] : presetRange(p));
const periodBar = (f, id) => `<div class="fld"><span>Periode</span><select id="${id}-p">${PRESETS.map(([k, l]) => `<option value="${k}"${f.preset === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
  <div class="fld" id="${id}-d"${f.preset === 'date' ? '' : ' hidden'}><span>Tanggal</span><input type="date" id="${id}-one" value="${f.from}"></div>
  <span class="rng" id="${id}-r"${f.preset === 'range' ? '' : ' hidden'}><div class="fld"><span>Dari</span><input type="date" id="${id}-from" value="${f.from}"></div><div class="fld"><span>Sampai</span><input type="date" id="${id}-to" value="${f.to}"></div></span>`;
function bindPeriod(f, id, reload) {
  $(`#${id}-p`).onchange = e => {
    f.preset = e.target.value;
    if (f.preset === 'date') { f.from = f.to = (f.to && f.to === f.from ? f.from : today()); }
    else if (f.preset !== 'range') [f.from, f.to] = rangeOf(f, f.preset);
    if (f.preset === 'range' && !f.from) { f.from = monthStart(); f.to = today(); }
    $(`#${id}-from`).value = f.from; $(`#${id}-to`).value = f.to; $(`#${id}-one`).value = f.from;
    $(`#${id}-r`).hidden = f.preset !== 'range'; $(`#${id}-d`).hidden = f.preset !== 'date';
    reload();
  };
  $(`#${id}-one`).onchange = e => { f.from = f.to = e.target.value; reload(); };
  $(`#${id}-from`).onchange = e => { f.from = e.target.value; reload(); };
  $(`#${id}-to`).onchange = e => { f.to = e.target.value; reload(); };
}
/* sinkronkan rentang dengan preset saat tab dibuka (hari ini bisa sudah berganti) */
function syncPreset(f) { if (f.preset === 'date') { if (!f.from) f.from = f.to = today(); } else if (f.preset !== 'range') [f.from, f.to] = rangeOf(f, f.preset); }
let CMP_ON = true;
function dlPct(cur, prev) {
  if (cur == null || prev == null) return '<span class="dl">–</span>';
  if (cur === prev) return '<span class="dl">0%</span>';
  if (!prev) return `<span class="dl ${cur > 0 ? 'up' : 'dn'}">${cur > 0 ? '▲' : '▼'} baru</span>`;
  const pc = Math.abs((cur - prev) / Math.abs(prev) * 100);
  return `<span class="dl ${cur > prev ? 'up' : 'dn'}">${cur > prev ? '▲' : '▼'} ${pc >= 100 ? Math.round(pc) : pc.toFixed(1).replace('.0', '')}%</span>`;
}
const cmpCard = (label, valHtml, cur, prev, fmt) => `<div class="card"><small>${label}</small><b>${valHtml}</b>${CMP_ON ? `<div class="dlrow">${dlPct(cur, prev)}<span class="dlv">vs ${prev == null ? '–' : fmt(prev)}</span></div>` : ''}</div>`;
const cmpNote = pv => pv.none ? '<div class="muted cmpnote">Periode Maksimal: semua data, tanpa perbandingan.</div>' : `<div class="muted cmpnote">Perbandingan (▲ hijau naik, ▼ merah turun) dengan <b>${pv.label}</b>: ${fmtD(pv.from)}${pv.from !== pv.to ? ' – ' + fmtD(pv.to) : ''}</div>`;

/* ===== PEMASARAN (Meta Ads) ===== */
async function loadAds() {
  const f = F.mkt, pv = prevRange(f.preset, f.from, f.to); f.prev = pv;
  const q = (a, b) => fetchAll(() => sb.from('ad_daily').select('*').gte('tanggal', a).lte('tanggal', b).order('tanggal', { ascending: false }).order('id'));
  [S.ads, S.adsPrev] = await Promise.all([q(f.preset === 'max' ? '1970-01-01' : f.from, f.to), pv.none ? [] : q(pv.from, pv.to)]);
  if (f.preset === 'max' && S.ads.length) f.from = S.ads.reduce((m, a) => (a.tanggal < m ? a.tanggal : m), f.from);
}
function adForm(x) {
  openModal(`<h3>${x ? 'Edit' : 'Catat'} Iklan Harian — Meta Ads</h3><div class="form">
    <label>Tanggal<input type="date" id="ad-d" value="${x ? x.tanggal : today()}"></label>
    <div class="two"><label>Biaya iklan (Rp)<input type="number" min="0" id="ad-b" value="${x ? num(x.biaya) : ''}" inputmode="numeric"></label>
    <label>Kontak masuk (chat WA)<input type="number" min="0" id="ad-k" value="${x ? num(x.kontak) : ''}" inputmode="numeric"></label></div>
    <label>Catatan (opsional)<input id="ad-n" value="${esc(x && x.note)}" placeholder="mis. ganti materi iklan, naik budget"></label>
    <div id="ad-st" class="muted"></div>
    <div class="acts"><button class="pri" id="ad-ok">Simpan</button><button id="ad-no">Batal</button></div></div>`);
  /* kalau tanggal sudah pernah dicatat: tampilkan datanya, simpan = perbarui (tidak dobel) */
  const fill = () => {
    const d = $('#ad-d').value, ex = (S.ads.find(y => y.tanggal === d) || null);
    $('#ad-st').textContent = ex && (!x || ex.id !== x.id) ? 'Tanggal ini sudah dicatat — data dimuat, simpan akan memperbarui.' : '';
    if (ex && (!x || ex.id !== x.id)) { $('#ad-b').value = num(ex.biaya); $('#ad-k').value = num(ex.kontak); $('#ad-n').value = ex.note || ''; }
  };
  if (!x) $('#ad-d').onchange = fill; else $('#ad-d').onchange = fill;
  $('#ad-no').onclick = closeModal;
  $('#ad-ok').onclick = run(async () => {
    const row = { tanggal: $('#ad-d').value, platform: 'meta', biaya: num($('#ad-b').value), kontak: Math.round(num($('#ad-k').value)), note: $('#ad-n').value.trim() };
    if (!row.tanggal) throw new Error('Isi tanggal');
    if (row.biaya <= 0 && row.kontak <= 0) throw new Error('Isi biaya iklan atau jumlah kontak');
    if (x && x.tanggal !== row.tanggal) { const d = await sb.from('ad_daily').delete().eq('id', x.id); if (d.error) throw d.error; }
    const { error } = await sb.from('ad_daily').upsert(row, { onConflict: 'tanggal,platform' }); if (error) throw error;
    closeModal(); await loadAds(); renderPemasaran(); toast('Tersimpan');
  });
}
async function viewPemasaran() {
  const f = F.mkt;
  syncPreset(f);
  $('#view').innerHTML = `<div class="pagehead"><div class="pbtn"><button class="pri" id="m-add">＋ Catat iklan</button></div></div><div class="panel"><div class="fgrid">${periodBar(f, 'm')}</div></div><div id="m-body"><p class="muted">Memuat…</p></div>`;
  const reload = run(async () => { if (!f.from || !f.to || f.from > f.to) throw new Error('Rentang tanggal tidak valid'); await loadAds(); renderPemasaran(); });
  bindPeriod(f, 'm', reload);
  $('#m-add').onclick = () => adForm();
  $('#m-body').onclick = run(async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const x = S.ads.find(y => y.id === b.closest('tr').dataset.id); if (!x) return;
    if (b.dataset.act === 'edit') adForm(x);
    else if (b.dataset.act === 'del') {
      if (!confirm(`Hapus catatan iklan ${fmtD(x.tanggal)}?`)) return;
      const { error } = await sb.from('ad_daily').delete().eq('id', x.id); if (error) throw error;
      await loadAds(); renderPemasaran(); toast('Dihapus');
    }
  });
  await loadAds(); renderPemasaran();
}
const dvz = (a, b) => (b > 0 ? a / b : null);
function mktCalc(from, to, ads) {
  const biaya = sumBy(ads, a => num(a.biaya)), kontak = sumBy(ads, a => num(a.kontak));
  const oms = S.orders.filter(o => o.status === 'selesai' && o.cust_lunas !== false && o.sumber === 'meta' && o.tgl_selesai >= from && o.tgl_selesai <= to);
  const om = oms;   // order Meta dihitung hanya yang sudah selesai & lunas
  const omset = sumBy(oms, o => num(o.total) - num(o.tip)), laba = sumBy(oms, o => num(o.bagian_owner));
  return { biaya, kontak, n: om.length, omset, labaIklan: laba - biaya, cpl: dvz(biaya, kontak), cac: dvz(biaya, om.length), conv: dvz(om.length, kontak), roas: dvz(laba - biaya, biaya) };
}
function renderPemasaran() {
  const f = F.mkt, ads = S.ads, pv = f.prev;
  CMP_ON = !pv.none;
  const c = mktCalc(f.from, f.to, ads), p = mktCalc(pv.from, pv.to, S.adsPrev || []);
  const R = v => (v == null ? '–' : rp(Math.round(v))), P = v => (v == null ? '–' : (v * 100).toFixed(1).replace('.0', '') + '%'), X = v => (v == null ? '–' : v.toFixed(1).replace('.0', '') + '×'), N = v => Number(v).toLocaleString('id-ID');
  const bk = buckets(f.from, f.to), vb = {}, vk = {}; bk.keys.forEach(k => { vb[k] = 0; vk[k] = 0; });
  const kf = d => (bk.monthly ? d.slice(0, 7) : d);
  ads.forEach(a => { const k = kf(a.tanggal); if (k in vb) { vb[k] += num(a.biaya); vk[k] += num(a.kontak); } });
  const ser = o => bk.keys.map(k => ({ label: bk.label(k), v: Math.round(o[k]) }));
  $('#m-body').innerHTML = `
  ${cmpNote(pv)}
  <div class="cards c3">
    ${cmpCard('💸 Biaya iklan', rp(c.biaya), c.biaya, p.biaya, rp)}
    ${cmpCard('💬 Kontak masuk', N(c.kontak), c.kontak, p.kontak, N)}
    ${cmpCard('🎯 Biaya per kontak', R(c.cpl), c.cpl, p.cpl, R)}
    ${cmpCard('🛒 Order dari Meta (lunas)', N(c.n), c.n, p.n, N)}
    ${cmpCard('🔄 Kontak → order', P(c.conv), c.conv, p.conv, P)}
    ${cmpCard('🧮 Biaya per order', R(c.cac), c.cac, p.cac, R)}
    ${cmpCard('💵 Omset dari Meta (selesai &amp; lunas)', rp(c.omset), c.omset, p.omset, rp)}
    ${cmpCard('🚀 ROAS ((Bagian Kurasin − biaya iklan) ÷ biaya iklan)', X(c.roas), c.roas, p.roas, X)}
    ${cmpCard('📈 Bagian Kurasin − biaya iklan', `<span class="${c.labaIklan < 0 ? 'neg' : 'pos'}">${rp(c.labaIklan)}</span>`, c.labaIklan, p.labaIklan, rp)}
  </div>
  <div class="cols2">
    <div><h3>Biaya iklan <span class="muted" style="font-weight:400">per ${bk.monthly ? 'bulan' : 'hari'}</span></h3><div class="card">${netChart(ser(vb))}</div></div>
    <div><h3>Kontak masuk <span class="muted" style="font-weight:400">per ${bk.monthly ? 'bulan' : 'hari'}</span></h3><div class="card">${netChart(ser(vk))}</div></div>
  </div>
  <div class="muted" style="margin:6px 0 14px">Pilih <b>Sumber order = Meta Ads</b> di form order agar order, omset, dan ROAS dari iklan terhitung. Biaya iklan otomatis masuk ke <b>Laporan</b> sebagai biaya (Iklan Meta Ads).</div>
  <h3>Catatan harian</h3>
  <div class="tw"><table><thead><tr><th>Tanggal</th><th class="r">Biaya iklan</th><th class="r">Kontak</th><th class="r">Biaya / kontak</th><th>Catatan</th><th></th></tr></thead><tbody>
  ${ads.map(a => `<tr data-id="${a.id}"><td class="nw">${fmtD(a.tanggal)}</td><td class="r nw">${rp(a.biaya)}</td><td class="r">${num(a.kontak)}</td><td class="r nw">${R(dvz(num(a.biaya), num(a.kontak)))}</td><td class="muted">${esc(a.note)}</td><td class="nw"><button data-act="edit">✎ Edit</button> <button class="x" data-act="del">🗑 Hapus</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:22px">Belum ada catatan iklan di periode ini. Klik “Catat iklan hari ini”.</td></tr>'}
  </tbody></table></div>`;
}

/* ===== LAPORAN ===== */
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const shortRp = v => { const a = Math.abs(v), g = v < 0 ? '-' : ''; if (a >= 1e6) return g + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.0', '') + 'jt'; if (a >= 1e3) return g + Math.round(a / 1e3) + 'rb'; return g + Math.round(a); };
async function loadExpenses() {
  const f = F.lap, pv = prevRange(f.preset, f.from, f.to); f.prev = pv;
  const ex = (a, b) => fetchAll(() => sb.from('expenses').select('*').gte('tanggal', a).lte('tanggal', b).order('tanggal').order('created_at'));
  const ad = (a, b) => fetchAll(() => sb.from('ad_daily').select('*').gte('tanggal', a).lte('tanggal', b).order('tanggal').order('id'));
  const lo = f.preset === 'max' ? '1970-01-01' : f.from, none = pv.none;
  [S.expenses, S.adsLap, S.expensesPrev, S.adsLapPrev] = await Promise.all([ex(lo, f.to), ad(lo, f.to), none ? [] : ex(pv.from, pv.to), none ? [] : ad(pv.from, pv.to)]);
  if (f.preset === 'max') f.from = [...S.expenses.map(e => e.tanggal), ...S.adsLap.map(a => a.tanggal), f.from].reduce((m, d) => (d < m ? d : m));
}
function buckets(from, to) {
  const days = Math.round((new Date(to + 'T00:00:00') - new Date(from + 'T00:00:00')) / 864e5) + 1;
  const keys = [], monthly = days > 45;
  if (!monthly) { for (let i = 0; i < days; i++) { const d = new Date(from + 'T00:00:00'); d.setDate(d.getDate() + i); keys.push(isoLocal(d)); } }
  else {
    const end = to.slice(0, 7); let d = new Date(from.slice(0, 7) + '-01T00:00:00');
    for (let guard = 0; guard < 240; guard++) { const k = isoLocal(d).slice(0, 7); keys.push(k); if (k >= end) break; d.setMonth(d.getMonth() + 1); }
  }
  return { monthly, keys, label: k => (monthly ? `${BLN[+k.slice(5, 7) - 1]} ${k.slice(2, 4)}` : `${k.slice(8)}/${k.slice(5, 7)}`) };
}
function netChart(b) {
  const W = 760, H = 260, L = 10, R = 10, T = 26, B = 40, n = b.length;
  const vals = b.map(x => x.v), mx = Math.max(0, ...vals), mn = Math.min(0, ...vals), span = (mx - mn) || 1;
  const y = v => T + (mx - v) / span * (H - T - B), bw = (W - L - R) / n, w = Math.max(2, Math.min(36, bw * 0.7)), every = Math.ceil(n / 14);
  let g = `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#98a2b3"/>`;
  b.forEach((x, i) => {
    const cx = L + bw * (i + 0.5), y0 = y(0), y1 = y(x.v), top = Math.min(y0, y1), h = Math.max(x.v ? 2 : 0, Math.abs(y1 - y0));
    g += `<rect x="${cx - w / 2}" y="${top}" width="${w}" height="${h}" rx="3" fill="${x.v >= 0 ? '#2563eb' : '#c62828'}"><title>${x.label}: ${rp(x.v)}</title></rect>`;
    if (n <= 16 && x.v) g += `<text x="${cx}" y="${x.v >= 0 ? top - 5 : top + h + 12}" text-anchor="middle" font-size="11" fill="#344054">${shortRp(x.v)}</text>`;
    if (i % every === 0) g += `<text x="${cx}" y="${H - 14}" text-anchor="middle" font-size="11" fill="#667085">${x.label}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Grafik laba bersih">${g}</svg>`;
}
function expenseForm(x) {
  openModal(`<h3>${x ? 'Edit' : 'Tambah'} Biaya / Pembelian</h3><div class="form">
    <div class="two"><label>Tanggal<input type="date" id="ex-d" value="${x ? x.tanggal : today()}"></label>
    <label>Jenis<select id="ex-k"><option value="biaya">Biaya (operasional)</option><option value="pembelian">Pembelian (bahan / alat)</option></select></label></div>
    <label>Keterangan<input id="ex-t" value="${esc(x && x.keterangan)}" placeholder="mis. bensin, iklan, beli pompa"></label>
    <label>Nominal (Rp)<input type="number" min="0" id="ex-n" value="${x ? num(x.nominal) : ''}"></label>
    <div class="acts"><button class="pri" id="ex-ok">Simpan</button><button id="ex-no">Batal</button></div></div>`);
  $('#ex-k').value = x ? x.kategori : 'biaya';
  $('#ex-no').onclick = closeModal;
  $('#ex-ok').onclick = run(async () => {
    const row = { tanggal: $('#ex-d').value, kategori: $('#ex-k').value, keterangan: $('#ex-t').value.trim(), nominal: num($('#ex-n').value) };
    if (!row.tanggal) throw new Error('Isi tanggal'); if (!row.keterangan) throw new Error('Isi keterangan'); if (row.nominal <= 0) throw new Error('Isi nominal');
    const { error } = x ? await sb.from('expenses').update(row).eq('id', x.id) : await sb.from('expenses').insert(row);
    if (error) throw error;
    closeModal(); await loadExpenses(); renderLaporan(); toast('Tersimpan');
  });
}
async function viewLaporan() {
  const f = F.lap;
  syncPreset(f);
  $('#view').innerHTML = `<div class="panel"><div class="fgrid">${periodBar(f, 'l')}</div></div><div id="l-body"><p class="muted">Memuat…</p></div>`;
  const reload = run(async () => { if (!f.from || !f.to || f.from > f.to) throw new Error('Rentang tanggal tidak valid'); await loadExpenses(); renderLaporan(); });
  bindPeriod(f, 'l', reload);
  $('#l-body').onclick = run(async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'add') return expenseForm();
    const x = S.expenses.find(y => y.id === b.closest('tr').dataset.id); if (!x) return;
    if (b.dataset.act === 'edit') expenseForm(x);
    else if (b.dataset.act === 'del') {
      if (!confirm(`Hapus "${x.keterangan}" (${rp(x.nominal)})?`)) return;
      const { error } = await sb.from('expenses').delete().eq('id', x.id); if (error) throw error;
      await loadExpenses(); renderLaporan(); toast('Dihapus');
    }
  });
  await loadExpenses(); renderLaporan();
}
function lapCalc(from, to, ex, ads) {
  const os = S.orders.filter(o => o.status === 'selesai' && o.cust_lunas !== false && o.tgl_selesai && o.tgl_selesai >= from && o.tgl_selesai <= to);
  const penjualan = sumBy(os, o => num(o.total) - num(o.tip)), bagian = sumBy(os, o => num(o.bagian_pelaksana) - num(o.tip)), komisi = sumBy(os, o => num(o.komisi_korlap));
  const pembelian = sumBy(ex.filter(e => e.kategori === 'pembelian'), e => num(e.nominal));
  const biayaRows = ex.filter(e => e.kategori === 'biaya'), iklan = sumBy(ads, a => num(a.biaya)), biaya = sumBy(biayaRows, e => num(e.nominal)) + iklan;
  const modal = bagian + komisi, kotor = penjualan - pembelian - modal;
  return { os, n: os.length, penjualan, bagian, komisi, modal, pembelian, iklan, biayaRows, biaya, kotor, bersih: kotor - biaya };
}
function renderLaporan() {
  const f = F.lap, ex = S.expenses, pv = f.prev, adsL = S.adsLap || [];
  CMP_ON = !pv.none;
  const c = lapCalc(f.from, f.to, ex, adsL), p = lapCalc(pv.from, pv.to, S.expensesPrev || [], S.adsLapPrev || []);
  const os = c.os, cls = v => (v < 0 ? 'neg' : 'pos'), N = v => Number(v).toLocaleString('id-ID');
  /* grafik laba bersih: laba order (bagian Kurasin) - pembelian - biaya, per hari / per bulan */
  const bk = buckets(f.from, f.to), val = {}; bk.keys.forEach(k => (val[k] = 0));
  const kf = d => (bk.monthly ? d.slice(0, 7) : d);
  os.forEach(o => { const k = kf(o.tgl_selesai); if (k in val) val[k] += num(o.bagian_owner); });
  ex.forEach(e => { const k = kf(e.tanggal); if (k in val) val[k] -= num(e.nominal); });
  adsL.forEach(a => { const k = kf(a.tanggal); if (k in val) val[k] -= num(a.biaya); });
  const series = bk.keys.map(k => ({ label: bk.label(k), v: Math.round(val[k]) }));
  /* 5 teratas */
  const items = {}, custs = {};
  os.forEach(o => {
    const std = sumBy(o.items || [], i => num(i.harga) * num(i.qty));
    (o.items || []).forEach(i => {
      const it = items[i.nama] || (items[i.nama] = { name: i.nama, qty: 0, omset: 0, laba: 0 }), rev = num(i.harga) * num(i.qty);
      it.qty += num(i.qty); it.omset += rev; if (std > 0) it.laba += num(o.bagian_owner) * rev / std;
    });
    const cu = custs[o.wa] || (custs[o.wa] = { name: o.nama, n: 0, omset: 0, last: '' });
    cu.n++; cu.omset += num(o.total) - num(o.tip); if (o.tgl_selesai >= cu.last) { cu.last = o.tgl_selesai; cu.name = o.nama; }
  });
  const top = (obj, key) => Object.values(obj).sort((a, b) => b[key] - a[key]).slice(0, 5);
  const rank = (title, rows, fmt, sub) => `<div class="card"><h4 style="margin:0 0 10px">${title}</h4>${rows.length ? `<ol class="rank">${rows.map((r, i) => `<li><span class="rk">${i + 1}</span><span class="rn">${esc(r.name)}<small class="muted">${sub(r)}</small></span><b>${fmt(r)}</b></li>`).join('')}</ol>` : '<p class="muted">Belum ada data</p>'}</div>`;
  const grp = {}; c.biayaRows.forEach(e => { const k = e.keterangan || '-'; grp[k] = (grp[k] || 0) + num(e.nominal); });
  if (c.iklan) grp['Iklan Meta Ads (dari tab Pemasaran)'] = c.iklan;
  /* tabel laba rugi dengan kolom pembanding */
  const row = (label, cur, prv, o = {}) => `<tr class="${o.sub ? 'sub' : ''}${o.tot ? ' tot' : ''}"><td>${label}${o.note ? `<div class="muted">${o.note}</div>` : ''}</td><td class="r nw ${o.cls ? cls(cur) : ''}">${rp(o.neg ? -cur : cur)}</td></tr>`;
  $('#l-body').innerHTML = `
  ${cmpNote(pv)}
  <div class="cards cmp">
    ${cmpCard('🧾 Jumlah orderan (selesai)', N(c.n), c.n, p.n, N)}
    ${cmpCard('💵 Penjualan', rp(c.penjualan), c.penjualan, p.penjualan, rp)}
    ${cmpCard('🛠 Modal (teknisi/korlap + komisi)', rp(c.modal), c.modal, p.modal, rp)}
    ${cmpCard('📈 Laba Kotor', `<span class="${cls(c.kotor)}">${rp(c.kotor)}</span>`, c.kotor, p.kotor, rp)}
    ${cmpCard('💸 Pembelian + Biaya', rp(c.pembelian + c.biaya), c.pembelian + c.biaya, p.pembelian + p.biaya, rp)}
    ${cmpCard('🏆 Laba Bersih', `<span class="${cls(c.bersih)}">${rp(c.bersih)}</span>`, c.bersih, p.bersih, rp)}
  </div>
  <h3>Grafik laba bersih <span class="muted" style="font-weight:400">per ${bk.monthly ? 'bulan' : 'hari'}</span></h3>
  <div class="card">${netChart(series)}</div>
  <h3>5 teratas</h3>
  <div class="cols3">
    ${rank('Item paling laku', top(items, 'qty'), r => r.qty + ' unit', r => rp(r.omset))}
    ${rank('Item paling menguntungkan', top(items, 'laba'), r => rp(r.laba), r => r.qty + ' unit')}
    ${rank('Pelanggan terbaik', top(custs, 'omset'), r => rp(r.omset), r => r.n + ' order')}
  </div>
  <div class="muted" style="margin-top:6px">Keuntungan item = bagian Kurasin dari tiap orderan, dibagi ke item sesuai porsi harganya. Pelanggan terbaik diurutkan dari total tagihan (omset).</div>
  <h3>Laporan laba rugi <span class="muted" style="font-weight:400">${fmtD(f.from)} – ${fmtD(f.to)}</span></h3>
  <div class="tw"><table class="pl"><tbody>
    ${row('Penjualan', c.penjualan, p.penjualan, { note: `${c.n} orderan selesai, setelah diskon, tanpa tip` })}
    ${row('Pembelian', c.pembelian, p.pembelian, { neg: 1 })}
    ${row('Modal', c.modal, p.modal, { neg: 1 })}
    ${row('Bagian teknisi &amp; korlap', c.bagian, p.bagian, { neg: 1, sub: 1 })}
    ${row('Komisi korlap', c.komisi, p.komisi, { neg: 1, sub: 1 })}
    ${row('Laba Kotor', c.kotor, p.kotor, { tot: 1, cls: 1 })}
    ${row('Biaya-biaya', c.biaya, p.biaya, { neg: 1 })}
    ${Object.entries(grp).map(([k, v]) => `<tr class="sub"><td>${esc(k)}</td><td class="r nw">${rp(-v)}</td></tr>`).join('')}
    ${row('Laba Bersih', c.bersih, p.bersih, { tot: 1, cls: 1 })}
  </tbody></table></div>
  <div class="bar" style="margin-top:20px"><h3 style="margin:0;flex:1">Input biaya &amp; pembelian</h3><button class="pri" data-act="add">+ Tambah</button></div>
  <div class="tw"><table><thead><tr><th>Tanggal</th><th>Jenis</th><th>Keterangan</th><th class="r">Nominal</th><th></th></tr></thead><tbody>
    ${ex.map(e => `<tr data-id="${e.id}"><td class="nw">${fmtD(e.tanggal)}</td><td>${e.kategori === 'pembelian' ? 'Pembelian' : 'Biaya'}</td><td>${esc(e.keterangan)}</td><td class="r nw">${rp(e.nominal)}</td><td class="nw"><button data-act="edit">✎ Edit</button> <button class="x" data-act="del">🗑 Hapus</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted" style="text-align:center;padding:22px">Belum ada biaya atau pembelian di periode ini</td></tr>'}
  </tbody></table></div>`;
}

/* ===== THR ===== */
async function viewThr() {
  $('#view').innerHTML = '<p class="muted">Memuat…</p>';
  const days = await fetchAll(() => sb.from('thr_days').select('*').order('tanggal').order('worker_id'));
  const { data: pays, error } = await sb.from('thr_payments').select('*').order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  const rate = num(S.settings.thr_per_hari);
  const list = S.workers.filter(w => w.aktif || num(w.thr_awal) > 0 || days.some(d => d.worker_id === w.id)).map(w => { const n = days.filter(d => d.worker_id === w.id).length; return { w, n, tot: num(w.thr_awal) + n * rate }; });
  const sumTot = list.reduce((a, x) => a + x.tot, 0), sumAwal = list.reduce((a, x) => a + num(x.w.thr_awal), 0), sumHari = list.reduce((a, x) => a + x.n, 0);
  $('#view').innerHTML = `<div class="cards cmp"><div class="card"><small>🎁 Total THR</small><b>${rp(sumTot)}</b></div></div>
  <div class="muted" style="margin-bottom:8px">Setiap tanggal kerja (dari orderan yang diselesaikan) dihitung ${rp(rate)} per orang, satu kali per tanggal, siapa pun customernya. Nominal sebelum pakai aplikasi diisi di kolom "Terkumpul awal".</div>
  <div class="tw"><table><thead><tr><th>Nama</th><th>Peran</th><th>Terkumpul awal (sebelum aplikasi)</th><th class="r">Hari kerja</th><th class="r">Dari hari kerja</th><th class="r">Total THR</th><th></th></tr></thead><tbody id="thr-main">
  ${list.map(({ w, n, tot }) => `<tr data-id="${w.id}"><td><b>${esc(w.nama)}</b></td><td>${w.role}</td>
    <td class="nw"><input type="number" min="0" style="width:120px" value="${num(w.thr_awal)}" data-k="awal"> <button data-act="awal">Simpan</button></td>
    <td class="r">${n}</td><td class="r">${rp(n * rate)}</td><td class="r"><b>${rp(tot)}</b></td>
    <td class="nw"><button data-act="days">Tanggal</button> <button class="pri" data-act="pay" ${tot > 0 ? '' : 'disabled'}>Bayar THR</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Belum ada teknisi/korlap — tambah di menu Master</td></tr>'}
  </tbody><tfoot><tr class="tot"><td colspan="3"><b>Total</b></td><td class="r"><b>${sumHari}</b></td><td class="r"><b>${rp(sumHari * rate)}</b></td><td class="r"><b>${rp(sumTot)}</b></td><td></td></tr></tfoot></table></div>
  <h4>Riwayat pembayaran THR</h4><div class="tw"><table><thead><tr><th>Tanggal</th><th>Nama</th><th class="r">Hari kerja</th><th class="r">Jumlah</th><th></th></tr></thead><tbody id="thr-hist">
  ${pays.map(p => `<tr data-pid="${p.id}"><td>${fmtD(p.tgl_bayar)}</td><td>${esc(p.nama)}</td><td class="r">${p.hari}</td><td class="r">${rp(p.jumlah)}</td><td class="nw"><button data-act="pedit">✎ Edit</button> <button class="x" data-act="pdel">🗑 Hapus</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada pembayaran</td></tr>'}</tbody></table></div>`;
  $('#thr-main').onclick = run(async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const tr = b.closest('tr'), id = tr.dataset.id, w = S.workers.find(x => x.id === id);
    if (b.dataset.act === 'awal') {
      const { error } = await sb.from('workers').update({ thr_awal: num($('[data-k=awal]', tr).value) }).eq('id', id); if (error) throw error;
      await loadMaster(); await viewThr(); toast('Tersimpan');
    } else if (b.dataset.act === 'days') await thrDays(id);
    else if (b.dataset.act === 'pay') {
      const it = list.find(x => x.w.id === id);
      if (!confirm(`Bayar THR ${w.nama} sebesar ${rp(it.tot)}?\nNominal awal dan semua hari kerja akan di-reset menjadi 0.`)) return;
      let r = await sb.from('thr_payments').insert({ worker_id: id, nama: w.nama, jumlah: it.tot, hari: it.n, tgl_bayar: today() }); if (r.error) throw r.error;
      r = await sb.from('thr_days').delete().eq('worker_id', id); if (r.error) throw r.error;
      r = await sb.from('workers').update({ thr_awal: 0 }).eq('id', id); if (r.error) throw r.error;
      await loadMaster(); await viewThr(); toast('THR dibayar & di-reset');
    }
  });
  $('#thr-hist').onclick = run(async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const p = pays.find(x => x.id === b.closest('tr').dataset.pid); if (!p) return;
    if (b.dataset.act === 'pedit') thrPayForm(p);
    else if (b.dataset.act === 'pdel') {
      if (!confirm(`Hapus riwayat THR ${p.nama} (${fmtD(p.tgl_bayar)}, ${rp(p.jumlah)})?\nHari kerja dan nominal awal yang sudah di-reset tidak dikembalikan.`)) return;
      const { error } = await sb.from('thr_payments').delete().eq('id', p.id); if (error) throw error;
      await viewThr(); toast('Riwayat dihapus');
    }
  });
}
function thrPayForm(p) {
  openModal(`<h3>Edit riwayat THR — ${esc(p.nama)}</h3><div class="form">
    <div class="two"><label>Tanggal bayar<input type="date" id="tp-d" value="${p.tgl_bayar || today()}"></label><label>Hari kerja<input type="number" id="tp-h" min="0" value="${num(p.hari)}"></label></div>
    <label>Jumlah (Rp)<input type="number" id="tp-j" min="0" value="${num(p.jumlah)}"></label>
    <div class="acts"><button class="pri" id="tp-ok">Simpan</button><button id="tp-no">Batal</button></div></div>`);
  $('#tp-no').onclick = closeModal;
  $('#tp-ok').onclick = run(async () => {
    const { error } = await sb.from('thr_payments').update({ tgl_bayar: $('#tp-d').value, hari: num($('#tp-h').value), jumlah: num($('#tp-j').value) }).eq('id', p.id);
    if (error) throw error;
    closeModal(); await viewThr(); toast('Tersimpan');
  });
}
async function thrDays(id) {
  const w = S.workers.find(x => x.id === id);
  const { data, error } = await sb.from('thr_days').select('tanggal').eq('worker_id', id).order('tanggal', { ascending: false }); if (error) throw error;
  openModal(`<h3 style="margin-top:0">Tanggal kerja — ${esc(w.nama)}</h3>
  <div class="bar"><input type="date" id="td-new" value="${today()}"><button id="td-add">+ Tambah tanggal</button></div>
  <div class="tw"><table><tbody>${data.map(d => `<tr><td>${fmtD(d.tanggal)}</td><td class="r"><button class="x" data-d="${d.tanggal}">Hapus</button></td></tr>`).join('') || '<tr><td class="muted">Belum ada tanggal kerja</td></tr>'}</tbody></table></div>
  <div class="acts"><button id="td-close">Tutup</button></div>`);
  $('#td-close').onclick = async () => { closeModal(); await viewThr(); };
  $('#td-add').onclick = run(async () => { const { error } = await sb.from('thr_days').upsert({ worker_id: id, tanggal: $('#td-new').value }, { onConflict: 'worker_id,tanggal', ignoreDuplicates: true }); if (error) throw error; await thrDays(id); });
  $('#modalBox').querySelector('tbody').onclick = run(async e => { const d = e.target.dataset.d; if (!d) return; const { error } = await sb.from('thr_days').delete().eq('worker_id', id).eq('tanggal', d); if (error) throw error; await thrDays(id); });
}

/* ===== MASTER & PENGATURAN ===== */
function workerForm(w) {
  openModal(`<h3>${w ? 'Edit' : 'Tambah'} Teknisi / Korlap</h3><form id="wf" class="form" onsubmit="return false">
    <label>Nama<input name="nama" required value="${esc(w && w.nama)}"></label>
    <label>Peran<select name="role"><option value="teknisi">Teknisi</option><option value="korlap">Korlap</option></select></label>
    <label class="chk" style="flex-direction:row;align-items:center;color:var(--text)"><input type="checkbox" name="aktif" ${!w || w.aktif ? 'checked' : ''}> Aktif</label>
    <div class="acts"><button type="button" class="pri" id="wf-ok">Simpan</button><button type="button" id="wf-no">Batal</button></div></form>`);
  const el = $('#wf').elements; el.role.value = w ? w.role : 'teknisi';
  $('#wf-no').onclick = closeModal;
  $('#wf-ok').onclick = run(async () => {
    const row = { nama: el.nama.value.trim(), role: el.role.value, aktif: el.aktif.checked };
    if (!row.nama) throw new Error('Nama wajib diisi');
    const { error } = w ? await sb.from('workers').update(row).eq('id', w.id) : await sb.from('workers').insert(row);
    if (error) throw error;
    closeModal(); await loadMaster(); await viewMaster(); toast('Tersimpan');
  });
}
function serviceForm(v) {
  openModal(`<h3>${v ? 'Edit' : 'Tambah'} Jasa</h3><form id="sf" class="form" onsubmit="return false">
    <label>Nama jasa<input name="nama" required value="${esc(v && v.nama)}"></label>
    <div class="two"><label>Harga customer (Rp)<input type="number" min="0" name="harga" value="${v ? num(v.harga) : ''}"></label>
    <label>Bagian pelaksana (Rp) — kosong = ${num(S.settings.pct_teknisi)}% teknisi / ${num(S.settings.pct_korlap)}% korlap<input type="number" min="0" name="modal" value="${v && num(v.modal) > 0 ? num(v.modal) : ''}"></label></div>
    <label class="chk" style="flex-direction:row;align-items:center;color:var(--text)"><input type="checkbox" name="aktif" ${!v || v.aktif ? 'checked' : ''}> Aktif</label>
    <div class="acts"><button type="button" class="pri" id="sf-ok">Simpan</button><button type="button" id="sf-no">Batal</button></div></form>`);
  const el = $('#sf').elements;
  $('#sf-no').onclick = closeModal;
  $('#sf-ok').onclick = run(async () => {
    const row = { nama: el.nama.value.trim(), harga: num(el.harga.value), modal: num(el.modal.value), aktif: el.aktif.checked };
    if (!row.nama) throw new Error('Nama wajib diisi');
    const { error } = v ? await sb.from('services').update(row).eq('id', v.id) : await sb.from('services').insert(row);
    if (error) throw error;
    closeModal(); await loadMaster(); await viewMaster(); toast('Tersimpan');
  });
}
async function delMaster(table, row, label, extra) {
  if (!confirm(`Hapus ${label} "${row.nama}"?${extra ? '\n' + extra : ''}`)) return;
  const { error } = await sb.from(table).delete().eq('id', row.id);
  if (error) {
    if (error.code === '23503') throw new Error(`"${row.nama}" sudah dipakai di data orderan sehingga tidak bisa dihapus. Nonaktifkan saja lewat Edit.`);
    throw error;
  }
  await loadMaster(); await viewMaster(); toast('Dihapus');
}
async function viewMaster() {
  const s = S.settings;
  const badge = a => (a ? '<span class="badge selesai">Aktif</span>' : '<span class="badge">Nonaktif</span>');
  const btns = '<button data-act="edit">✎ Edit</button> <button class="x" data-act="del">🗑 Hapus</button>';
  const wrow = w => `<tr data-id="${w.id}"><td><b>${esc(w.nama)}</b></td><td>${w.role === 'korlap' ? 'Korlap' : 'Teknisi'}</td><td>${badge(w.aktif)}</td><td class="nw">${btns}</td></tr>`;
  const srow = v => `<tr data-id="${v.id}"><td><b>${esc(v.nama)}</b></td><td class="r nw">${rp(v.harga)}</td><td class="r nw">${num(v.modal) > 0 ? rp(v.modal) : `<span class="muted">otomatis ${num(s.pct_teknisi)}% / ${num(s.pct_korlap)}%</span>`}</td><td>${badge(v.aktif)}</td><td class="nw">${btns}</td></tr>`;
  $('#view').innerHTML = `
  <h4 style="margin-top:0">Pengaturan</h4>
  <form id="st" class="form card" style="max-width:560px">
    <label>Nama usaha (tampil di kwitansi)<input name="nama_usaha" value="${esc(s.nama_usaha)}"></label>
    <label>Alamat usaha<input name="alamat_usaha" value="${esc(s.alamat_usaha)}"></label>
    <label>No WA usaha<input name="no_wa_usaha" value="${esc(s.no_wa_usaha)}"></label>
    <label>Logo di kwitansi (nama file di repo GitHub, mis. logo.png, atau link gambar)<input name="logo_url" value="${esc(s.logo_url)}"></label>
    <label>Teks bawah kwitansi<textarea name="footer_text" rows="2">${esc(s.footer_text)}</textarea></label>
    <label>Info pembayaran setoran (tampil di kartu rekap, mis. Bank BCA 123456 a.n. Nama)<input name="info_bank" value="${esc(s.info_bank)}"></label>
    <div class="two"><label>Bagian teknisi dari harga jasa (%) — dipakai jika bagian pelaksana jasa dikosongkan<input type="number" name="pct_teknisi" value="${num(s.pct_teknisi)}"></label><label>Bagian korlap dari harga jasa jika korlap yang kerja (%)<input type="number" name="pct_korlap" value="${num(s.pct_korlap)}"></label></div>
    <div class="two"><label>Komisi korlap dari omset (%)<input type="number" step="0.1" name="komisi_korlap" value="${num(s.komisi_korlap)}"></label><label>THR per tanggal kerja (Rp)<input type="number" name="thr_per_hari" value="${num(s.thr_per_hari)}"></label></div>
    <div class="acts"><button class="pri" type="submit">Simpan pengaturan</button></div>
    <div class="muted">Bagian Kurasin = sisa. Diskon ditanggung Kurasin. Tip 100% untuk pelaksana dan tidak dihitung komisi korlap.</div>
  </form>
  <div class="bar" style="margin-top:20px"><h4 style="margin:0;flex:1">Teknisi & Korlap</h4><button class="pri" id="w-add">+ Tambah</button></div>
  <div class="tw"><table><thead><tr><th>Nama</th><th>Peran</th><th>Status</th><th></th></tr></thead><tbody id="m-w">${S.workers.map(wrow).join('') || '<tr><td colspan="4" class="muted">Belum ada data</td></tr>'}</tbody></table></div>
  <div class="bar" style="margin-top:20px"><h4 style="margin:0;flex:1">Master Jasa</h4><button class="pri" id="s-add">+ Tambah</button></div>
  <div class="tw"><table><thead><tr><th>Jasa</th><th class="r">Harga customer</th><th class="r">Bagian pelaksana</th><th>Status</th><th></th></tr></thead><tbody id="m-s">${S.services.map(srow).join('') || '<tr><td colspan="5" class="muted">Belum ada data</td></tr>'}</tbody></table></div>
  <h4>Data wilayah kecamatan</h4><div class="muted" id="m-wil">Memuat daftar provinsi…</div>`;
  $('#st').onsubmit = run(async e => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(e.target));
    const row = { nama_usaha: v.nama_usaha.trim(), alamat_usaha: v.alamat_usaha.trim(), no_wa_usaha: v.no_wa_usaha.trim(), logo_url: v.logo_url.trim(), footer_text: v.footer_text.trim(), info_bank: v.info_bank.trim(), pct_teknisi: num(v.pct_teknisi), pct_korlap: num(v.pct_korlap), komisi_korlap: num(v.komisi_korlap), thr_per_hari: num(v.thr_per_hari) };
    const { error } = await sb.from('settings').update(row).eq('id', 1); if (error) throw error;
    await loadMaster(); toast('Pengaturan tersimpan');
  });
  $('#w-add').onclick = () => workerForm();
  $('#s-add').onclick = () => serviceForm();
  $('#m-w').onclick = run(async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const w = S.workers.find(x => x.id === b.closest('tr').dataset.id); if (!w) return;
    if (b.dataset.act === 'edit') workerForm(w); else await delMaster('workers', w, 'teknisi/korlap', 'Data THR dan riwayat setoran orang ini ikut terhapus.');
  });
  $('#m-s').onclick = run(async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const v = S.services.find(x => x.id === b.closest('tr').dataset.id); if (!v) return;
    if (b.dataset.act === 'edit') serviceForm(v); else await delMaster('services', v, 'jasa');
  });
  try {
    const provs = await wj('provinces.json'); const cur = JSON.parse(localStorage.getItem('wil_prov') || '["31","32","36"]');
    $('#m-wil').innerHTML = `<div class="card"><div style="margin-bottom:6px">Pilih provinsi yang masuk daftar kecamatan (makin banyak provinsi, makin lama pemuatan pertama):</div><div style="columns:2;margin-bottom:8px">${provs.map(p => `<label style="display:block"><input type="checkbox" value="${p.id}" ${cur.includes(p.id) ? 'checked' : ''}> ${esc(tc(p.name))}</label>`).join('')}</div><button class="pri" id="w-save">Simpan & muat ulang (${S.wilayah.length} kecamatan tersimpan)</button></div>`;
    $('#w-save').onclick = run(async () => {
      const ids = $$('#m-wil input:checked').map(i => i.value); if (!ids.length) throw new Error('Pilih minimal satu provinsi');
      localStorage.setItem('wil_prov', JSON.stringify(ids)); await ensureWilayah(true); await viewMaster();
    });
  } catch { $('#m-wil').textContent = 'Daftar provinsi gagal dimuat (cek koneksi). Kab/kota & provinsi tetap bisa diisi manual.'; }
}

init().catch(e => { console.error(e); toast(e.message || String(e), true); });
