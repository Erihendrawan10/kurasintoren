'use strict';
/* kt-thr.js — Tab THR */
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
