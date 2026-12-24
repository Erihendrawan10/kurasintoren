'use strict';
/* kt-laporan.js — Tab Laporan */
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
