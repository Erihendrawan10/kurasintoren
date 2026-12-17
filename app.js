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
const normWA = v => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '62' + d.slice(1); else if (d.startsWith('8')) d = '62' + d; return d; };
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
function openModal(html) { $('#modalBox').innerHTML = html; $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; $('#modalBox').innerHTML = ''; }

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
const S = { settings: {}, workers: [], services: [], orders: [], customers: [], wilayah: [] };
const F = {
  orders: { from: '', to: '', status: '', q: '' },
  rekap: { from: monthStart(), to: today(), lunas: false, worker: '' },
  cust: { q: '' }
};
let TAB = 'orders';
const SEL = new Set();
const REK = new Set();
const wname = id => (S.workers.find(w => w.id === id) || {}).nama || '';

/* ===== Hitung pembagian =====
   total tagihan    = harga standar - diskon + penyesuaian
   bagian teknisi   = modal jasa (jika kosong: 45% x harga standar), TIDAK terpengaruh diskon
   bagian korlap    = 50% x harga standar, jika korlap yang mengerjakan
   komisi korlap    = 5% x TOTAL TAGIHAN, hanya jika dikerjakan teknisi
   bagian owner     = total tagihan - bagian pelaksana - komisi
   (diskon, kelebihan, kekurangan ditanggung/dinikmati owner sepenuhnya) */
function hitung(items, diskon, pen, role, adaKorlap) {
  const s = S.settings; let std = 0, bagian = 0;
  items.forEach(i => {
    std += i.harga * i.qty;
    const per = role === 'korlap' ? i.harga * num(s.pct_korlap) / 100
      : (i.modal > 0 ? i.modal : i.harga * num(s.pct_teknisi) / 100);
    bagian += per * i.qty;
  });
  bagian = Math.round(bagian);
  const total = std - diskon + pen;
  const komisi = role !== 'korlap' && adaKorlap ? Math.round(total * num(s.komisi_korlap) / 100) : 0;
  return { std, mod: bagian, total, bagian, komisi, owner: total - bagian - komisi };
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
  await go(TAB);
  loadWilayah().catch(e => { console.error(e); toast('Data kecamatan gagal dimuat — isi kab/kota & provinsi manual', true); });
}
async function loadMaster() {
  const [st, w, sv] = await Promise.all([
    sb.from('settings').select('*').eq('id', 1).single(),
    sb.from('workers').select('*').order('nama'),
    sb.from('services').select('*').order('nama')
  ]);
  for (const r of [st, w, sv]) if (r.error) throw r.error;
  S.settings = st.data; S.workers = w.data; S.services = sv.data;
  $('#brand').textContent = S.settings.nama_usaha || 'Order & Setoran';
}
async function reloadOrders() {
  S.orders = await fetchAll(() => sb.from('orders').select('*').order('tgl_order', { ascending: false }).order('created_at', { ascending: false }).order('id'));
  SEL.clear();
  if (TAB === 'orders') renderOrderList(); else if (TAB === 'rekap') { rekapReset(); renderRekap(); }
}

const TABS = [['orders', 'Orderan'], ['customers', 'Customer'], ['rekap', 'Rekap Setoran'], ['thr', 'THR'], ['master', 'Master & Pengaturan']];
async function go(t) {
  TAB = t;
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  await ({ orders: viewOrders, customers: viewCustomers, rekap: viewRekap, thr: viewThr, master: viewMaster }[t])();
}

