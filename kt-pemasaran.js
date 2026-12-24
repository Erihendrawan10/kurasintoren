'use strict';
/* kt-pemasaran.js — Tab Pemasaran (Meta Ads) */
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
/* Repeat order = customer (nomor WA yang sama) sudah punya orderan sebelumnya (selain cancel). Repeat order tidak dihitung ke Pemasaran. */
function isRepeatOrder(o) {
  const k = normWA(o.wa); if (!k) return false;
  const before = (x, y) => (x.tgl_order < y.tgl_order) || (x.tgl_order === y.tgl_order && num(x.no_urut) < num(y.no_urut));
  return S.orders.some(x => x.id !== o.id && x.status !== 'cancel' && normWA(x.wa) === k && before(x, o));
}
function mktCalc(from, to, ads) {
  const biaya = sumBy(ads, a => num(a.biaya)), kontak = sumBy(ads, a => num(a.kontak));
  const oms = S.orders.filter(o => o.status === 'selesai' && o.cust_lunas !== false && o.sumber === 'meta' && o.tgl_selesai >= from && o.tgl_selesai <= to && !isRepeatOrder(o));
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
    ${cmpCard('🛒 Order baru dari Meta (lunas)', N(c.n), c.n, p.n, N)}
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
