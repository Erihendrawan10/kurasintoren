'use strict';
/* kt-periode.js — Filter periode & kartu perbandingan (dipakai Laporan/Pemasaran) */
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
