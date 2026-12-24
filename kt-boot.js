'use strict';
/* kt-boot.js — jalankan aplikasi (harus paling akhir) */
init().catch(e => { console.error(e); toast(e.message || String(e), true); });