/* ===== Wilayah (kecamatan -> kab/kota -> provinsi) ===== */
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); })); }
const WIL_BASE = 'https://emsifa.github.io/api-wilayah-indonesia/api/';
async function wj(u) { const r = await fetch(WIL_BASE + u); if (!r.ok) throw new Error('Gagal memuat ' + u); return r.json(); }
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
function filteredOrders() {
  const f = F.orders, q = f.q.toLowerCase();
  return S.orders.filter(o => (!f.from || o.tgl_order >= f.from) && (!f.to || o.tgl_order <= f.to) && (!f.status || o.status === f.status) &&
    (!q || [o.nama, o.wa, dispWA(o.wa), o.alamat, o.kecamatan, o.kota].join(' ').toLowerCase().includes(q)));
}
async function viewOrders() {
  const f = F.orders;
  $('#view').innerHTML = `
  <div class="bar">
    <button class="pri" id="o-new">+ Orderan Baru</button>
    <label>Dari <input type="date" id="o-from" value="${f.from}"></label>
    <label>Sampai <input type="date" id="o-to" value="${f.to}"></label>
    <select id="o-st"><option value="">Semua status</option><option value="baru">Baru</option><option value="selesai">Selesai</option></select>
    <input id="o-q" placeholder="Cari nama / WA / alamat" value="${esc(f.q)}">
  </div>
  <div class="bar">
    <button id="o-copy">📋 Salin untuk spreadsheet</button>
    <label class="chk"><input type="checkbox" id="o-hdr"> dengan header</label>
    <span id="o-info" class="muted"></span>
  </div>
  <div class="tw"><table><thead><tr><th><input type="checkbox" id="o-all"></th><th>Tgl order</th><th>Customer</th><th>Kecamatan / Kota</th><th>Status</th><th>Pelaksana</th><th class="r">Total</th><th></th></tr></thead><tbody id="o-body"></tbody></table></div>`;
  $('#o-st').value = f.status;
  $('#o-new').onclick = () => orderForm();
  $('#o-from').onchange = e => { f.from = e.target.value; renderOrderList(); };
  $('#o-to').onchange = e => { f.to = e.target.value; renderOrderList(); };
  $('#o-st').onchange = e => { f.status = e.target.value; renderOrderList(); };
  $('#o-q').oninput = e => { f.q = e.target.value; renderOrderList(); };
  $('#o-all').onchange = e => { const l = filteredOrders().slice(0, 300); l.forEach(o => (e.target.checked ? SEL.add(o.id) : SEL.delete(o.id))); renderOrderList(); };
  $('#o-copy').onclick = run(async () => {
    let l = filteredOrders(); const picked = l.filter(o => SEL.has(o.id)); if (picked.length) l = picked;
    if (!l.length) throw new Error('Tidak ada orderan untuk disalin');
    l = [...l].sort((a, b) => a.tgl_order.localeCompare(b.tgl_order) || String(a.created_at).localeCompare(String(b.created_at)));
    const c = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
    const rows = l.map(o => [fmtD(o.tgl_order), o.nama, o.wa, o.alamat, o.kecamatan, o.kota, o.provinsi, o.note].map(c).join('\t'));
    if ($('#o-hdr').checked) rows.unshift(['Tanggal', 'Nama', 'No WA', 'Alamat / Maps', 'Kecamatan', 'Kab/Kota', 'Provinsi', 'Note'].join('\t'));
    await copyText(rows.join('\n'));
    toast(`${l.length} orderan disalin — tinggal paste di spreadsheet`);
  });
  $('#o-body').onchange = e => { const id = e.target.dataset.sel; if (id) { e.target.checked ? SEL.add(id) : SEL.delete(id); updOInfo(); } };
  $('#o-body').onclick = run(async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const o = S.orders.find(x => x.id === b.dataset.id); if (!o) return;
    if (b.dataset.act === 'edit') orderForm(o);
    else if (b.dataset.act === 'finish') finishForm(o);
    else if (b.dataset.act === 'kw') showReceipt(o.id);
    else if (b.dataset.act === 'del') await deleteOrder(o);
  });
  renderOrderList();
}
function updOInfo() { const l = filteredOrders(); $('#o-info').textContent = `${l.length} orderan${l.length > 300 ? ' (tampil 300 teratas)' : ''} · ${[...SEL].filter(id => l.some(o => o.id === id)).length} dipilih`; }
function renderOrderList() {
  const l = filteredOrders();
  $('#o-body').innerHTML = l.slice(0, 300).map(o => `<tr>
    <td><input type="checkbox" data-sel="${o.id}" ${SEL.has(o.id) ? 'checked' : ''}></td>
    <td>${fmtD(o.tgl_order)}</td>
    <td><b>${esc(o.nama)}</b><br><span class="muted">${esc(dispWA(o.wa))}</span></td>
    <td>${esc(o.kecamatan)}${o.kota ? '<br><span class="muted">' + esc(o.kota) + '</span>' : ''}</td>
    <td><span class="badge ${o.status}">${o.status}</span></td>
    <td>${esc(wname(o.worker_id))}</td>
    <td class="r">${o.status === 'selesai' ? rp(o.total) : ''}</td>
    <td class="nw"><button data-act="edit" data-id="${o.id}">Edit</button> <button data-act="finish" data-id="${o.id}">${o.status === 'selesai' ? 'Pengerjaan' : 'Selesaikan'}</button>${o.status === 'selesai' ? ` <button data-act="kw" data-id="${o.id}">Kwitansi</button>` : ''} <button class="x" data-act="del" data-id="${o.id}">✕</button></td>
  </tr>`).join('') || '<tr><td colspan="8" class="muted">Belum ada orderan</td></tr>';
  updOInfo();
}

function orderForm(o) {
  const isNew = !o; o = o || { tgl_order: today() };
  openModal(`<h3 style="margin-top:0">${isNew ? 'Orderan Baru' : 'Edit Orderan'}</h3>
  <form id="of" class="form">
    <div class="two">
      <label>Tanggal order<input type="date" name="tgl_order" required value="${o.tgl_order}"></label>
      <label>No WA<input name="wa" required inputmode="tel" value="${esc(dispWA(o.wa))}" placeholder="08xxxxxxxxxx"></label>
    </div>
    <div id="cust-hint" class="hint"></div>
    <label>Nama<input name="nama" required value="${esc(o.nama)}"></label>
    <label>Alamat lengkap / link Maps<textarea name="alamat" rows="3">${esc(o.alamat)}</textarea></label>
    <label>Kecamatan (ketik lalu pilih — kab/kota & provinsi terisi otomatis)<input name="kecamatan" list="dl-kec" autocomplete="off" value="${esc(o.kecamatan)}"></label>
    <datalist id="dl-kec">${S.wilayah.map(w => `<option value="${esc(w.label)}">`).join('')}</datalist>
    <div class="two">
      <label>Kab/Kota<input name="kota" value="${esc(o.kota)}"></label>
      <label>Provinsi<input name="provinsi" value="${esc(o.provinsi)}"></label>
    </div>
    <label>Note<textarea name="note" rows="2">${esc(o.note)}</textarea></label>
    <div class="acts"><button type="button" class="pri" id="of-save">Simpan</button><button type="button" id="of-cancel">Batal</button></div>
  </form>`);
  const f = $('#of').elements;
  const hint = () => {
    const w = normWA(f.wa.value); const c = w.length >= 9 && S.customers.find(x => x.wa === w);
    $('#cust-hint').innerHTML = c ? `Customer lama: <b>${esc(c.nama)}</b> · ${c.jumlah_order}× order · total ${rp(c.total_value)} · terakhir ${rp(c.last_value)}. Orderan ini dihitung sebagai <b>repeat order</b>.` : '';
    if (c && isNew) for (const k of ['nama', 'alamat', 'kecamatan', 'kota', 'provinsi']) if (!f[k].value && c[k]) f[k].value = c[k];
  };
  f.wa.addEventListener('input', hint); f.wa.addEventListener('blur', hint);
  f.kecamatan.addEventListener('change', () => {
    const v = f.kecamatan.value.trim(); let m = S.wilayah.find(w => w.label === v);
    if (!m) {
      const c = S.wilayah.filter(w => w.kec.toLowerCase() === v.toLowerCase());
      if (c.length === 1) m = c[0]; else if (c.length > 1) toast(`Ada ${c.length} kecamatan bernama itu — pilih dari daftar (lengkap dengan kota)`);
    }
    if (m) { f.kecamatan.value = m.kec; f.kota.value = m.kota; f.provinsi.value = m.prov; }
  });
  $('#of-cancel').onclick = closeModal;
  $('#of-save').onclick = run(async () => {
    if (!$('#of').reportValidity()) return;
    const v = Object.fromEntries(new FormData($('#of')));
    const row = { tgl_order: v.tgl_order, nama: v.nama.trim(), wa: normWA(v.wa), alamat: v.alamat.trim(), kecamatan: v.kecamatan.trim(), kota: v.kota.trim(), provinsi: v.provinsi.trim(), note: v.note.trim() };
    const { error } = o.id ? await sb.from('orders').update(row).eq('id', o.id) : await sb.from('orders').insert(row);
    if (error) throw error;
    closeModal(); await reloadOrders(); toast('Tersimpan');
  });
}

