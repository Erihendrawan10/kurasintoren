'use strict';
/* kt-master.js — Tab Master & Pengaturan */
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
