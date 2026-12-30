'use strict';
/* kt-orders.js — Tab Orderan: daftar, form, Done/Lunas/Reschedule/Cancel/Hapus */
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
/* Orderan dobel = nomor WA sama + tanggal order sama (selain cancel) */
function dupGroups() {
  const g = {};
  S.orders.forEach(o => { if (o.status === 'cancel') return; const k = normWA(o.wa) + '|' + o.tgl_order; (g[k] || (g[k] = [])).push(o); });
  return Object.values(g).filter(a => a.length > 1);
}
function renderOrderList() {
  const base = filteredOrders(true), l = filteredOrders(), cnt = k => base.filter(o => o.status === k).length;
  const dupIds = new Set(), vis = new Set(l.map(o => o.id)), dg = dupGroups().filter(a => a.some(o => vis.has(o.id)));
  dg.forEach(a => a.forEach(o => dupIds.add(o.id)));
  const tw = $('#o-list').closest('.tw'); let bn = $('#o-dup');
  if (!bn) { bn = document.createElement('div'); bn.id = 'o-dup'; tw.parentNode.insertBefore(bn, tw); }
  bn.className = dg.length ? 'hint amber' : ''; bn.style.margin = dg.length ? '0 0 10px' : '';
  bn.innerHTML = dg.length ? `⚠ <b>${dg.length} nomor WA dobel di tanggal yang sama</b> — cek agar tidak double:${dg.map(a => `<div class="dupi"><b>${esc(a[0].nama)}</b> · ${esc(dispWA(a[0].wa))} · ${fmtD(a[0].tgl_order)} · ${a.length}× order</div>`).join('')}` : '';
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
      <td><b>${esc(o.nama)}</b>${dupIds.has(o.id) ? ' <span class="late" title="Nomor WA dan tanggal order sama dengan orderan lain">⚠ Dobel?</span>' : ''}<br><span class="muted">${esc(dispWA(o.wa))}</span> <button type="button" class="wab" data-act="wa" data-id="${o.id}" title="Chat WhatsApp ke ${esc(dispWA(o.wa))}" aria-label="Chat WhatsApp"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="#fff" d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.3-1.1A8.5 8.5 0 1 0 12 3.5zm4.6 11.9c-.2.6-1.2 1.1-1.7 1.2-.4.1-1 .1-1.6-.1-.4-.1-.9-.3-1.5-.6-2.6-1.1-4.2-3.7-4.4-3.9-.1-.2-1-1.3-1-2.5s.6-1.8.9-2.1c.2-.2.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 1.9c.1.1.1.3 0 .4l-.3.5-.4.4c-.1.1-.2.3-.1.5.5.8 1.1 1.5 1.9 2 .6.4 1.1.6 1.4.7.2.1.4.1.5-.1l.7-.9c.2-.2.3-.2.5-.1l1.8.9c.2.1.3.2.4.3.1.2.1.8-.1 1.4z"/></svg></button></td>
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
    if (dp.length && !f._dupWarned) { f._dupWarned = true; toast('⚠ Nomor & tanggal ini sudah ada orderannya — cek agar tidak double', true); } if (!dp.length) f._dupWarned = false;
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