async function cleanThrDay(workerId, tanggal, exceptId) {
  if (!workerId || !tanggal) return;
  const still = S.orders.some(x => x.id !== exceptId && x.status === 'selesai' && x.worker_id === workerId && x.tgl_selesai === tanggal);
  if (!still) await sb.from('thr_days').delete().eq('worker_id', workerId).eq('tanggal', tanggal);
}
async function deleteOrder(o) {
  if (!confirm(`Hapus orderan ${o.nama} (${fmtD(o.tgl_order)})?`)) return;
  const { error } = await sb.from('orders').delete().eq('id', o.id); if (error) throw error;
  if (o.counted_value != null) {
    const c = S.customers.find(x => x.wa === o.wa);
    if (c) {
      const row = { ...c, jumlah_order: Math.max(0, num(c.jumlah_order) - 1), total_value: Math.max(0, num(c.total_value) - num(o.counted_value)), updated_at: new Date().toISOString() };
      const r = await sb.from('customers').upsert(row, { onConflict: 'wa' }); if (r.error) throw r.error;
      Object.assign(c, row);
    }
  }
  if (o.status === 'selesai') await cleanThrDay(o.worker_id, o.tgl_selesai, o.id);
  await reloadOrders(); toast('Dihapus');
}

/* -- Selesaikan / input jasa & teknisi -- */
function itemRow(it = {}) {
  return `<div class="irow"><input class="i-nama" list="dl-svc" placeholder="Nama jasa" value="${esc(it.nama)}"><input class="i-qty" type="number" min="1" value="${it.qty || 1}"><input class="i-harga" type="number" min="0" placeholder="Harga" value="${it.harga ?? ''}"><input class="i-modal" type="number" min="0" placeholder="Teknisi (kosong=45%)" value="${it.modal ?? ''}"><button type="button" class="x i-del">✕</button></div>`;
}
function finishForm(o) {
  const actW = S.workers.filter(w => w.aktif || w.id === o.worker_id);
  const korlaps = S.workers.filter(w => w.role === 'korlap' && (w.aktif || w.id === o.korlap_id));
  const defKorlap = o.status === 'selesai' ? o.korlap_id : (korlaps.find(k => k.aktif) || {}).id;
  const items = o.items && o.items.length ? o.items : [{}];
  openModal(`<h3 style="margin-top:0">${o.status === 'selesai' ? 'Edit Pengerjaan' : 'Selesaikan Orderan'} — ${esc(o.nama)}</h3>
  <form id="ff" class="form">
    <div class="two">
      <label>Tanggal selesai<input type="date" name="tgl_selesai" required value="${o.tgl_selesai || today()}"></label>
      <label>Dikerjakan oleh<select name="worker_id" required><option value="">— pilih —</option>${actW.map(w => `<option value="${w.id}" ${w.id === o.worker_id ? 'selected' : ''}>${esc(w.nama)} (${w.role})</option>`).join('')}</select></label>
    </div>
    <label id="korlap-wrap">Korlap penerima komisi<select name="korlap_id"><option value="">— tanpa korlap —</option>${korlaps.map(k => `<option value="${k.id}" ${k.id === defKorlap ? 'selected' : ''}>${esc(k.nama)}</option>`).join('')}</select></label>
    <div class="muted">Jasa yang dipesan (harga & modal bisa diubah per orderan)</div>
    <div class="ih"><span>Jasa</span><span>Qty</span><span>Harga</span><span>Bagian teknisi</span><span></span></div>
    <div id="items">${items.map(itemRow).join('')}</div>
    <div><button type="button" id="add-item">+ Tambah jasa</button></div>
    <datalist id="dl-svc">${S.services.filter(s => s.aktif).map(s => `<option value="${esc(s.nama)}">`).join('')}</datalist>
    <div class="two">
      <label>Diskon (Rp)<input type="number" name="diskon" min="0" value="${num(o.diskon)}"></label>
      <label>Kelebihan (+) / kekurangan (−) (Rp)<input type="number" name="penyesuaian" value="${num(o.penyesuaian)}"></label>
    </div>
    <label>Keterangan penyesuaian<input name="penyesuaian_ket" value="${esc(o.penyesuaian_ket)}" placeholder="mis. flushing pipa lebih panjang"></label>
    <label>Uang customer diterima oleh<select name="diterima_oleh"><option value="pelaksana">Pelaksana (cash di lapangan, nanti disetor)</option><option value="owner">Owner (transfer langsung ke owner)</option></select></label>
    <div id="calc" class="calc"></div>
    <div class="acts"><button type="button" class="pri" id="ff-save">Simpan</button><button type="button" id="ff-wa">Simpan & buka kwitansi</button><button type="button" id="ff-cancel">Batal</button></div>
  </form>`);
  $('#ff').elements.diterima_oleh.value = o.diterima_oleh || 'pelaksana';
  const recalc = () => {
    const r = readFinish();
    $('#korlap-wrap').style.display = r.role === 'korlap' ? 'none' : '';
    const c = r.c;
    $('#calc').innerHTML = `<div><span>Total tagihan customer</span><b>${rp(c.total)}</b></div><div><span>Bagian pelaksana (teknisi/korlap)</span><b>${rp(c.bagian)}</b></div><div><span>Komisi korlap</span><b>${rp(c.komisi)}</b></div><div><span>Bagian owner</span><b>${rp(c.owner)}</b></div>`;
  };
  $('#ff').addEventListener('input', e => {
    if (e.target.classList.contains('i-nama')) {
      const s = S.services.find(x => x.nama.toLowerCase() === e.target.value.trim().toLowerCase());
      if (s) { const r = e.target.closest('.irow'); $('.i-harga', r).value = s.harga; $('.i-modal', r).value = s.modal; }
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
  const c = hitung(items, num(f.diskon.value), num(f.penyesuaian.value), role, !!korlap_id);
  return { f, items, w, role, korlap_id, c };
}
async function saveFinish(o, thenReceipt) {
  const r = readFinish(), f = r.f, c = r.c;
  if (!r.w) throw new Error('Pilih teknisi/korlap yang mengerjakan');
  if (!r.items.length) throw new Error('Isi minimal satu jasa');
  if (r.items.some(i => !i.nama)) throw new Error('Nama jasa belum diisi');
  if (o.setoran_lunas && !confirm('Setoran orderan ini sudah ditandai lunas. Tetap ubah?')) return;
  const row = {
    status: 'selesai', tgl_selesai: f.tgl_selesai.value, worker_id: r.w.id, korlap_id: r.korlap_id, items: r.items,
    diskon: num(f.diskon.value), penyesuaian: num(f.penyesuaian.value), penyesuaian_ket: f.penyesuaian_ket.value.trim(),
    diterima_oleh: f.diterima_oleh.value, omset_standar: c.std, total: c.total, modal_total: c.mod,
    bagian_pelaksana: c.bagian, komisi_korlap: c.komisi, bagian_owner: c.owner
  };
  const { data, error } = await sb.from('orders').update(row).eq('id', o.id).select().single();
  if (error) throw error;
  const t = await sb.from('thr_days').upsert({ worker_id: r.w.id, tanggal: row.tgl_selesai }, { onConflict: 'worker_id,tanggal', ignoreDuplicates: true });
  if (t.error) throw t.error;
  if (o.status === 'selesai' && o.worker_id && (o.worker_id !== row.worker_id || o.tgl_selesai !== row.tgl_selesai)) await cleanThrDay(o.worker_id, o.tgl_selesai, o.id);
  await syncCustomer(data, c.total);
  closeModal(); await reloadOrders(); toast('Tersimpan');
  if (thenReceipt) showReceipt(data.id);
}
async function syncCustomer(o, total) {
  const od = o.tgl_selesai || o.tgl_order; const c = S.customers.find(x => x.wa === o.wa);
  const info = { nama: o.nama, alamat: o.alamat, kecamatan: o.kecamatan, kota: o.kota, provinsi: o.provinsi };
  let row;
  if (!c) {
    row = { wa: o.wa, ...info, jumlah_order: 1, total_value: total, last_value: total, first_order_date: od, last_order_date: od };
  } else {
    row = { ...c, ...info };
    const newer = !c.last_order_date || od >= c.last_order_date;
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
  r = await sb.from('orders').update({ counted_value: total }).eq('id', o.id); if (r.error) throw r.error;
  if (c) Object.assign(c, row); else S.customers.push(row);
}

/* -- Kwitansi -- */
function receiptText(o) {
  const s = S.settings;
  const lines = (o.items || []).map((i, k) => `${k + 1}. ${i.nama} x${i.qty} = ${rp(i.harga * i.qty)}`);
  let t = `*KWITANSI PEMBAYARAN*\n${s.nama_usaha || ''}\nNo: ${noKw(o)}\nTanggal: ${longD(o.tgl_selesai || o.tgl_order)}\n\nKepada: ${o.nama}\nAlamat: ${o.alamat || '-'}\n\n*Rincian*\n${lines.join('\n')}`;
  if (num(o.diskon) > 0) t += `\nDiskon: -${rp(o.diskon)}`;
  if (num(o.penyesuaian)) t += `\n${o.penyesuaian_ket || 'Penyesuaian'}: ${o.penyesuaian > 0 ? '+' : '-'}${rp(Math.abs(o.penyesuaian))}`;
  t += `\n\n*TOTAL: ${rp(o.total)}*\nPetugas: ${wname(o.worker_id) || '-'}\n\nTerima kasih telah menggunakan jasa kami 🙏`;
  return t;
}
function showReceipt(id) {
  const o = S.orders.find(x => x.id === id); if (!o) return;
  const s = S.settings;
  const rows = (o.items || []).map(i => `<tr><td>${esc(i.nama)} x${i.qty}</td><td class="r">${rp(i.harga * i.qty)}</td></tr>`).join('');
  openModal(`<div id="receipt">
    <div style="text-align:center"><b style="font-size:16px">${esc(s.nama_usaha)}</b><br>${esc(s.alamat_usaha || '')}${s.no_wa_usaha ? '<br>WA ' + esc(s.no_wa_usaha) : ''}</div>
    <hr><b>KWITANSI ${noKw(o)}</b><br>Tanggal: ${longD(o.tgl_selesai || o.tgl_order)}<br>Kepada: ${esc(o.nama)}<br>Alamat: ${esc(o.alamat || '-')}
    <table style="width:100%;margin-top:8px">${rows}
    ${num(o.diskon) > 0 ? `<tr><td>Diskon</td><td class="r">-${rp(o.diskon)}</td></tr>` : ''}
    ${num(o.penyesuaian) ? `<tr><td>${esc(o.penyesuaian_ket || 'Penyesuaian')}</td><td class="r">${o.penyesuaian > 0 ? '+' : '-'}${rp(Math.abs(o.penyesuaian))}</td></tr>` : ''}
    <tr><td><b>TOTAL</b></td><td class="r"><b>${rp(o.total)}</b></td></tr></table>
    <p>Petugas: ${esc(wname(o.worker_id) || '-')}</p><p style="text-align:center">Terima kasih 🙏</p></div>
    <div class="acts noprint"><button class="pri" id="kw-wa">Kirim via WhatsApp</button><button id="kw-copy">Salin teks</button><button id="kw-print">Cetak / PDF</button><button id="kw-close">Tutup</button></div>`);
  $('#kw-wa').onclick = () => window.open(`https://wa.me/${o.wa}?text=${encodeURIComponent(receiptText(o))}`, '_blank');
  $('#kw-copy').onclick = run(async () => { await copyText(receiptText(o)); toast('Teks kwitansi disalin'); });
  $('#kw-print').onclick = () => window.print();
  $('#kw-close').onclick = closeModal;
}

/* ===== CUSTOMER ===== */
async function viewCustomers() {
  const f = F.cust;
  $('#view').innerHTML = `<div class="bar"><input id="c-q" placeholder="Cari nama / WA / kecamatan" value="${esc(f.q)}"><button class="pri" id="c-up">⬆ Upload data customer</button><button id="c-exp">⬇ Unduh CSV</button><span id="c-info" class="muted"></span></div>
  <div class="tw"><table><thead><tr><th>Nama</th><th>WA</th><th>Kecamatan / Kota</th><th class="r">Order</th><th class="r">Repeat</th><th class="r">Total value</th><th class="r">Value terakhir</th><th>Order terakhir</th></tr></thead><tbody id="c-body"></tbody></table></div>`;
  $('#c-q').oninput = e => { f.q = e.target.value; renderCust(); };
  $('#c-up').onclick = uploadCust;
  $('#c-exp').onclick = () => {
    const h = ['wa', 'nama', 'alamat', 'kecamatan', 'kota', 'provinsi', 'jumlah_order', 'total_value', 'last_value', 'last_order_date'];
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [h.join(','), ...S.customers.map(c => h.map(k => q(c[k])).join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = 'customer.csv'; a.click();
  };
  renderCust();
}
function renderCust() {
  const q = F.cust.q.toLowerCase();
  const l = S.customers.filter(c => !q || [c.nama, c.wa, dispWA(c.wa), c.kecamatan, c.kota].join(' ').toLowerCase().includes(q))
    .sort((a, b) => String(b.last_order_date || '').localeCompare(String(a.last_order_date || '')));
  $('#c-info').textContent = `${l.length} customer · total value ${rp(l.reduce((s, c) => s + num(c.total_value), 0))}`;
  $('#c-body').innerHTML = l.slice(0, 500).map(c => `<tr><td><b>${esc(c.nama)}</b></td><td>${esc(dispWA(c.wa))}</td><td>${esc(c.kecamatan)}${c.kota ? '<br><span class="muted">' + esc(c.kota) + '</span>' : ''}</td><td class="r">${num(c.jumlah_order)}</td><td class="r">${Math.max(0, num(c.jumlah_order) - 1)}</td><td class="r">${rp(c.total_value)}</td><td class="r">${rp(c.last_value)}</td><td>${fmtD(c.last_order_date)}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Belum ada data customer</td></tr>';
}
const COLS = {
  wa: ['wa', 'nowa', 'nohp', 'hp', 'whatsapp', 'telepon', 'phone'], nama: ['nama', 'name', 'customer'], alamat: ['alamat', 'address'],
  kecamatan: ['kecamatan'], kota: ['kota', 'kabkota', 'kabupaten', 'kotakabupaten', 'kabupatenkota'], provinsi: ['provinsi', 'province'],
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
  <p class="muted">File CSV atau Excel (.xlsx). Kolom yang dikenali: <b>wa, nama, alamat, kecamatan, kota, provinsi, jumlah_order, total_value, last_value, last_order_date</b>. Baris dengan WA yang sama dengan data yang sudah ada akan <b>menimpa</b> data lama.</p>
  <div class="bar"><button id="u-tpl">Unduh template CSV</button></div>
  <input type="file" id="u-file" accept=".csv,.xlsx,.xls"><div id="u-info" class="hint" style="margin:10px 0"></div>
  <div class="acts"><button class="pri" id="u-go" disabled>Import</button><button id="u-cancel">Tutup</button></div>`);
  let rows = [];
  $('#u-cancel').onclick = closeModal;
  $('#u-tpl').onclick = () => {
    const csv = 'wa,nama,alamat,kecamatan,kota,provinsi,jumlah_order,total_value,last_value,last_order_date\n081234567890,Budi,Jl. Contoh No 1,Bojongsari,Kota Depok,Jawa Barat,3,750000,250000,2026-11-20\n';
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
        wa, nama: String(g('nama')).trim(), alamat: String(g('alamat')).trim(), kecamatan: String(g('kecamatan')).trim(), kota: String(g('kota')).trim(), provinsi: String(g('provinsi')).trim(),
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

/* ===== REKAP SETORAN ===== */
const setorOwner = o => (o.diterima_oleh === 'owner' ? 0 : num(o.total) - num(o.bagian_pelaksana));
const ownerBayar = o => (o.diterima_oleh === 'owner' ? num(o.bagian_pelaksana) : 0);
function rekapRows() {
  const f = F.rekap;
  return S.orders.filter(o => o.status === 'selesai' && o.tgl_selesai && (!f.worker || o.worker_id === f.worker || o.korlap_id === f.worker))
    .filter(o => (o.setoran_lunas ? f.lunas && o.tgl_selesai >= f.from && o.tgl_selesai <= f.to : o.tgl_selesai <= f.to))
    .sort((a, b) => a.tgl_selesai.localeCompare(b.tgl_selesai) || a.no_urut - b.no_urut);
}
function rekapReset() { REK.clear(); rekapRows().filter(o => !o.setoran_lunas).forEach(o => REK.add(o.id)); }
async function viewRekap() {
  const f = F.rekap;
  $('#view').innerHTML = `<div class="bar">
    <label>Dari <input type="date" id="r-from" value="${f.from}"></label><label>Sampai <input type="date" id="r-to" value="${f.to}"></label>
    <select id="r-w"><option value="">Semua teknisi/korlap</option>${S.workers.map(w => `<option value="${w.id}">${esc(w.nama)}</option>`).join('')}</select>
    <label class="chk"><input type="checkbox" id="r-l" ${f.lunas ? 'checked' : ''}> tampilkan yang sudah lunas</label></div>
  <div class="muted" style="margin-bottom:8px">Orderan yang belum lunas otomatis terbawa ke periode berikutnya (baris kuning = sisa periode sebelumnya).</div>
  <div class="cards" id="r-cards"></div><div id="r-people"></div>
  <div class="bar" style="margin-top:12px"><button class="pri" id="r-ok">✔ Tandai lunas (yang dicentang)</button><button id="r-undo">↩ Batalkan lunas (yang dicentang)</button></div>
  <div class="tw"><table><thead><tr><th><input type="checkbox" id="r-all"></th><th>Tgl selesai</th><th>Customer</th><th>Pelaksana</th><th class="r">Total</th><th class="r">Bag. pelaksana</th><th class="r">Komisi korlap</th><th class="r">Bag. owner</th><th>Uang diterima</th><th class="r">Setor ke owner</th><th class="r">Owner bayar</th><th>Status</th></tr></thead><tbody id="r-body"></tbody></table></div>`;
  $('#r-w').value = f.worker;
  const chg = () => { rekapReset(); renderRekap(); };
  $('#r-from').onchange = e => { f.from = e.target.value; chg(); };
  $('#r-to').onchange = e => { f.to = e.target.value; chg(); };
  $('#r-w').onchange = e => { f.worker = e.target.value; chg(); };
  $('#r-l').onchange = e => { f.lunas = e.target.checked; chg(); };
  $('#r-all').onchange = e => { rekapRows().forEach(o => (e.target.checked ? REK.add(o.id) : REK.delete(o.id))); renderRekap(); };
  $('#r-body').onchange = e => { const id = e.target.dataset.sel; if (id) { e.target.checked ? REK.add(id) : REK.delete(id); } };
  const mark = lunas => run(async () => {
    const ids = rekapRows().filter(o => REK.has(o.id) && !!o.setoran_lunas !== lunas).map(o => o.id);
    if (!ids.length) throw new Error('Tidak ada baris yang sesuai untuk diubah');
    if (!confirm(`${lunas ? 'Tandai lunas' : 'Batalkan lunas'} ${ids.length} orderan?`)) return;
    const { error } = await sb.from('orders').update({ setoran_lunas: lunas, tgl_lunas: lunas ? today() : null }).in('id', ids);
    if (error) throw error;
    await reloadOrders(); toast('Diperbarui');
  });
  $('#r-ok').onclick = mark(true); $('#r-undo').onclick = mark(false);
  rekapReset(); renderRekap();
}
function renderRekap() {
  const f = F.rekap, rows = rekapRows(), open = rows.filter(o => !o.setoran_lunas);
  const sum = (a, fn) => a.reduce((s, o) => s + fn(o), 0);
  $('#r-cards').innerHTML = [
    ['Jumlah orderan', rows.length], ['Omset', rp(sum(rows, o => num(o.total)))], ['Bagian pelaksana', rp(sum(rows, o => num(o.bagian_pelaksana)))],
    ['Komisi korlap', rp(sum(rows, o => num(o.komisi_korlap)))], ['Bagian owner', rp(sum(rows, o => num(o.bagian_owner)))]
  ].map(([a, b]) => `<div class="card"><small>${a}</small><b>${b}</b></div>`).join('');
  const P = {};
  const get = id => (P[id] = P[id] || { setor: 0, bayar: 0, komisi: 0 });
  open.forEach(o => {
    if (o.worker_id) { const p = get(o.worker_id); p.setor += setorOwner(o); p.bayar += ownerBayar(o); }
    if (o.korlap_id && num(o.komisi_korlap) > 0) get(o.korlap_id).komisi += num(o.komisi_korlap);
  });
  const ids = Object.keys(P);
  const tSetor = ids.reduce((s, i) => s + P[i].setor, 0), tOwner = ids.reduce((s, i) => s + P[i].bayar + P[i].komisi, 0);
  $('#r-people').innerHTML = `<h4>Posisi hutang / piutang owner (orderan belum lunas)</h4><div class="tw"><table><thead><tr><th>Nama</th><th class="r">Harus disetor ke owner</th><th class="r">Owner harus bayar (bagian)</th><th class="r">Owner harus bayar (komisi)</th><th class="r">Selisih</th></tr></thead><tbody>` +
    (ids.map(i => { const p = P[i], n = p.setor - p.bayar - p.komisi; return `<tr><td>${esc(wname(i))}</td><td class="r">${rp(p.setor)}</td><td class="r">${rp(p.bayar)}</td><td class="r">${rp(p.komisi)}</td><td class="r ${n >= 0 ? 'pos' : 'neg'}"><b>${n >= 0 ? 'Setor ' + rp(n) : 'Owner bayar ' + rp(-n)}</b></td></tr>`; }).join('') || '<tr><td colspan="5" class="muted">Tidak ada tagihan belum lunas</td></tr>') +
    `</tbody>${ids.length ? `<tfoot><tr><th>Total</th><th class="r">${rp(tSetor)}</th><th class="r" colspan="2">${rp(tOwner)}</th><th class="r">${tSetor - tOwner >= 0 ? 'Piutang owner ' + rp(tSetor - tOwner) : 'Hutang owner ' + rp(tOwner - tSetor)}</th></tr></tfoot>` : ''}</table></div>`;
  $('#r-body').innerHTML = rows.map(o => `<tr class="${!o.setoran_lunas && o.tgl_selesai < f.from ? 'carry' : ''}">
    <td><input type="checkbox" data-sel="${o.id}" ${REK.has(o.id) ? 'checked' : ''}></td><td>${fmtD(o.tgl_selesai)}</td><td>${esc(o.nama)}</td><td>${esc(wname(o.worker_id))}</td>
    <td class="r">${rp(o.total)}</td><td class="r">${rp(o.bagian_pelaksana)}</td><td class="r">${num(o.komisi_korlap) ? rp(o.komisi_korlap) + '<br><span class="muted">' + esc(wname(o.korlap_id)) + '</span>' : '-'}</td><td class="r">${rp(o.bagian_owner)}</td>
    <td>${o.diterima_oleh === 'owner' ? 'Owner' : 'Pelaksana'}</td><td class="r">${rp(setorOwner(o))}</td><td class="r">${rp(ownerBayar(o))}</td>
    <td>${o.setoran_lunas ? `<span class="badge lunas">lunas ${fmtD(o.tgl_lunas)}</span>` : '<span class="badge baru">belum</span>'}</td></tr>`).join('') || '<tr><td colspan="12" class="muted">Tidak ada data pada periode ini</td></tr>';
}

/* ===== THR ===== */
async function viewThr() {
  $('#view').innerHTML = '<p class="muted">Memuat…</p>';
  const days = await fetchAll(() => sb.from('thr_days').select('*').order('tanggal').order('worker_id'));
  const { data: pays, error } = await sb.from('thr_payments').select('*').order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  const rate = num(S.settings.thr_per_hari);
  const list = S.workers.filter(w => w.aktif || num(w.thr_awal) > 0 || days.some(d => d.worker_id === w.id)).map(w => { const n = days.filter(d => d.worker_id === w.id).length; return { w, n, tot: num(w.thr_awal) + n * rate }; });
  $('#view').innerHTML = `<div class="muted" style="margin-bottom:8px">Setiap tanggal kerja (dari orderan yang diselesaikan) dihitung ${rp(rate)} per orang, satu kali per tanggal. Nominal sebelum pakai aplikasi diisi di kolom "Terkumpul awal".</div>
  <div class="tw"><table><thead><tr><th>Nama</th><th>Peran</th><th>Terkumpul awal (sebelum aplikasi)</th><th class="r">Hari kerja</th><th class="r">Dari hari kerja</th><th class="r">Total THR</th><th></th></tr></thead><tbody>
  ${list.map(({ w, n, tot }) => `<tr data-id="${w.id}"><td><b>${esc(w.nama)}</b></td><td>${w.role}</td>
    <td class="nw"><input type="number" min="0" style="width:120px" value="${num(w.thr_awal)}" data-k="awal"> <button data-act="awal">Simpan</button></td>
    <td class="r">${n}</td><td class="r">${rp(n * rate)}</td><td class="r"><b>${rp(tot)}</b></td>
    <td class="nw"><button data-act="days">Tanggal</button> <button class="pri" data-act="pay" ${tot > 0 ? '' : 'disabled'}>Bayar THR</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Belum ada teknisi/korlap — tambah di menu Master</td></tr>'}
  </tbody></table></div>
  <h4>Riwayat pembayaran THR</h4><div class="tw"><table><thead><tr><th>Tanggal</th><th>Nama</th><th class="r">Hari kerja</th><th class="r">Jumlah</th></tr></thead><tbody>
  ${pays.map(p => `<tr><td>${fmtD(p.tgl_bayar)}</td><td>${esc(p.nama)}</td><td class="r">${p.hari}</td><td class="r">${rp(p.jumlah)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Belum ada pembayaran</td></tr>'}</tbody></table></div>`;
  $('#view').querySelector('tbody').onclick = run(async e => {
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
async function viewMaster() {
  const s = S.settings;
  const wrow = w => `<tr data-id="${w ? w.id : ''}"><td><input data-k="nama" value="${esc(w && w.nama)}" placeholder="Nama"></td><td><select data-k="role"><option value="teknisi" ${w && w.role === 'teknisi' ? 'selected' : ''}>teknisi</option><option value="korlap" ${w && w.role === 'korlap' ? 'selected' : ''}>korlap</option></select></td><td><input type="checkbox" data-k="aktif" ${!w || w.aktif ? 'checked' : ''}></td><td><button data-t="workers">${w ? 'Simpan' : '+ Tambah'}</button></td></tr>`;
  const srow = v => `<tr data-id="${v ? v.id : ''}"><td><input data-k="nama" value="${esc(v && v.nama)}" placeholder="Nama jasa"></td><td><input type="number" min="0" data-k="harga" value="${v ? num(v.harga) : ''}" placeholder="Harga customer" style="width:120px"></td><td><input type="number" min="0" data-k="modal" value="${v ? num(v.modal) : ''}" placeholder="Modal" style="width:110px"></td><td><input type="checkbox" data-k="aktif" ${!v || v.aktif ? 'checked' : ''}></td><td><button data-t="services">${v ? 'Simpan' : '+ Tambah'}</button></td></tr>`;
  $('#view').innerHTML = `
  <h4 style="margin-top:0">Pengaturan</h4>
  <form id="st" class="form card" style="max-width:560px">
    <label>Nama usaha (tampil di kwitansi)<input name="nama_usaha" value="${esc(s.nama_usaha)}"></label>
    <label>Alamat usaha<input name="alamat_usaha" value="${esc(s.alamat_usaha)}"></label>
    <label>No WA usaha<input name="no_wa_usaha" value="${esc(s.no_wa_usaha)}"></label>
    <div class="two"><label>Bagian teknisi dari harga jasa (%) — dipakai jika "bagian teknisi" jasa dikosongkan<input type="number" name="pct_teknisi" value="${num(s.pct_teknisi)}"></label><label>Bagian korlap dari harga jasa jika korlap yang kerja (%)<input type="number" name="pct_korlap" value="${num(s.pct_korlap)}"></label></div>
    <div class="two"><label>Komisi korlap dari omset (%)<input type="number" step="0.1" name="komisi_korlap" value="${num(s.komisi_korlap)}"></label><label>THR per tanggal kerja (Rp)<input type="number" name="thr_per_hari" value="${num(s.thr_per_hari)}"></label></div>
    <div class="acts"><button class="pri" type="submit">Simpan pengaturan</button></div>
    <div class="muted">Bagian owner = sisa. Diskon, kelebihan & kekurangan harga ditanggung/dinikmati owner sepenuhnya.</div>
  </form>
  <h4>Teknisi & Korlap</h4><div class="tw"><table><thead><tr><th>Nama</th><th>Peran</th><th>Aktif</th><th></th></tr></thead><tbody id="m-w">${S.workers.map(wrow).join('')}${wrow(null)}</tbody></table></div>
  <h4>Master Jasa</h4><div class="tw"><table><thead><tr><th>Jasa</th><th>Harga customer</th><th>Bagian teknisi (kosong = 45% harga)</th><th>Aktif</th><th></th></tr></thead><tbody id="m-s">${S.services.map(srow).join('')}${srow(null)}</tbody></table></div>
  <h4>Data wilayah kecamatan</h4><div class="muted" id="m-wil">Memuat daftar provinsi…</div>`;
  $('#st').onsubmit = run(async e => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(e.target));
    const row = { nama_usaha: v.nama_usaha.trim(), alamat_usaha: v.alamat_usaha.trim(), no_wa_usaha: v.no_wa_usaha.trim(), pct_teknisi: num(v.pct_teknisi), pct_korlap: num(v.pct_korlap), komisi_korlap: num(v.komisi_korlap), thr_per_hari: num(v.thr_per_hari) };
    const { error } = await sb.from('settings').update(row).eq('id', 1); if (error) throw error;
    await loadMaster(); toast('Pengaturan tersimpan');
  });
  const saveRow = run(async e => {
    const b = e.target.closest('button[data-t]'); if (!b) return;
    const tr = b.closest('tr'), row = {};
    $$('[data-k]', tr).forEach(i => { row[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.type === 'number' ? num(i.value) : i.value.trim(); });
    if (!row.nama) throw new Error('Nama wajib diisi');
    const id = tr.dataset.id, t = b.dataset.t;
    const { error } = id ? await sb.from(t).update(row).eq('id', id) : await sb.from(t).insert(row);
    if (error) throw error;
    await loadMaster(); await viewMaster(); toast('Tersimpan');
  });
  $('#m-w').onclick = saveRow; $('#m-s').onclick = saveRow;
  try {
    const provs = await wj('provinces.json'); const cur = JSON.parse(localStorage.getItem('wil_prov') || '["31","32","36"]');
    $('#m-wil').innerHTML = `<div class="card"><div style="margin-bottom:6px">Pilih provinsi yang masuk daftar kecamatan (makin banyak provinsi, makin lama pemuatan pertama):</div><div style="columns:2;margin-bottom:8px">${provs.map(p => `<label style="display:block"><input type="checkbox" value="${p.id}" ${cur.includes(p.id) ? 'checked' : ''}> ${esc(tc(p.name))}</label>`).join('')}</div><button class="pri" id="w-save">Simpan & muat ulang (${S.wilayah.length} kecamatan tersimpan)</button></div>`;
    $('#w-save').onclick = run(async () => {
      const ids = $$('#m-wil input:checked').map(i => i.value); if (!ids.length) throw new Error('Pilih minimal satu provinsi');
      localStorage.setItem('wil_prov', JSON.stringify(ids)); await loadWilayah(true); await viewMaster();
    });
  } catch { $('#m-wil').textContent = 'Daftar provinsi gagal dimuat (cek koneksi). Kab/kota & provinsi tetap bisa diisi manual.'; }
}

init().catch(e => { console.error(e); toast(e.message || String(e), true); });
