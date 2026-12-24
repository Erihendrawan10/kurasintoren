'use strict';
/* kt-core.js — Dasar: helper, state, hitungan pembagian, login/init, daftar tab */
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
