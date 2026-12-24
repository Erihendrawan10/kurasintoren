'use strict';
/* kt-rekap.js — Tab Rekap Setoran */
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
