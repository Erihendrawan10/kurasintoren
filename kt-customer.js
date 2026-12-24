'use strict';
/* kt-customer.js — Tab Customer */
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
