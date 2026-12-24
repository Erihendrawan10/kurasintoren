'use strict';
/* kt-wilayah.js — Data kecamatan/kota/provinsi + autocomplete */
/* ===== Wilayah (kecamatan -> kab/kota -> provinsi) ===== */
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); })); }
const WIL_BASES = ['https://emsifa.github.io/api-wilayah-indonesia/api/', 'https://www.emsifa.com/api-wilayah-indonesia/api/'];
async function wj(u) {
  let err;
  for (const b of WIL_BASES) {
    try { const r = await fetch(b + u); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } catch (e) { err = e; }
  }
  throw new Error('Gagal memuat data wilayah (' + u + '): ' + (err && err.message));
}
let wilP = null;
function ensureWilayah(force) {
  if (!force && S.wilayah.length) return Promise.resolve();
  if (!wilP || force) wilP = loadWilayah(force).catch(e => { wilP = null; throw e; });
  return wilP;
}
const wnorm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function wilSearch(q) {
  const n = wnorm(q), toks = n.split(' ').filter(Boolean); if (n.length < 2) return [];
  const first = [], rest = [];
  for (const w of S.wilayah) {
    w._h = w._h || wnorm(w.kec + ' ' + w.kota + ' ' + w.prov); w._k = w._k || wnorm(w.kec);
    if (!toks.every(t => w._h.includes(t))) continue;
    (w._k.startsWith(toks[0]) ? first : rest).push(w);
  }
  return first.concat(rest).slice(0, 8);
}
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
